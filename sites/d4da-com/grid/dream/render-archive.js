import { sha256Hex, nowIso } from './util.js';
import { scoreSpec } from './quality-scorer.js';

export async function buildArtifact({ spec, receipt, intentText, screenshotBlob = null }) {
  const specHash = await sha256Hex(spec);
  const quality = scoreSpec(spec, { intentText });
  const artifact = {
    createdAt: nowIso(),
    intent: intentText || null,
    specHash,
    quality,
    receipt: receipt || null,
    spec,
  };
  return { artifact, screenshotBlob };
}

export async function downloadArtifact({ artifact, screenshotBlob }, filenameHint = 'grid-artifact') {
  if (typeof document === 'undefined') return;
  const safeName = String(filenameHint).replace(/[^a-z0-9_-]/gi, '_').slice(0, 64) || 'artifact';
  const stamp = artifact?.createdAt?.replace(/[:.]/g, '-') || 'now';
  const baseName = `${safeName}-${stamp}`;

  const json = new Blob([JSON.stringify(artifact, null, 2)], { type: 'application/json' });
  triggerDownload(json, `${baseName}.json`);
  if (screenshotBlob) triggerDownload(screenshotBlob, `${baseName}.png`);
}

export async function captureCanvasScreenshot(canvas) {
  if (!canvas?.toBlob) return null;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 100);
}
