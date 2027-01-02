import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { delimiter } from 'node:path';
import { chromium } from 'playwright';
import { jpeg } from '../../api/tests/fixtures/jpeg.ts';

const origin = process.env.PHOTOS_BROWSER_ORIGIN;
const email = process.env.PHOTOS_BROWSER_ADMIN_EMAIL;
const password = process.env.PHOTOS_BROWSER_ADMIN_PASSWORD;
const vite =
  process.env.PHOTOS_BROWSER_VITE === '1' || origin === 'http://localhost:5173';
const realRecipeImages = (process.env.PHOTOS_BROWSER_RECIPE_IMAGES ?? '')
  .split(delimiter)
  .filter(Boolean);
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
  ignoreHTTPSErrors:
    address.protocol === 'https:' &&
    process.env.PHOTOS_BROWSER_ALLOW_SELF_SIGNED === '1',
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
async function leaveRoomForRequests() {
  const response = await context.request.head('/api/v1/ready');
  const rate = /"300-in-1min"; r=(\d+); t=(\d+)/.exec(
    response.headers().ratelimit ?? '',
  );
  if (rate && Number(rate[1]) < 90) {
    await new Promise((resolve) =>
      setTimeout(resolve, Number(rate[2]) * 1000 + 300),
    );
  }
}
try {
  const account = { email, password };
  await api('POST', '/auth/web/register', {
    ...account,
    name: 'Cuenta sintética',
  });
  await page.goto('/auth/');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page
    .getByRole('button', { name: 'Iniciar sesión', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Aplicaciones', exact: true })
    .waitFor();
  const { id: adminId } = await api('GET', '/users/me');
  await api('PATCH', '/family/mode', { admin: true });
  const existing = (await api('GET', '/auth/applications/accounts')).find(
    ({ id }) => id === adminId,
  );
  assert(existing);
  for (const application of existing.applications) {
    await api('PATCH', `/auth/applications/accounts/${adminId}`, {
      application,
      enabled: false,
    });
  }
  await api('PATCH', '/family/mode', { admin: false });
  await page.goto('/auth/');
  const tiles = page.locator('.auth-application');
  const noApplications = page.getByText(
    'En tu perfil personal aún no tienes aplicaciones asignadas.',
  );
  await noApplications.waitFor();
  await page
    .getByRole('button', { name: 'Activar modo Administrador', exact: true })
    .waitFor();
  assert.equal(await tiles.count(), 0);
  const administratorMode = page.getByRole('button', {
    name: 'Modo Administrador',
    exact: true,
  });
  await administratorMode.click();
  const ownProfile = page.getByRole('button', {
    name: 'Mi perfil',
    exact: true,
  });
  await ownProfile.waitFor();
  const accessPage = `/auth/?view=accounts&person=${adminId}`;
  await page.goto(accessPage);
  const homeAccess = page.locator('.auth-app-permission').filter({
    has: page.getByText('Home', { exact: true }),
  });
  await homeAccess.getByText('Sin acceso', { exact: true }).waitFor();
  const checkbox = homeAccess.getByRole('checkbox');
  await checkbox.click();
  await homeAccess.getByText('Permitido', { exact: true }).waitFor();
  await page.goto('/auth/');
  await ownProfile.click();
  await administratorMode.waitFor();
  await tiles.filter({ hasText: 'Home' }).waitFor();
  assert.equal(await tiles.count(), 1);
  await administratorMode.click();
  await ownProfile.waitFor();
  await page.goto(accessPage);
  await checkbox.click();
  await homeAccess.getByText('Sin acceso', { exact: true }).waitFor();
  const ready = await api('GET', '/ready');
  assert.equal(ready.status, 'ready');
  await page.goto('/auth/');
  await page
    .getByRole('heading', { name: 'Aplicaciones', exact: true })
    .waitFor();
  for (const app of ['Photos', 'Documents', 'Home']) {
    const tile = page.locator('.auth-application').filter({ hasText: app });
    await tile.waitFor();
    assert(
      await tile.locator('img').evaluate(async (image) => {
        await image.decode();
        return image.naturalWidth > 0;
      }),
    );
  }
  const photoName = `Recuerdo sintético ${randomUUID().slice(-8)}`;
  const photoIdentifier = Buffer.from(photoName);
  const photoBytes = Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([0xff, 0xfe, 0, photoIdentifier.length + 2]),
    photoIdentifier,
    jpeg.subarray(2),
  ]);
  await page.goto('/library/manage#upload');
  await page.getByLabel('Seleccionar archivos', { exact: true }).setInputFiles({
    name: `${photoName}.jpg`,
    mimeType: 'image/jpeg',
    buffer: photoBytes,
  });
  await page
    .getByRole('button', { name: 'Analizar archivos', exact: true })
    .click();
  const uploaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /^\/api\/v1\/takeout\/folder\/[^/]+\/confirm$/.test(
        new URL(response.url()).pathname,
      ),
  );
  await page
    .getByRole('button', { name: 'Iniciar importación', exact: true })
    .click();
  const photoResponse = await uploaded;
  assert(photoResponse.ok(), await photoResponse.text());
  let photoId;
  for (let attempt = 0; attempt < 30 && !photoId; attempt++) {
    const list = await api('GET', `/media?q=${encodeURIComponent(photoName)}`);
    photoId = list.items[0]?.id;
    if (!photoId) await new Promise((resolve) => setTimeout(resolve, 750));
  }
  assert(photoId, 'La fotografía importada debe aparecer en la biblioteca.');
  await page.goto(`/library/${photoId}`);
  const original = await context.request.get(
    `/api/v1/media/${photoId}/original`,
  );
  assert.equal(original.status(), 200);
  assert.deepEqual(await original.body(), photoBytes);
  await page.goto('/library');
  await page.getByLabel('Cambiar aplicación').click();
  await page.getByRole('link', { name: 'Documents', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Documentos', exact: true })
    .waitFor();
  const title = `Facturas sintéticas ${randomUUID().slice(-5)}`;
  await page.getByRole('button', { name: 'Más acciones', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Nueva carpeta' }).click();
  await page.getByRole('dialog').getByLabel('Nombre').fill(title);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await page
    .locator('#documents-main')
    .getByRole('link', { name: title })
    .click();
  await page.waitForURL(/folder=/);
  await page.getByRole('button', { name: 'Subir', exact: true }).click();
  await page.getByLabel('Seleccionar archivos').setInputFiles([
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
    .getByRole('button', { name: 'Subir 2 archivos', exact: true })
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
  const memberEmail = `familiar-${randomUUID().slice(-8)}@example.test`;
  const memberName = `Familiar de prueba ${memberEmail.slice(9, 17)}`;
  const acceptRequests = page.getByRole('checkbox', {
    name: 'Aceptar solicitudes nuevas',
  });
  await page.goto('/auth/?view=accounts');
  await acceptRequests.click();
  await page
    .getByRole('checkbox', {
      name: 'Aceptar solicitudes nuevas',
      checked: true,
    })
    .waitFor();
  await api('POST', '/auth/web/register', {
    email: memberEmail,
    name: memberName,
    password: `Prueba-aislada-${randomUUID()}`,
  });
  await page.goto('/auth/?view=accounts&filter=pending');
  await acceptRequests.click();
  await page
    .getByRole('checkbox', {
      name: 'Aceptar solicitudes nuevas',
      checked: false,
    })
    .waitFor();
  await page.getByRole('link', { name: new RegExp(memberName) }).click();
  await page.getByRole('button', { name: 'Aprobar', exact: true }).click();
  const accessToDocuments = page.getByRole('checkbox', { name: /Documents/ });
  await accessToDocuments.click();
  await page
    .getByRole('checkbox', { name: /Documents/, checked: true })
    .waitFor();
  const permissionButton = page.getByRole('button', {
    name: 'Administrar carpetas de Documents',
  });
  await permissionButton.click();
  const permissionDialog = page.getByRole('dialog');
  await permissionDialog
    .getByRole('group', { name: new RegExp(title) })
    .getByRole('radio', { name: 'Consultar' })
    .check();
  await permissionDialog.getByRole('button', { name: /Guardar/ }).click();
  await permissionDialog
    .getByText('Permisos guardados.', { exact: true })
    .waitFor();
  await permissionDialog
    .getByRole('button', { name: 'Cerrar diálogo', exact: true })
    .click();
  await page.getByRole('button', { name: 'Representar', exact: true }).click();
  await page
    .getByRole('complementary', { name: 'Representación activa' })
    .waitFor();
  assert.equal(
    await page.locator('.auth-application').filter({ hasText: 'Home' }).count(),
    0,
  );
  const { contextId } = await api('GET', '/family');
  const representedHeaders = { ...headers, 'X-Photos-Context': contextId };
  for (const path of ['/home', '/media/storage']) {
    assert.equal(
      (
        await context.request.get(`/api/v1${path}`, {
          headers: representedHeaders,
        })
      ).status(),
      403,
    );
  }
  await page
    .locator('.auth-application')
    .filter({ hasText: 'Documents' })
    .click();
  await page
    .getByRole('complementary', { name: 'Representación activa' })
    .waitFor();
  await page
    .locator('#documents-main')
    .getByRole('link', { name: title })
    .waitFor();
  await page.getByRole('button', { name: 'Volver a mi cuenta' }).click();
  await page
    .getByRole('complementary', { name: 'Representación activa' })
    .waitFor({ state: 'hidden' });
  await api('PATCH', '/family/mode', { admin: true });
  await page.goto('/library/storage');
  await page
    .getByRole('heading', { name: 'Almacenamiento', exact: true })
    .waitFor();
  await page
    .getByRole('heading', { name: 'Uso del espacio', exact: true })
    .waitFor({ timeout: 90_000 });
  await page.goto('/library/control?tarea=aportaciones');
  await page.getByRole('heading', { name: 'Revisión familiar' }).waitFor();
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [1024, 768],
    [1920, 1080],
    [390, 844],
    [320, 720],
  ]) {
    await leaveRoomForRequests();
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
      const switcher = page.getByLabel('Cambiar aplicación', { exact: true });
      await page.getByLabel('Opciones de cuenta').waitFor();
      if (!(await switcher.isVisible())) {
        await page.getByLabel('Opciones de cuenta').click();
      }
      await switcher.click();
      const visibleSwitch = page.getByRole('navigation', {
        name: 'Aplicaciones',
        exact: true,
      });
      const bounds = await visibleSwitch.boundingBox();
      assert(
        bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1,
        `Selector Photos ${width} ${color}`,
      );
      await switcher.press('Escape');
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Desbordamiento Photos ${width} ${color}`,
      );
      await page.goto('/auth/');
      await page.getByLabel('Opciones de cuenta').click();
      await page.getByRole('link', { name: 'Perfil', exact: true }).waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Authentication ${width} ${color}`,
      );
      await page.goto('/home/?view=meals&range=week');
      await page.getByRole('heading', { name: 'Menús', level: 1 }).waitFor();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `Home ${width} ${color}`,
      );
      assert.equal(
        await page.locator('.home-calendar article:visible').count(),
        width <= 700 ? 1 : 7,
      );
      if (width === 320) {
        await page.goto('/home/?view=money');
        await page
          .getByRole('heading', { name: 'Gastos e ingresos', level: 1 })
          .waitFor();
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `Gastos e ingresos ${color}`,
        );
      }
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
  await page
    .getByRole('heading', { name: 'Aplicaciones', exact: true })
    .waitFor();
  await page.locator('.auth-application[href="/home/"]').click();
  const homeNavigation = page.getByRole('navigation', { name: 'Home' });
  const mobile = page.getByRole('navigation', { name: 'Home móvil' });
  await mobile.getByText('Más', { exact: true }).click();
  await mobile.getByRole('link', { name: 'Recetas', exact: true }).click();
  await page.getByRole('heading', { name: 'Recetas', level: 1 }).waitFor();
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const section of [
    'Inicio',
    'Menús',
    'Recetas',
    'Compras',
    'Gastos e ingresos',
    'Cuentas',
    'Deudas',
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
      .getByRole('heading', {
        name: section === 'Inicio' ? /^Hola,/ : section,
        exact: true,
      })
      .first()
      .waitFor();
  }
  await homeNavigation
    .getByRole('link', { name: 'Recetas', exact: true })
    .click();
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  const recipe = `Receta de prueba ${randomUUID().slice(-5)}`;
  const recipeDialog = page.getByRole('dialog');
  await recipeDialog.getByLabel('Nombre', { exact: true }).fill(recipe);
  await recipeDialog.getByLabel('Raciones', { exact: true }).fill('4');
  await recipeDialog.getByLabel('Ayuda sobre Raciones').click();
  await recipeDialog
    .getByText('Indica para cuántas personas', { exact: false })
    .waitFor();
  await recipeDialog
    .getByRole('button', { name: 'Ingredientes', exact: true })
    .click();
  await recipeDialog
    .getByText('Arroz · 320 g · Despensa', { exact: true })
    .waitFor();
  await recipeDialog
    .getByRole('button', { name: 'Añadir ingrediente' })
    .click();
  for (const [label, explanation] of [
    ['Ingrediente', 'Escribe el nombre'],
    ['Cantidad', 'Escribe solo el número'],
    ['Unidad', 'Indica cómo mides'],
    ['Sección', 'Indica dónde buscarlo'],
  ]) {
    const help = recipeDialog.getByLabel(`Ayuda sobre ${label}`, {
      exact: true,
    });
    const text = recipeDialog.getByText(explanation, { exact: false });
    await help.focus();
    await page.keyboard.press('Enter');
    await text.waitFor();
    await page.keyboard.press('Escape');
    await text.waitFor({ state: 'hidden' });
    await recipeDialog.waitFor();
  }
  await recipeDialog.getByLabel('Ingrediente', { exact: true }).fill('Arroz');
  const amount = recipeDialog.getByLabel('Cantidad', { exact: true });
  await amount.fill('1/0');
  await recipeDialog.getByLabel('Unidad', { exact: true }).selectOption('g');
  await recipeDialog.getByLabel('Sección', { exact: true }).fill('Despensa');
  await recipeDialog
    .getByRole('button', { name: 'Añadir ingrediente' })
    .click();
  await recipeDialog
    .getByLabel('Ingrediente', { exact: true })
    .last()
    .fill('Sal');
  await recipeDialog
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await recipeDialog
    .getByText('Introduce un número, una fracción', { exact: false })
    .waitFor();
  assert(
    await amount
      .first()
      .evaluate((element) => element === document.activeElement),
  );
  assert.equal(
    await recipeDialog.getByLabel('Nombre', { exact: true }).inputValue(),
    recipe,
  );
  await recipeDialog
    .getByRole('button', { name: 'Retirar ingrediente', exact: true })
    .last()
    .click();
  await recipeDialog
    .getByText('Introduce un número, una fracción', { exact: false })
    .waitFor();
  await amount.fill('320 1/2');
  await recipeDialog
    .getByText('Vista previa por raciones', { exact: true })
    .click();
  await recipeDialog.getByText('Arroz · 160,25 g', { exact: true }).waitFor();
  await recipeDialog.getByText('Foto de la receta', { exact: true }).click();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const context = canvas.getContext('2d');
    context.fillStyle = '#d19a42';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await recipeDialog
    .getByLabel('Subir una foto a Home', { exact: true })
    .setInputFiles(
      realRecipeImages[0] ?? {
        name: 'arroz.png',
        mimeType: 'image/png',
        buffer: Buffer.from(image, 'base64'),
      },
    );
  await recipeDialog
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await recipeDialog.waitFor({ state: 'hidden' }).catch(async (failure) => {
    throw new Error(await recipeDialog.textContent(), { cause: failure });
  });
  await page.getByRole('heading', { name: recipe }).waitFor();
  const recipeCard = page.locator('.home-card').filter({ hasText: recipe });
  const uploadedPhoto = recipeCard.locator('img');
  await uploadedPhoto.waitFor();
  const imageURL = await uploadedPhoto.getAttribute('src');
  assert(imageURL?.startsWith('/api/v1/home/recipes/'));
  const imageResponse = await context.request.get(imageURL);
  assert.equal(imageResponse.status(), 200);
  assert.match(imageResponse.headers()['content-type'], /^image\/jpeg/);
  await recipeCard.getByRole('button', { name: 'Editar', exact: true }).click();
  await recipeDialog
    .getByLabel('Nombre', { exact: true })
    .fill(`${recipe} editada`);
  if (realRecipeImages[1]) {
    await recipeDialog.getByText('Foto de la receta', { exact: true }).click();
    await recipeDialog
      .getByLabel('Subir una foto a Home', { exact: true })
      .setInputFiles(realRecipeImages[1]);
  }
  await recipeDialog
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await recipeDialog.waitFor({ state: 'hidden' });
  await page.reload();
  await page
    .getByRole('heading', { name: `${recipe} editada`, exact: true })
    .waitFor();
  await page.getByRole('link', { name: 'Ayuda', exact: true }).click();
  await page.waitForURL(/\/auth\/help\/home#guardar-una-receta-y-su-foto$/);
  await page
    .getByRole('heading', { name: 'Guardar una receta y su foto' })
    .waitFor();
  await leaveRoomForRequests();
  const suffix = randomUUID().slice(-5);
  const financialCard = (title) =>
    page
      .locator('.home-card')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  const movement = `Movimiento para anular ${suffix}`;
  const { id: movementId } = await api('POST', '/home/movements', {
    day: '2026-12-01',
    kind: 'income',
    amount: '1000',
    description: movement,
  });
  await page.goto(
    `/home/?view=money&month=2026-12&q=${encodeURIComponent(movement)}`,
  );
  const movementCard = financialCard(movement);
  const voidMovement = async () => {
    await movementCard
      .getByRole('button', { name: `Más acciones de ${movement}` })
      .click();
    await page.getByRole('menuitem', { name: 'Anular', exact: true }).click();
  };
  await voidMovement();
  const confirmation = page.getByRole('dialog', { name: 'Anular movimiento' });
  assert.equal(await page.locator('dialog[open]').count(), 1);
  await confirmation
    .getByRole('button', { name: 'Cancelar', exact: true })
    .click();
  await confirmation.waitFor({ state: 'hidden' });
  await movementCard.waitFor();
  await voidMovement();
  await confirmation
    .getByRole('button', { name: 'Confirmar anulación', exact: true })
    .click();
  await confirmation.waitFor({ state: 'hidden' });
  await movementCard.waitFor({ state: 'hidden' });
  const ledger = await api(
    'GET',
    `/home?group=movements&month=2026-12-01&q=${encodeURIComponent(movement)}`,
  );
  assert(!ledger.data.movements.some((item) => item.id === movementId));
  await page.goto('/home/?view=accounts');
  const newRecord = page.getByRole('dialog');
  const accounts = [];
  for (const [country, currency] of [
    ['CO', 'COP'],
    ['ES', 'EUR'],
  ]) {
    const name = `Banco ${currency} ${suffix}`;
    await page.getByRole('button', { name: 'Añadir', exact: true }).click();
    await newRecord.getByLabel('Nombre', { exact: true }).fill(name);
    await newRecord.locator('select[name=currency]').selectOption(currency);
    await newRecord.locator('select[name=country]').selectOption(country);
    await newRecord.getByLabel('Saldo inicial', { exact: true }).fill('1000');
    await newRecord
      .getByRole('button', { name: 'Guardar', exact: true })
      .click();
    await financialCard(name).waitFor();
    accounts.push(`${name} · ${currency}`);
  }
  await page.getByRole('button', { name: 'Transferir entre cuentas' }).click();
  for (const [name, label, currency, account] of [
    ['source_id', 'Cuenta de origen', 'COP', accounts[0]],
    ['destination_id', 'Cuenta de destino', 'EUR', accounts[1]],
  ]) {
    await newRecord
      .getByLabel(`Buscar ${label.toLowerCase()}`)
      .fill(`Banco ${currency} ${suffix}`);
    await newRecord
      .locator(`select[name=${name}]`)
      .selectOption({ label: account });
  }
  await newRecord.getByLabel('Importe enviado').fill('400');
  await newRecord.getByLabel('Importe recibido').fill('0,10');
  await newRecord.getByLabel('Comisión en moneda de origen').fill('1');
  await newRecord.getByLabel('Tasa aplicada').fill('0,00025');
  await newRecord.getByLabel('Fecha de la tasa').fill('2026-01-30');
  await newRecord.getByRole('button', { name: 'Guardar', exact: true }).click();
  await newRecord.waitFor({ state: 'hidden' });
  const transferQuery = await api('GET', '/home?group=transfers&country=ES');
  assert(
    transferQuery.data.transfers.some(
      (row) =>
        row.source.name === `Banco COP ${suffix}` &&
        row.destination_amount === '10' &&
        row.rate === '0.00025',
    ),
  );
  await homeNavigation
    .getByRole('link', { name: 'Deudas', exact: true })
    .click();
  const debtTitle = `Deuda ${suffix}`;
  await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  await newRecord.getByLabel('Nombre', { exact: true }).fill(debtTitle);
  await newRecord.getByLabel('Acreedor').fill('Acreedor sintético');
  await newRecord.locator('select[name=currency]').selectOption('EUR');
  await newRecord.locator('select[name=country]').selectOption('ES');
  await newRecord.getByLabel('Capital inicial').fill('100');
  await newRecord.getByRole('button', { name: 'Guardar', exact: true }).click();
  const debtCard = financialCard(debtTitle);
  await debtCard
    .getByRole('button', { name: 'Registrar pago', exact: true })
    .click();
  await newRecord
    .getByLabel('Buscar cuenta de pago')
    .fill(`Banco EUR ${suffix}`);
  await newRecord
    .locator('select[name=account_id]')
    .selectOption({ label: accounts[1] });
  await newRecord.locator('[name=principal]').fill('10');
  await newRecord.locator('[name=interest]').fill('0,50');
  await newRecord
    .getByRole('button', { name: 'Guardar pago', exact: true })
    .click();
  await newRecord.waitFor({ state: 'hidden' });
  await debtCard.getByText('Historial de pagos', { exact: true }).click();
  await debtCard
    .getByRole('button', { name: 'Corregir pago', exact: true })
    .click();
  await newRecord.locator('[name=principal]').fill('12');
  await newRecord
    .getByRole('button', { name: 'Guardar pago', exact: true })
    .click();
  await newRecord.waitFor({ state: 'hidden' });
  await debtCard
    .getByRole('button', { name: 'Revertir pago', exact: true })
    .click();
  await newRecord
    .getByRole('button', { name: 'Confirmar reversión', exact: true })
    .click();
  await newRecord.waitFor({ state: 'hidden' });
  const debtQuery = await api(
    'GET',
    `/home?group=debts&country=ES&q=${encodeURIComponent(debtTitle)}`,
  );
  assert.equal(debtQuery.data.debts[0].remaining, '10000');
  await page.getByLabel('Buscar deudas').fill(debtTitle);
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await debtCard.waitFor();
  await page.getByRole('link', { name: 'Ayuda', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Registrar y corregir pagos de deuda' })
    .waitFor();
  await page.goto('/auth/help?section=home');
  await page
    .getByRole('link', { name: 'Planificar las comidas de la semana' })
    .waitFor();
  assert.equal(
    await page.getByRole('heading', { name: 'Aprende con un ejemplo' }).count(),
    0,
  );
  await leaveRoomForRequests();
  for (const article of ['authentication', 'documents', 'home']) {
    await page.goto(`/auth/help/${article}`);
    const progress = page.getByRole('progressbar').first();
    await progress.waitFor();
    const tutorial = progress.locator('..');
    const steps = Number(await progress.getAttribute('max'));
    assert(steps > 1);
    for (let step = 1; step < steps; step++) {
      const next = tutorial.getByRole('button', {
        name: 'Siguiente',
        exact: true,
      });
      await next.focus();
      await page.keyboard.press('Space');
      await tutorial
        .getByText(`Paso ${step + 1} de ${steps}`, { exact: true })
        .waitFor();
    }
    await tutorial
      .getByRole('button', { name: 'Ver resultado', exact: true })
      .click();
    await tutorial.getByText('Resultado esperado', { exact: true }).waitFor();
  }
  if (address.protocol === 'https:') {
    const cookies = await context.cookies();
    assert(
      cookies.some(
        ({ name, secure, httpOnly, sameSite }) =>
          name === 'photos_access' &&
          secure &&
          httpOnly &&
          sameSite === 'Strict',
      ),
    );
  }
  if (vite) {
    const cookies = await context.cookies();
    assert(
      cookies.some(
        ({ name, domain, httpOnly, sameSite }) =>
          name === 'photos_access' &&
          domain === address.hostname &&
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
      (base) => `ws://${address.host}${base}/__vite_hmr`,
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
