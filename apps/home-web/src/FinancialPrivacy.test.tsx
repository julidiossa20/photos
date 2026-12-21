// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import {
  Amount,
  FinancialPrivacy,
  FinancialProgress,
  PrivacyToggle,
  usePrivacyPreference,
} from './FinancialPrivacy';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function Example({ account }: { account?: string }) {
  const { hidden, toggle } = usePrivacyPreference(account);
  return (
    <FinancialPrivacy.Provider value={hidden}>
      <PrivacyToggle onToggle={toggle} />
      <Amount value={913725n} currency="EUR" />
      <FinancialProgress value={65n} total={100n} />
    </FinancialPrivacy.Provider>
  );
}

it('omits imported values and chart proportions until the preference for the effective account is known', () => {
  localStorage.setItem('home-financial-privacy:admin:member', 'hidden');
  const view = render(<Example />);
  expect(view.container.innerHTML).not.toContain('9137,25');
  view.rerender(<Example account="admin:member" />);
  expect(screen.getByRole('img', { name: 'Importe oculto' })).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(view.container.innerHTML).not.toContain('9137,25');
  expect(view.container.innerHTML).not.toContain('aria-valuenow');
  view.rerender(<Example account="admin:admin" />);
  expect(screen.getByRole('button', { name: 'Ocultar importes' })).toBeTruthy();
  expect(screen.getByRole('progressbar')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ocultar importes' }));
  expect(localStorage.getItem('home-financial-privacy:admin:admin')).toBe(
    'hidden',
  );
  view.rerender(<Example account="member:member" />);
  expect(screen.getByRole('button', { name: 'Ocultar importes' })).toBeTruthy();
  expect(
    localStorage.getItem('home-financial-privacy:member:member'),
  ).toBeNull();
  view.rerender(<Example account="admin:member" />);
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar importes' }));
  expect(localStorage.getItem('home-financial-privacy:admin:admin')).toBe(
    'hidden',
  );
  expect(localStorage.getItem('home-financial-privacy:admin:member')).toBe(
    'visible',
  );
});
