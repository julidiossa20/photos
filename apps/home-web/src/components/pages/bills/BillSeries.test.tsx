// @vitest-environment jsdom
import { ApiError } from '@photos/api-client';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api, type Item } from '../../../client';
import { FinancialPrivacy } from '../../../FinancialPrivacy';
import { BillSeries } from './BillSeries';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const plan = {
  name: 'Electricidad',
  provider: 'Proveedor',
  category_id: 'old-category',
  country: 'ES',
  currency: 'EUR',
  state: 'active',
  type: 'variable',
  anchor: '2028-01-31',
  reference: 31,
  frequency: 1,
  estimate: null,
  reminder: null,
  notes: '',
};

const item = {
  id: 'bill-id',
  name: 'Electricidad',
  provider: 'Proveedor',
  country: 'ES',
  currency: 'EUR',
  category_id: 'old-category',
  schedule: plan,
} satisfies Item;

const entries = [
  {
    id: 'feb',
    due: '2028-02-29',
    period: '2028-02',
    amount: '5000',
    expected_amount: null,
    amount_type: 'variable',
    paid: '2028-02-25',
    cancelled: false,
    customized: true,
    received: '2028-02-10',
    issued: '2028-02-09',
    notes: '',
    country: 'ES',
    currency: 'EUR',
    document_id: null,
    payment: null,
  },
  {
    id: 'jan',
    due: '2028-01-31',
    period: '2028-01',
    amount: '4000',
    expected_amount: null,
    amount_type: 'variable',
    paid: '2028-01-30',
    cancelled: false,
    customized: true,
    received: '2028-01-15',
    issued: '2028-01-14',
    notes: '',
    country: 'ES',
    currency: 'EUR',
    document_id: null,
    payment: null,
  },
  {
    id: 'cop',
    due: '2028-02-28',
    period: '2028-02',
    amount: '9000',
    expected_amount: null,
    amount_type: 'variable',
    paid: '2028-02-20',
    cancelled: false,
    customized: true,
    received: '2028-02-10',
    issued: '2028-02-09',
    notes: '',
    country: 'CO',
    currency: 'COP',
    document_id: null,
    payment: null,
  },
];

