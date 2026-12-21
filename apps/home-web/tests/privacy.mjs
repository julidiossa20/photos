import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const origin = process.env.PHOTOS_BROWSER_ORIGIN;
const admin = {
  email: process.env.PHOTOS_BROWSER_ADMIN_EMAIL,
  password: process.env.PHOTOS_BROWSER_ADMIN_PASSWORD,
};
const url = new URL(origin);
assert(
  ['localhost', '127.0.0.1'].includes(url.hostname) &&
    url.port &&
    url.origin === origin,
);
assert(admin.email?.endsWith('@example.test') && admin.password);
const browser = await chromium.launch();
const context = await browser.newContext({
  baseURL: origin,
  ignoreHTTPSErrors:
    url.protocol === 'https:' &&
    process.env.PHOTOS_BROWSER_ALLOW_SELF_SIGNED === '1',
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
const headers = { Origin: origin, 'X-CSRF-Protection': '1' };
const api = async (method, path, data, extra = {}) => {
  const response = await context.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { ...headers, ...extra },
  });
  assert(
    response.ok(),
    `${method} ${path}: ${response.status()} ${await response.text()}`,
  );
  return response.status() === 204 ? undefined : response.json();
};
const suffix = randomUUID().slice(-6);
const now = new Date();
const day = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  .toISOString()
  .slice(0, 10);
const month = day.slice(0, 7);
const record = (name) => `${name} ${suffix}`;
const euro = { country: 'ES', currency: 'EUR' };
const value = '548871234';
const visibleMoney = /5[.\s]488[.\s]712,34/;
const main = page.getByRole('main');
const header = page.getByRole('banner');
const toggle = (name) => header.getByRole('button', { name, exact: true });
const navigate = (view) => page.goto(`/home/?view=${view}&month=${month}`);
const assertMasked = async () => {
  await toggle('Mostrar importes').waitFor();
  await main.getByRole('img', { name: 'Importe oculto' }).first().waitFor();
  assert(!visibleMoney.test(await main.textContent()));
  assert(!visibleMoney.test(await main.ariaSnapshot()));
  assert(
    !visibleMoney.test(await main.evaluate((element) => element.outerHTML)),
  );
  assert.equal(await main.getByRole('progressbar').count(), 0);
};

