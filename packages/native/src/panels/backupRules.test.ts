import { describe, expect, it } from 'vitest';
import {
  backupProblem,
  choiceFromStatus,
  confirmationText,
  defaultBackupChoice,
  nativeConfiguration,
  needsEstimate,
} from './backupRules';

describe('backup consent rules', () => {
  it('starts with Wi-Fi and charging limits and without the existing library', () => {
    expect(defaultBackupChoice).toMatchObject({
      wifiOnly: true,
      allowCellular: false,
      chargingOnly: true,
      includeExisting: false,
    });
    expect(needsEstimate(defaultBackupChoice)).toBe(false);
  });

  it('asks for an estimate before backing up existing files', () => {
    expect(
      needsEstimate({ ...defaultBackupChoice, includeExisting: true }),
    ).toBe(true);
    expect(confirmationText({ count: 2, bytes: 0 })).toMatch(
      /^Se respaldarán 2 archivos/,
    );
    expect(confirmationText({ count: 0, bytes: 0 })).toMatch(/No hay archivos/);
  });

  it('only uses mobile data when the person allows it explicitly', () => {
    const offWifi = { ...defaultBackupChoice, wifiOnly: false };
    expect(backupProblem(offWifi)).toBeDefined();
    expect(nativeConfiguration(offWifi, true).wifiOnly).toBe(true);
    const cellular = { ...offWifi, allowCellular: true };
    expect(backupProblem(cellular)).toBeUndefined();
    expect(nativeConfiguration(cellular, true).wifiOnly).toBe(false);
  });

  it('requires photos, videos or both and reads stored settings back', () => {
    expect(
      backupProblem({ ...defaultBackupChoice, photos: false, videos: false }),
    ).toBeDefined();
    const stored = nativeConfiguration(defaultBackupChoice, true);
    expect(choiceFromStatus(stored)).toEqual(defaultBackupChoice);
  });
});