it('uses the selected month and keeps history totals separated by country and currency', async () => {
  vi.spyOn(api, 'home').mockImplementation(async <T,>() => entries as T);
  render(
    <FinancialPrivacy.Provider value={false}>
      <BillSeries
        item={item}
        categories={[]}
        period="2028-02-01"
        changed={() => {}}
        edit={() => {}}
      />
    </FinancialPrivacy.Provider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Servicio e historial' }));
  await waitFor(() =>
    expect(screen.getAllByText('Total pagado en 2028-02:')).toHaveLength(2),
  );
  expect(screen.getAllByText('Evolución del gasto pagado')).toHaveLength(1);
});

it('saves category, country, and currency when editing a recurring schedule', async () => {
  const home = vi
    .spyOn(api, 'home')
    .mockImplementation(
      async <T,>(path: string) =>
        (path.endsWith('/history') ? entries : undefined) as T,
    );
  render(
    <BillSeries
      item={item}
      categories={[{ id: 'utilities', name: 'Servicios' }]}
      period="2028-02-01"
      changed={() => {}}
      edit={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Servicio e historial' }));
  await screen.findByText('Facturas por periodo');
  fireEvent.click(screen.getByText(/Programación/));
  fireEvent.change(screen.getByLabelText('Categoría'), {
    target: { value: 'utilities' },
  });
  fireEvent.change(screen.getByLabelText('País'), {
    target: { value: 'CO' },
  });
  fireEvent.change(screen.getByLabelText('Moneda'), {
    target: { value: 'COP' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar programación' }));

  await waitFor(() => {
    const request = home.mock.calls.find(([path]) =>
      path.endsWith('/schedule'),
    );
    expect(request).toBeDefined();
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
      category_id: 'utilities',
      country: 'CO',
      currency: 'COP',
    });
  });
});

it('preserves schedule fields when pausing it', async () => {
  const home = vi
    .spyOn(api, 'home')
    .mockImplementation(
      async <T,>(path: string) =>
        (path.endsWith('/history') ? entries : undefined) as T,
    );
  render(
    <BillSeries
      item={item}
      categories={[]}
      period="2028-02-01"
      changed={() => {}}
      edit={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Servicio e historial' }));
  await screen.findByText('Facturas por periodo');
  fireEvent.click(screen.getByText(/Programación/));
  fireEvent.change(screen.getByLabelText('Estado'), {
    target: { value: 'paused' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar programación' }));

  await waitFor(() => {
    const request = home.mock.calls.find(([path]) =>
      path.endsWith('/schedule'),
    );
    expect(JSON.parse(String(request?.[1]?.body))).toMatchObject({
      name: plan.name,
      country: plan.country,
      currency: plan.currency,
      frequency: plan.frequency,
      state: 'paused',
    });
  });
});

it('labels each period and never shows an unknown amount as zero', async () => {
  const pending = {
    ...entries[0],
    amount: null,
    paid: null,
    customized: false,
    issued: null,
    payment: null,
  };
  const periods = [
    { ...pending, id: 'future', due: '2999-03-31', period: '', received: null },
    { ...pending, id: 'late', due: '2000-02-29', period: '', received: null },
    { ...entries[1], id: 'paid', currency: 'EUR', amount: '4850' },
  ];
  vi.spyOn(api, 'home').mockImplementation(async <T,>() => periods as T);
  render(
    <FinancialPrivacy.Provider value={false}>
      <BillSeries
        item={item}
        categories={[]}
        period="2028-02-01"
        changed={() => {}}
        edit={() => {}}
      />
    </FinancialPrivacy.Provider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Servicio e historial' }));
  const rows = await screen.findAllByRole('article');
  expect(rows.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/^Marzo 2999.*Prevista.*Pendiente de recibir/),
    expect.stringMatching(/^Febrero 2000.*Sin importe.*Vencida/),
    expect.stringMatching(/^Enero 2028.*48,50.*Pagada/),
  ]);
  expect(rows[0]?.textContent).not.toMatch(/0,00/);
  expect(rows[1]?.textContent).not.toMatch(/0,00/);
});

it('marks the schedule fields the server rejects and keeps the typed values', async () => {
  vi.spyOn(api, 'home').mockImplementation(async <T,>(path: string) => {
    if (path.endsWith('/schedule'))
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'Revisa los datos enviados.',
        'req',
        [
          {
            path: ['name'],
            message: 'Escribe un nombre de hasta 160 caracteres.',
          },
          { path: ['reminder'], message: 'Usa entre 0 y 365 días de aviso.' },
        ],
      );
    return entries as T;
  });
  render(
    <BillSeries
      item={item}
      categories={[]}
      period="2028-02-01"
      changed={() => {}}
      edit={() => {}}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Servicio e historial' }));
  await screen.findByText('Facturas por periodo');
  fireEvent.click(screen.getByText(/Programación/));
  const reminder = screen.getByLabelText(
    /Aviso previo en días/,
  ) as HTMLInputElement;
  fireEvent.change(reminder, { target: { value: '30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar programación' }));

  expect(
    await screen.findByText('Corrige 2 campos antes de guardar.'),
  ).toBeTruthy();
  const name = screen.getByLabelText('Nombre');
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect(name.getAttribute('aria-invalid')).toBe('true');
  expect(reminder.getAttribute('aria-invalid')).toBe('true');
  expect(
    document.getElementById(reminder.getAttribute('aria-describedby') ?? '')
      ?.textContent,
  ).toBe('Usa entre 0 y 365 días de aviso.');
  expect(reminder.value).toBe('30');
  expect(screen.queryByText(/Revisa los datos/)).toBeNull();
});
