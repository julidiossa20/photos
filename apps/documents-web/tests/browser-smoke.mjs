import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';

const origin = process.env.PHOTOS_BROWSER_ORIGIN;
const email = process.env.PHOTOS_BROWSER_ADMIN_EMAIL;
const password = process.env.PHOTOS_BROWSER_ADMIN_PASSWORD;
const address = new URL(origin ?? 'about:blank');
assert(
  ['localhost', '127.0.0.1'].includes(address.hostname),
  'Usa una instalación aislada en loopback.',
);
assert(
  address.port && address.origin === origin,
  'Configura el puerto aislado de PHOTOS_BROWSER_ORIGIN.',
);
assert(
  email?.endsWith('@example.test') && password,
  'Configura una cuenta administradora sintética.',
);
const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL: origin,
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const webSockets = new Set();
page.on('websocket', (socket) => {
  socket.on('framereceived', ({ payload }) => {
    if (payload === '{"type":"connected"}') {
      const { origin, pathname } = new URL(socket.url());
      webSockets.add(origin + pathname);
    }
  });
});
const fail = [];
page.on('pageerror', (error) => fail.push(error.message));
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const api = async (method, path, data) => {
  const response = await context.request.fetch(`/api/v1${path}`, {
    method,
    headers,
    data,
  });
  assert(
    response.ok(),
    `${method} ${path} ${response.status()} ${await response.text()}`,
  );
  return response.status() === 204 ? undefined : await response.json();
};
try {
  const account = { email, password };
  await api('POST', '/auth/web/register', {
    ...account,
    name: 'Cuenta sintética',
  });
  await api('POST', '/auth/web/login', account);
  await api('PATCH', '/family/mode', { admin: true });
  const ready = await api('GET', '/ready');
  assert.equal(ready.status, 'ready');
  await page.goto('/library');
  await page.getByLabel('Cambiar aplicación').click();
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Documentos', exact: true })
    .waitFor();
  const title = `Facturas sintéticas ${randomUUID().slice(-5)}`;
  await page.getByRole('button', { name: 'Carpeta', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill(title);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page.getByRole('link', { name: title }).click();
  await page.waitForURL(/folder=/);
  await page.getByRole('button', { name: 'Subir', exact: true }).click();
  await page.getByLabel('Elegir archivos').setInputFiles([
    {
      name: 'Factura de electricidad.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Ejemplo sintético con electricidad.'),
    },
    {
      name: 'Factura de gas.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Ejemplo sintético de gas.'),
    },
  ]);
  await page
    .getByRole('button', { name: 'Subir archivos', exact: true })
    .click();
  await page.getByText('Guardados 2 de 2').waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.getByRole('link', { name: /Factura de electricidad/ }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar original' }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), 'Factura de electricidad.txt');
  await page.getByRole('button', { name: 'Añadir a Favoritos' }).click();
  await page.getByRole('button', { name: 'Quitar de Favoritos' }).waitFor();
  for (const [width, height] of [
    [1920, 1080],
    [1440, 900],
    [1366, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ]) {
    await page.setViewportSize({ width, height });
    for (const color of ['light', 'dark']) {
      await page.evaluate(
        (theme) => localStorage.setItem('photos-theme', theme),
        color,
      );
      await page.goto('/documents/');
      await page
        .getByRole('heading', { name: 'Documentos', exact: true })
        .waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Desbordamiento Documents ${width} ${color}`,
      );
      assert.equal(
        await page.locator('html').getAttribute('data-theme'),
        color,
      );
      await page.goto('/library');
      await page.getByLabel('Cambiar aplicación').waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Desbordamiento Photos ${width} ${color}`,
      );
    }
  }
  await page.goto('/auth/help?section=documents');
  const sections = page.getByRole('navigation', { name: 'Secciones de ayuda' });
  for (const section of ['Photos', 'Documents', 'Home', 'Mi cuenta']) {
    await sections.getByRole('link', { name: section, exact: true }).waitFor();
  }
  await page.getByRole('searchbox').fill('original');
  await page.getByRole('heading', { name: 'Resultados de ayuda' }).waitFor();
  await page.goto('/auth/help/documents');
  await page
    .getByRole('heading', { name: 'Subir e importar documentos' })
    .waitFor();
  await page.getByRole('link', { name: 'Aplicaciones', exact: true }).click();
  await page.getByRole('link', { name: /^Home/ }).click();
  const homeNavigation = page.getByRole('navigation', { name: 'Home' });
  for (const section of [
    'Inicio',
    'Menús',
    'Recetas',
    'Compras',
    'Gastos e ingresos',
    'Facturas',
    'Presupuestos',
    'Metas',
    'Calendario',
    'Configuración',
  ]) {
    await homeNavigation
      .getByRole('link', { name: section, exact: true })
      .click();
    await page
      .getByRole('heading', { name: section, exact: true })
      .first()
      .waitFor();
  }
  await page.getByRole('link', { name: 'Ayuda', exact: true }).click();
  await page.waitForURL(/\/auth\/help\?section=home$/);
  await page
    .getByRole('link', { name: 'Planificar las comidas de la semana' })
    .waitFor();
  assert.equal(
    await page.getByRole('heading', { name: 'Aprende con un ejemplo' }).count(),
    0,
  );
  if (origin === 'http://localhost:5173') {
    const cookies = await context.cookies();
    assert(
      cookies.some(
        ({ name, domain, httpOnly, sameSite }) =>
          name === 'photos_access' &&
          domain === 'localhost' &&
          httpOnly &&
          sameSite === 'Strict',
      ),
    );
    const oldHelp = await context.request.get('/help/documents?from=bookmark', {
      maxRedirects: 0,
    });
    assert.equal(oldHelp.status(), 308);
    assert.equal(
      oldHelp.headers().location,
      '/auth/help/documents?from=bookmark',
    );
    const sockets = ['', '/auth', '/documents', '/home'].map(
      (base) => `ws://localhost:5173${base}/__vite_hmr`,
    );
    assert.deepEqual([...webSockets].sort(), sockets.sort());
  }
  assert.deepEqual(fail, []);
  console.log(
    'Chromium: cuatro aplicaciones, sesión compartida, carga y descarga de Documents, navegación de Home y ayuda global.',
  );
} finally {
  await browser.close();
}