try {
  await api('POST', '/auth/web/register', {
    ...admin,
    name: 'Administración sintética',
  });
  await api('POST', '/auth/web/login', admin);
  await api('PATCH', '/family/mode', { admin: true });
  const adminUser = await api('GET', '/users/me');
  const create = (group, data) => api('POST', `/home/${group}`, data);
  const bank = await create('accounts', {
    ...euro,
    name: record('Banco'),
    account_kind: 'bank',
    opening_balance: value,
  });
  await create('accounts', {
    country: 'CO',
    currency: 'EUR',
    name: record('Efectivo'),
    account_kind: 'cash',
    opening_balance: '-25000',
  });
  const category = await create('categories', { name: record('Servicios') });
  const pesos = await create('accounts', {
    country: 'CO',
    currency: 'COP',
    name: record('Banco en pesos'),
    account_kind: 'bank',
    opening_balance: '300000',
  });
  await create('transfers', {
    id: randomUUID(),
    source_id: pesos.id,
    destination_id: bank.id,
    source_amount: '100000',
    destination_amount: '1000',
    fee: '13',
    rate: '0.01',
    rate_day: day,
    day,
  });
  const movement = await create('movements', {
    ...euro,
    kind: 'income',
    amount: value,
    day,
    description: record('Nómina'),
  });
  const debt = await create('debts', {
    ...euro,
    name: record('Deuda'),
    creditor: 'Acreedor de prueba',
    principal: value,
    installment: '10000',
    due: day,
  });
  await api('POST', `/home/debts/${debt.id}/payments`, {
    id: randomUUID(),
    account_id: bank.id,
    day,
    principal: '12300',
    interest: '4567',
    fee: '891',
  });
  await create('bills', {
    ...euro,
    name: record('Factura'),
    amount: value,
    due: day,
  });
  await create('budgets', {
    ...euro,
    month: `${month}-01`,
    category_id: category.id,
    amount: value,
  });
  await create('goals', {
    ...euro,
    name: record('Meta'),
    target: value,
    status: 'active',
  });
  const recipe = await create('recipes', {
    name: record('Arroz'),
    servings: 4,
    ingredients: [
      { name: 'Arroz', quantity: '0.5', unit: 'kg', category: 'Despensa' },
    ],
  });
  await create('meals', {
    title: record('Comida'),
    day,
    slot: 'lunch',
    recipe_id: recipe.id,
    servings: 4,
  });
  const list = await create('shopping_lists', { name: record('Compra') });
  await create('shopping_items', {
    list_id: list.id,
    name: record('Cebolla'),
    quantity: '2.5',
    unit: 'kg',
  });
  await create('events', { title: record('Evento'), day });
  await navigate('start');
  await main.getByText('Mis finanzas', { exact: true }).waitFor();
  await main.getByText(record('Comida'), { exact: true }).waitFor();
  await main.getByText(record('Cebolla'), { exact: true }).waitFor();
  await main.getByText(record('Factura'), { exact: true }).waitFor();
  await main.getByText(record('Evento'), { exact: true }).waitFor();
  await main.getByText(visibleMoney).first().waitFor();
  await main.getByRole('button', { name: 'Ocultar importes' }).click();
  await assertMasked();
  await main.getByLabel('País').selectOption('CO');
  await main.getByLabel('Moneda').selectOption('EUR');
  await main.getByLabel('Periodo').fill('2027-01');
  await main.getByLabel('Periodo').press('Tab');
  await main.getByRole('heading', { name: 'Colombia · EUR' }).waitFor();
  for (const name of ['Comida', 'Cebolla', 'Factura', 'Evento'])
    await main.getByText(record(name), { exact: true }).waitFor();
  await assertMasked();

  await page.addInitScript(() => {
    window.privateTextPainted = false;
    new MutationObserver(() => {
      if (/5[.\s]488[.\s]712,34/.test(document.body?.textContent ?? ''))
        window.privateTextPainted = true;
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  for (const view of [
    'money',
    'accounts',
    'debts',
    'bills',
    'budgets',
    'goals',
  ]) {
    await navigate(view);
    await assertMasked();
    assert.equal(
      await page.evaluate(() => window.privateTextPainted),
      false,
      view,
    );
    if (view === 'accounts') {
      await main
        .getByText(/Tasa .*\(/)
        .first()
        .waitFor();
      assert(!/Tasa\s+0\.01/.test(await main.textContent()));
    }
    if (view === 'debts') {
      const debtCard = main.locator('.home-card').filter({
        has: page.getByRole('heading', {
          name: record('Deuda'),
          exact: true,
        }),
      });
      await debtCard.getByText('Historial de pagos', { exact: true }).click();
      await debtCard.getByText('Registrado', { exact: false }).waitFor();
      assert(!/45,67|8,91/.test(await debtCard.ariaSnapshot()));
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await header.getByLabel('Opciones de cuenta').click();
  await header.getByLabel('Apariencia').selectOption('dark');
  await page.reload();
  await assertMasked();
  assert.equal(await page.evaluate(() => window.privateTextPainted), false);
  await page.goto('/documents/');
  await page
    .getByRole('heading', { name: 'Documentos', exact: true })
    .waitFor();
  await navigate('money');
  await assertMasked();

  const card = main.locator('.home-card').filter({
    has: page.getByRole('heading', { name: record('Nómina'), exact: true }),
  });
  await card.getByRole('button', { name: 'Editar', exact: true }).click();
  const dialog = page.getByRole('dialog');
  assert.equal(
    await dialog.locator('[name=amount]').inputValue(),
    '5488712.34',
  );
  await dialog.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await assertMasked();
  await card.getByRole('button', { name: 'Editar', exact: true }).click();
  await dialog.locator('[name=amount]').fill('5488712.35');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await assertMasked();
  const stored = await api(
    'GET',
    `/home?group=movements&month=${month}-01&q=${encodeURIComponent(record('Nómina'))}`,
  );
  assert.equal(
    stored.data.movements.find(({ id }) => id === movement.id).amount,
    '548871235',
  );
  await main.getByRole('button', { name: 'Exportar mes en CSV' }).click();
  await dialog.getByText(/contiene los importes reales/).waitFor();
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Descargar CSV' }).click();
  const file = await downloading;
  assert.match(await readFile(await file.path(), 'utf8'), /5488712[.,]35/);
  await assertMasked();

  const member = {
    email: `privacidad-${suffix}@example.test`,
    password: randomUUID(),
    name: record('Familiar'),
  };
  await api('POST', '/auth/web/register', member);
  const directory = await api('GET', '/family/accounts');
  const memberId = directory.accounts.find(
    ({ email }) => email === member.email,
  ).id;
  await api('POST', `/family/accounts/${memberId}`, {
    action: 'approve',
    role: 'reader',
  });
  await api('PATCH', `/auth/applications/accounts/${memberId}`, {
    application: 'home',
    enabled: true,
  });
  await api('POST', '/auth/web/logout', {});
  await api('POST', '/auth/web/login', {
    email: member.email,
    password: member.password,
  });
  await navigate('start');
  await toggle('Ocultar importes').waitFor();
  await api('POST', '/auth/web/logout', {});
  await api('POST', '/auth/web/login', admin);
  await api('PATCH', '/family/mode', { admin: true });
  await navigate('start');
  await assertMasked();
  await api('PATCH', '/family/mode', { admin: false, userId: memberId });
  await navigate('start');
  await toggle('Ocultar importes').waitFor();
  await toggle('Ocultar importes').click();
  await assertMasked();
  const preferences = await page.evaluate(
    (ids) =>
      Object.fromEntries(
        ids.map((id) => [
          id,
          localStorage.getItem(`home-financial-privacy:${id}`),
        ]),
      ),
    [
      `${adminUser.id}:${adminUser.id}`,
      `${adminUser.id}:${memberId}`,
      `${memberId}:${memberId}`,
    ],
  );
  assert.deepEqual(Object.values(preferences), ['hidden', 'hidden', null]);
  console.log(
    'Privacidad de Home verificada en escritorio y móvil, incluidos filtros, sesión, representación, edición y exportación.',
  );
} finally {
  await browser.close();
}
