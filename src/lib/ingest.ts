/**
 * File ingestion utilities for drag-and-drop interface
 * Phase 1: Air-gap bridge for Parquet/CSV/JSON files
 */
import { DatabaseService } from './db';

export async function handleFileDrop(
  db: DatabaseService,
  fileList: FileList,
  onStatus: (msg: string) => void
): Promise<void> {
  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];

    // Generate a series ID from filename
    // Remove extension and convert to snake_case
    const seriesId = file.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    onStatus(`Ingesting ${file.name} as series: ${seriesId}...`);

    try {
      const start = performance.now();
      await db.ingestFile(file, seriesId);
      const duration = performance.now() - start;
      onStatus(`✅ Ingested ${file.name} in ${duration.toFixed(0)}ms (series: ${seriesId})`);
    } catch (err) {
      console.error(`Failed to ingest ${file.name}:`, err);
      onStatus(`❌ Failed to ingest ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

export function preventDefaults(e: Event): void {
  e.preventDefault();
  e.stopPropagation();
}

/**
 * Helper to generate demo data for testing
 */
export function generateDemoData(count: number = 100_000): {
  eventTime: number;
  ingestTime: number;
  value: number;
}[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => ({
    eventTime: now - (count - i) * 60000, // 1 minute intervals backwards
    ingestTime: now,
    value: Math.sin(i * 0.01) * 100 + Math.random() * 20,
  }));
}
