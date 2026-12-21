import { IconButton } from '@photos/ui/IconButton';
import { ProgressBar } from '@photos/ui/ProgressBar';
import { createContext, useContext, useEffect, useState } from 'react';
import { money } from './client';

export const FinancialPrivacy = createContext(true);

export function usePrivacyPreference(identity: string | undefined) {
  const key = identity ? `home-financial-privacy:${identity}` : undefined;
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (key && event.key === key)
        setPreferences((current) => ({
          ...current,
          [key]: event.newValue === 'hidden',
        }));
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [key]);

  function read() {
    if (!key) return true;
    if (key in preferences) return preferences[key] ?? false;
    try {
      return localStorage.getItem(key) === 'hidden';
    } catch {
      return false;
    }
  }

  const hidden = read();
  function toggle() {
    if (!key) return;
    const next = !hidden;
    setPreferences((current) => ({ ...current, [key]: next }));
    try {
      localStorage.setItem(key, next ? 'hidden' : 'visible');
    } catch {
      // The preference remains available for this visit.
    }
  }
  return { hidden, toggle };
}

export function PrivacyToggle({ onToggle }: { onToggle(): void }) {
  const hidden = useContext(FinancialPrivacy);
  return (
    <IconButton
      icon={hidden ? 'eyeOff' : 'eye'}
      label={hidden ? 'Mostrar importes' : 'Ocultar importes'}
      aria-describedby="home-privacy-help"
      onClick={onToggle}
    />
  );
}

function Mask() {
  return (
    <span role="img" aria-label="Importe oculto">
      ••••••
    </span>
  );
}

export function Amount({
  value,
  currency,
}: {
  value: bigint;
  currency: string;
}) {
  const hidden = useContext(FinancialPrivacy);
  return (
    <span className="home-amount">
      {hidden ? (
        <>
          <Mask /> {currency}
        </>
      ) : (
        money(value, currency)
      )}
    </span>
  );
}

export function FinancialRate({ value }: { value: string }) {
  return useContext(FinancialPrivacy) ? <Mask /> : value;
}

export function PrivateComparison() {
  return (
    <p className="home-muted">
      La comparación está oculta. Usa «Mostrar importes» para consultarla.
    </p>
  );
}

export function FinancialProgress({
  value,
  total,
}: {
  value: bigint;
  total: bigint;
}) {
  const hidden = useContext(FinancialPrivacy);
  if (hidden) return <PrivateComparison />;
  const ratio = total > 0n ? Number((value * 10000n) / total) / 100 : 0;
  return (
    <ProgressBar
      label="Progreso"
      value={Math.round(ratio)}
      tone={ratio >= 100 ? 'danger' : ratio >= 80 ? 'warning' : 'default'}
    />
  );
}
