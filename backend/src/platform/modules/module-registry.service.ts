import { Injectable } from '@nestjs/common';
import type { ModuleManifest } from './module-contract.js';

@Injectable()
export class ModuleRegistry {
  private readonly manifests = new Map<string, ModuleManifest>();

  register(manifest: ModuleManifest): void {
    if (this.manifests.has(manifest.key)) {
      throw new Error(`Module already registered: ${manifest.key}`);
    }
    this.manifests.set(manifest.key, manifest);
  }

  get(key: string): ModuleManifest | undefined {
    return this.manifests.get(key);
  }

  list(): ModuleManifest[] {
    return [...this.manifests.values()];
  }

  /** Validates an organizer's per-event config against the module's schema. */
  parseConfig(key: string, config: unknown): unknown {
    const manifest = this.manifests.get(key);
    if (!manifest) throw new Error(`Unknown module: ${key}`);
    return manifest.configSchema.parse(config);
  }
}
