const soonDays = 60;
const day = 86_400_000;

export type ExpiryStatus = 'expired' | 'soon' | 'valid';

export function expiryStatus(date: string, today = new Date()): ExpiryStatus {
  const start = Date.UTC(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  const left = (Date.parse(`${date}T00:00:00Z`) - start) / day;
  if (left < 0) return 'expired';
  return left <= soonDays ? 'soon' : 'valid';
}

const labels: Record<ExpiryStatus, string> = {
  expired: 'Vencido',
  soon: 'Próximo vencimiento',
  valid: 'Vigente',
};

export function expiryDate(date: string) {
  return new Date(`${date}T00:00:00`).toLocaleDateString('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ExpiryBadge({ date }: { date: string }) {
  const status = expiryStatus(date);
  return (
    <span className={`documents-expiry ${status}`}>{labels[status]}</span>
  );
}
