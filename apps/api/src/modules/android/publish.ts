import type { AndroidReleaseManifest } from '@photos/shared';
import { HttpError } from '../../common/errors.js';
import type { Config } from '../../config/env.js';
import { parseInput } from '../../middlewares/validation.js';
import {
  type AndroidReleases,
  androidReleases,
  androidReleasesDirectory,
  releasePolicy,
} from './releases.js';
import { declaredFieldsSchema, readReleaseManifest } from './validation.js';

export type ReleaseActor =
  | { kind: 'admin'; id: string }
  | { kind: 'builder'; id: string }
  | { kind: 'cli' };

export interface PublishReleaseInput {
  /** APK on disk; it is copied into the releases staging folder. */
  apkPath: string;
  /** `photos-<version>.release.json`, as text or already parsed. */
  manifest?: string | Record<string, unknown>;
  /** Explicit values that override the manifest. */
  fields?: Record<string, unknown>;
  actor: ReleaseActor;
  /** versionCode assigned by the server to the build job. */
  versionCode?: number;
}

/** Releases store configured from the environment, or undefined when disabled. */
export function androidReleasesFor(
  config: Config,
  identity?: Parameters<typeof releasePolicy>[1],
) {
  const directory = androidReleasesDirectory(config);
  return directory
    ? androidReleases(directory, releasePolicy(config, identity))
    : undefined;
}

/**
 * Single entry point to publish an APK (manual upload, command line and the
 * build machine): verifies signature, package, version, signer and manifest,
 * then publishes atomically. The published release stays untouched when any
 * check fails.
 *
 * Errors (HttpError): 400 INVALID_INPUT (manifest), 409 ANDROID_RELEASE_BUSY,
 * 422 ANDROID_APK_REJECTED with one issue per failed check
 * (`path: ['checks', <checkId>]`).
 */
export async function verifyAndPublishRelease(
  releases: AndroidReleases,
  input: PublishReleaseInput,
): Promise<AndroidReleaseManifest> {
  const declared: Record<string, unknown> = {};
  if (typeof input.manifest === 'string') {
    const parsed = readReleaseManifest(input.manifest.replace(/^\uFEFF/, ''));
    if (!parsed)
      throw new HttpError(
        400,
        'INVALID_INPUT',
        'El manifiesto de publicación no es un JSON válido.',
      );
    Object.assign(declared, parsed);
  } else if (input.manifest) Object.assign(declared, input.manifest);
  Object.assign(declared, input.fields);
  return releases.publish(
    input.apkPath,
    parseInput(declaredFieldsSchema, declared),
    false,
    input.actor.kind === 'builder'
      ? 'builder'
      : input.actor.kind === 'cli'
        ? 'cli'
        : 'manual',
    input.versionCode === undefined ? {} : { versionCode: input.versionCode },
  );
}
