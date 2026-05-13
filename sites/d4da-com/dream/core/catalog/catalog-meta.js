// Non-serialized manifest metadata (safe to attach without affecting hashing / schema).
//
// We use Symbol.for(...) so multiple modules can share the same symbol without circular deps.

export const CATALOG_BASE_URL = Symbol.for("dream.catalog.baseUrl");
export const CATALOG_DIR = Symbol.for("dream.catalog.dir");

export function attachCatalogBaseUrl(manifest, baseUrl) {
  if (manifest && typeof manifest === "object") manifest[CATALOG_BASE_URL] = String(baseUrl || "");
  return manifest;
}

export function attachCatalogDir(manifest, catalogDir) {
  if (manifest && typeof manifest === "object") manifest[CATALOG_DIR] = String(catalogDir || "");
  return manifest;
}

