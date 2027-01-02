export const billMonths = [1, 2, 3, 4, 6, 12] as const;
export const billFrequencies = {
  1: 'Mensual · cada mes',
  2: 'Bimestral · cada dos meses',
  3: 'Trimestral · cada tres meses',
  4: 'Cuatrimestral · cada cuatro meses',
  6: 'Semestral · cada seis meses',
  12: 'Anual · cada doce meses',
} satisfies Record<(typeof billMonths)[number], string>;

export function nextBillDates(
  due: string,
  months: number,
  referenceDay?: number,
) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
    !billMonths.some((value) => value === months)
  )
    return [];
  const [year, month, day] = due.split('-').map(Number);
  if (!year || !month || !day) return [];
  return [1, 2, 3, 4].map((step) => {
    const last = new Date(Date.UTC(year, month - 1 + step * months + 1, 0));
    last.setUTCDate(Math.min(referenceDay || day, last.getUTCDate()));
    return last.toLocaleDateString('es', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  });
}
