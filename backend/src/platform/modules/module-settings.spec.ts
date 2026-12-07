import { z } from 'zod';
import { meetGreetManifest } from '../../modules/meet-greet/meet-greet.manifest.js';
import { stampRallyManifest } from '../../modules/stamp-rally/stamp-rally.manifest.js';

const settingsOf = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as {
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
  };

describe('module settings description', () => {
  const stamp = settingsOf(stampRallyManifest.configSchema);

  it('carries the labels and hints the admin form is built from', () => {
    expect(stamp.properties.stationParticipationIds).toMatchObject({
      title: 'Stamp stations',
      ui: 'participations',
    });
    expect(stamp.properties.cardScope.enumLabels).toMatchObject({ order: expect.any(String) });
  });

  it('marks what must be filled in and what has a default', () => {
    expect(stamp.required).toEqual(['stationParticipationIds', 'requiredStamps']);
    expect(stamp.properties.prizeName.default).toBe('Stamp rally prize');
  });

  it('describes a module with no settings as having no fields', () => {
    expect(Object.keys(settingsOf(meetGreetManifest.configSchema).properties ?? {})).toHaveLength(0);
  });

  it('every field of the stamp rally has a label', () => {
    for (const [key, p] of Object.entries(stamp.properties)) expect(p.title, key).toBeTruthy();
  });
});

describe('stamp rally remapConfig', () => {
  const config = stampRallyManifest.configSchema.parse({
    stationParticipationIds: [
      '5f0d9c3e-8b1a-4c7e-9a52-2d6f4e8b1c3a',
      '6a1e0d4f-9c2b-4d8f-8b63-3e7a5f9c2d4b',
    ],
    requiredStamps: 2,
  });

  it('points at the copied participants, keeping order', () => {
    const ids = new Map([
      ['5f0d9c3e-8b1a-4c7e-9a52-2d6f4e8b1c3a', 'new-1'],
      ['6a1e0d4f-9c2b-4d8f-8b63-3e7a5f9c2d4b', 'new-2'],
    ]);
    expect(stampRallyManifest.remapConfig!(config, ids).stationParticipationIds).toEqual(['new-1', 'new-2']);
  });

  it('drops stations that were not copied and lowers the stamps needed to match', () => {
    const ids = new Map([['6a1e0d4f-9c2b-4d8f-8b63-3e7a5f9c2d4b', 'new-2']]);
    const out = stampRallyManifest.remapConfig!(config, ids);
    expect(out.stationParticipationIds).toEqual(['new-2']);
    expect(out.requiredStamps).toBe(1);
  });
});
