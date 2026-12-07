import { z } from 'zod';
import type { ModuleManifest } from '../../platform/modules/module-contract.js';

/** No settings yet; slots are managed from the event's admin page. */
export const meetGreetConfigSchema = z.object({});
export type MeetGreetConfig = z.infer<typeof meetGreetConfigSchema>;

export const MEET_GREET_KEY = 'meet-greet';

export const meetGreetManifest: ModuleManifest<MeetGreetConfig> = {
  key: MEET_GREET_KEY,
  name: 'Meet & greet',
  version: '0.1.0',
  description: 'Timed slots with cosplayers, booked and paid like tickets. Add the slots below once it is on.',
  configSchema: meetGreetConfigSchema,
  requiredRoles: ['cosplayer'],
  permissions: ['listing.create'],
  ui: { customerTab: true, adminSettingsPanel: true, staffScanAction: false },
  subscribesTo: [],
};
