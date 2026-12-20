import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { delimiter } from 'node:path';
import { chromium } from 'playwright';

const origin = process.env.PHOTOS_BROWSER_ORIGIN;
const email = process.env.PHOTOS_BROWSER_ADMIN_EMAIL;
const password = process.env.PHOTOS_BROWSER_ADMIN_PASSWORD;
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
    [1440, 900],
    [768, 1024],
    [430, 932],
    [390, 844],
    [375, 812],
    [320, 720],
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
      const switcher = page.getByLabel('Cambiar aplicación', { exact: true });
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
      await page.getByText('Mi cuenta', { exact: true }).click();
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
  await page.getByRole('link', { name: /^Home/ }).click();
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
      .getByRole('heading', { name: section, exact: true })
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
    .getByText('Ingredientes y preparación', { exact: true })
    .click();
  const example = recipeDialog.getByText('Ejemplo de arroz con huevo', {
    exact: true,
  });
  await example.click();
  await recipeDialog
    .getByText('Arroz · 320 g · Despensa', { exact: true })
    .waitFor();
  await example.click();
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
  await recipeDialog.locator('[name=ingredient-name-0]').fill('Arroz');
  const amount = recipeDialog.locator('[name=ingredient-quantity-0]');
  await amount.fill('1/0');
  await recipeDialog.locator('[name=ingredient-unit-0]').selectOption('g');
  await recipeDialog.locator('[name=ingredient-category-0]').fill('Despensa');
  await recipeDialog
    .getByRole('button', { name: 'Guardar', exact: true })
    .click();
  await recipeDialog
    .getByText('Introduce un número, una fracción', { exact: false })
    .waitFor();
  assert(
    await amount.evaluate((element) => element === document.activeElement),
  );
  assert.equal(
    await recipeDialog.getByLabel('Nombre', { exact: true }).inputValue(),
    recipe,
  );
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
  const voidButton = movementCard.getByRole('button', {
    name: 'Anular',
    exact: true,
  });
  await voidButton.click();
  const confirmation = page.getByRole('dialog', { name: 'Anular movimiento' });
  assert.equal(await page.locator('dialog[open]').count(), 1);
  await confirmation
    .getByRole('button', { name: 'Cancelar', exact: true })
    .click();
  await confirmation.waitFor({ state: 'hidden' });
  await movementCard.waitFor();
  await voidButton.click();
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
