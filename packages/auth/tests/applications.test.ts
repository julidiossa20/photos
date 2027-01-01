import { describe, expect, it } from 'vitest';
import { allowedApplications } from '../src/index.js';

const database = (access: { application: string; enabled: boolean }[]) => ({
  query: async () => access,
});

describe('Aplicaciones permitidas', () => {
  it('da Photos por defecto al perfil personal de administración, como a un miembro', async () => {
    for (const mode of ['profile', 'member'] as const)
      expect(await allowedApplications(database([]), 'ada', mode)).toEqual([
        'photos',
      ]);
  });

  it('respeta la retirada de Photos y exige asignar Documents y Home', async () => {
    const access = database([
      { application: 'photos', enabled: false },
      { application: 'home', enabled: true },
    ]);
    expect(await allowedApplications(access, 'ada', 'profile')).toEqual([
      'home',
    ]);
  });
});
