import { ComponentRegistry } from "./component-registry.js";

// Compatibility alias. Runtime-facing code should use ComponentRegistry.
export class CatalogProvider extends ComponentRegistry {
  constructor({ manifestsByKey, catalogHash = null } = {}) {
    super({ manifestsByKey, registryHash: catalogHash });
    this.catalogHash = catalogHash;
  }
}
