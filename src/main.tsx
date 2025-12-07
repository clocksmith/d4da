/**
 * D4DA Main App Entry Point
 * Phase 1: Worker-based queries + drag-and-drop ingestion
 */
import { render } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { TimeSeriesCanvas } from './components/Canvas';
import { DatabaseService } from './lib/db';
import { preventDefaults, handleFileDrop, generateDemoData } from './lib/ingest';
import { attachContentDatabase } from './lib/content-store';
import { pluginHost } from './plugins/host';
import { bootstrapNetwork } from './network';

// Singleton DB instance for the app
const db = new DatabaseService();
attachContentDatabase(db);
pluginHost.setDatabase(db);

// Bootstrap P2P network (wires ContentStore → DHT announcements)
bootstrapNetwork().catch((err) => {
  console.warn('[Main] Network bootstrap failed (offline mode):', err);
});

function App() {
  const [data, setData] = useState<{ t: Float64Array; v: Float64Array } | null>(null);
  const [status, setStatus] = useState('Initializing Worker...');
  const [isDragOver, setDragOver] = useState(false);

  useEffect(() => {
    // Initialize Worker and generate demo data
    db.init()
      .then(async () => {
        setStatus('Worker initialized. Generating demo data...');

        // Generate demo sine wave via Worker (tests Worker-based insertion)
        const points = generateDemoData(100_000);
        await db.insertPoints(points, 'demo_sine');

        // Query back from Worker (tests zero-copy transfer)
        const res = await db.querySeries('demo_sine');
        setData({ t: res.timestamps, v: res.values });
        setStatus(`Ready: ${res.timestamps.length.toLocaleString()} points loaded. Drop .csv/.parquet file to ingest.`);
      })
      .catch((err) => {
        console.error('Initialization failed:', err);
        setStatus(`☒ Initialization failed: ${err.message}`);
      });

    // Prevent default drag-and-drop behavior globally
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
      document.body.addEventListener(eventName, preventDefaults);
    });

    return () => {
      ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
        document.body.removeEventListener(eventName, preventDefaults);
      });
    };
  }, []);

  const onDrop = async (e: DragEvent) => {
    setDragOver(false);
    if (!e.dataTransfer?.files?.length) return;

    await handleFileDrop(db, e.dataTransfer.files, setStatus);

    // Visualize the first dropped file
    const lastFile = e.dataTransfer.files[0];
    const seriesId = lastFile.name
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/\s+/g, '_')
      .replace(/[^a-z0-9_]/g, '');

    try {
      const res = await db.querySeries(seriesId);
      setData({ t: res.timestamps, v: res.values });
      setStatus(`Visualizing ${seriesId}: ${res.timestamps.length.toLocaleString()} points`);
    } catch (err) {
      console.error('Could not query dropped series:', err);
      setStatus(`☒ Could not visualize ${seriesId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div
      onDragEnter={() => setDragOver(true)}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop as any}
      style={{
        minHeight: '100vh',
        background: '#0a0a0a',
        color: '#ccc',
        border: isDragOver ? '3px dashed #00ff41' : 'none',
        transition: 'border 0.2s',
      }}
    >
      <h1>
        D<span style={{ color: '#00ff41' }}>4</span>DA Reality Engine
      </h1>
      <div class="subtitle">Data 4 Distributed Alignment | Phase 1 Substrate</div>

      <div class="info">
        <span class="status">{status}</span>
        <span class="status">Canvas 2D + Viewport Culling</span>
        <span class="status">DuckDB-Wasm + Worker (Zero-Copy)</span>
      </div>

      {data ? (
        <TimeSeriesCanvas width={1200} height={600} timestamps={data.t} values={data.v} />
      ) : (
        <div style={{ padding: '20px', color: '#666' }}>Loading...</div>
      )}

      <div class="info">
        <p>
          Phase 1: 100k-point sine wave with Worker-based queries and viewport culling. The Canvas
          renderer only draws visible points (binary search).
        </p>
        <p style={{ marginTop: '10px' }}>
          Drag-and-drop a <code>.csv</code> or <code>.parquet</code> file to ingest (Air-Gap
          bridge). Check <a href="/benchmarks/" style={{ color: '#00ff41' }}>benchmarks</a> for
          validation.
        </p>
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
