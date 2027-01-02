// HTTP client of the build computer helper for the `/android/builder/runner/*` endpoints.
// Trusts the system CAs plus the private CA pinned for the instance; the token only travels
// in the Authorization header and is never printed.
import { randomBytes } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { basename } from 'node:path';
import tls from 'node:tls';
import { helperVersion } from './pipeline.mjs';

const apiPath = '/api/v1/android/builder';

export class ServerError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ServerError';
    this.status = status;
    this.code = code;
  }
}

function send(
  instance,
  method,
  path,
  { body, headers = {}, signal, timeout = 60_000 } = {},
) {
  const url = new URL(`${apiPath}${path}`, instance.url);
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method,
        signal,
        timeout,
        ...(url.protocol === 'https:' &&
          instance.caPem && { ca: [instance.caPem, ...tls.rootCertificates] }),
        headers: {
          Accept: 'application/json',
          'User-Agent': `photos-android-builder/${helperVersion}`,
          ...(instance.token && { Authorization: `Bearer ${instance.token}` }),
          ...headers,
        },
      },
      (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data;
          try {
            data = text ? JSON.parse(text) : undefined;
          } catch {
            data = undefined;
          }
          if ((response.statusCode ?? 500) >= 400)
            return reject(
              new ServerError(
                response.statusCode,
                data?.error?.code,
                data?.error?.message ??
                  `El servidor respondió ${response.statusCode}.`,
              ),
            );
          resolve(data);
        });
      },
    );
    request.on('timeout', () =>
      request.destroy(new Error('El servidor no respondió a tiempo.')),
    );
    request.on('error', reject);
    if (typeof body === 'function') body(request);
    else request.end(body);
  });
}

const json = (instance, method, path, value, options = {}) =>
  send(instance, method, path, {
    ...options,
    body: value === undefined ? undefined : JSON.stringify(value),
    headers: value === undefined ? {} : { 'Content-Type': 'application/json' },
  });

export function builderClient(instance) {
  return {
    pair: (code, name) =>
      json({ ...instance, token: undefined }, 'POST', '/runner/pair', {
        code,
        name,
        helperVersion,
      }),
    me: () => json(instance, 'GET', '/runner/me'),
    unpair: () => json(instance, 'DELETE', '/runner/me'),
    /** usy: keeps the instance online while another one is building. */
    heartbeat: (activeJobId, { busy = false } = {}) =>
      json(instance, 'POST', '/runner/heartbeat', {
        helperVersion,
        ...(activeJobId && { activeJobId }),
        ...(busy && { busy }),
      }),
    buildConfig: (id) =>
      json(instance, 'GET', `/runner/jobs/${id}/build-config`),
    progress: (id, value) =>
      json(instance, 'POST', `/runner/jobs/${id}/progress`, value),
    fail: (id, value) =>
      json(instance, 'POST', `/runner/jobs/${id}/fail`, value),
    log: (id, text) =>
      send(instance, 'PUT', `/runner/jobs/${id}/log`, {
        body: Buffer.from(text, 'utf8'),
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }),
    /** Streams the APK and its manifest; onPercent receives the uploaded share. */
    result(id, { apk, manifest }, { onPercent = () => {}, signal } = {}) {
      const boundary = `----photos-${randomBytes(12).toString('hex')}`;
      const part = (field, path, type) =>
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${basename(path)}"\r\nContent-Type: ${type}\r\n\r\n`,
        );
      const head = [
        part('manifest', manifest, 'application/json'),
        part('apk', apk, 'application/vnd.android.package-archive'),
      ];
      const sizes = [statSync(manifest).size, statSync(apk).size];
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      const total =
        head[0].length + sizes[0] + 2 + head[1].length + sizes[1] + tail.length;
      return send(instance, 'POST', `/runner/jobs/${id}/result`, {
        signal,
        timeout: 10 * 60_000,
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(total),
        },
        body: async (request) => {
          let sent = 0;
          let reported = -1;
          const count = (chunk) => {
            sent += chunk.length;
            const percent = Math.floor((sent / total) * 100);
            if (percent !== reported) {
              reported = percent;
              onPercent(percent);
            }
          };
          const write = (chunk) =>
            new Promise((done) => {
              count(chunk);
              if (request.write(chunk)) done();
              else request.once('drain', done);
            });
          try {
            await write(head[0]);
            for await (const chunk of createReadStream(manifest))
              await write(chunk);
            await write(Buffer.from('\r\n'));
            await write(head[1]);
            for await (const chunk of createReadStream(apk)) await write(chunk);
            await write(tail);
            request.end();
          } catch (error) {
            request.destroy(error);
          }
        },
      });
    },
  };
}
