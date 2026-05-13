// core/compute/audio-spectrum.js
//
// Parser for decoded audio spectra. `audio.spectrum.v0` no longer inspects
// container bytes; it consumes an `audio.decode.v0` outcome with a locked
// 1024-bin Hann-window FFT and derives compact band data for bundle UIs.

const BAND_COUNT = 8;

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function normalizeMagnitudes(value) {
  const src = Array.isArray(value?.magnitudes) ? value.magnitudes : [];
  return src.map((x) => Number(x)).filter(Number.isFinite);
}

export function runAudioSpectrum({ decodedAudio, nowIso } = {}) {
  if (!decodedAudio || typeof decodedAudio !== "object") {
    return { ok: false, error: { code: "audio.spectrum.no_decode", message: "audio.spectrum.v0: decoded audio outcome required" } };
  }
  if (decodedAudio.ok === false) {
    return { ok: false, error: { code: "audio.spectrum.decode_failed", message: "audio.spectrum.v0: upstream audio.decode.v0 outcome failed" } };
  }
  const magnitudes = normalizeMagnitudes(decodedAudio);
  if (magnitudes.length !== 1024) {
    return { ok: false, error: { code: "audio.spectrum.invalid_bins", message: "audio.spectrum.v0: decoded audio must expose exactly 1024 magnitudes" } };
  }

  const binsPerBand = magnitudes.length / BAND_COUNT;
  const bands = [];
  let totalEnergy = 0;
  let peakMagnitude = 0;
  let dominantBinIndex = 0;
  for (let i = 0; i < magnitudes.length; i++) {
    const mag = magnitudes[i];
    totalEnergy += mag;
    if (mag > peakMagnitude) {
      peakMagnitude = mag;
      dominantBinIndex = i;
    }
  }
  for (let bandIndex = 0; bandIndex < BAND_COUNT; bandIndex++) {
    const startBin = Math.floor(bandIndex * binsPerBand);
    const endBinExclusive = bandIndex === BAND_COUNT - 1
      ? magnitudes.length
      : Math.floor((bandIndex + 1) * binsPerBand);
    let energy = 0;
    let peak = 0;
    for (let i = startBin; i < endBinExclusive; i++) {
      energy += magnitudes[i];
      if (magnitudes[i] > peak) peak = magnitudes[i];
    }
    bands.push({
      bandIndex,
      startBin,
      endBinExclusive,
      energy: Number(energy.toFixed(8)),
      normalizedEnergy: Number((energy / (totalEnergy || 1)).toFixed(8)),
      peakMagnitude: Number(peak.toFixed(8))
    });
  }

  const sampleRate = Number(decodedAudio.sampleRate);
  const dominantFrequencyHz = isFiniteNumber(decodedAudio.dominantFrequencyHz)
    ? decodedAudio.dominantFrequencyHz
    : (Number.isFinite(sampleRate) && sampleRate > 0
      ? Number(((dominantBinIndex * sampleRate) / 2048).toFixed(4))
      : null);

  return {
    ok: true,
    sampleRate: Number.isFinite(sampleRate) ? sampleRate : null,
    channelCount: Number.isFinite(Number(decodedAudio.channelCount)) ? Number(decodedAudio.channelCount) : null,
    frameCount: Number.isFinite(Number(decodedAudio.frameCount)) ? Number(decodedAudio.frameCount) : null,
    durationSec: Number.isFinite(Number(decodedAudio.durationSec)) ? Number(decodedAudio.durationSec) : null,
    fftSize: 2048,
    binCount: 1024,
    bandCount: BAND_COUNT,
    bands,
    dominantBinIndex,
    dominantFrequencyHz,
    peakMagnitude: Number(peakMagnitude.toFixed(8)),
    rmsAmplitude: Number.isFinite(Number(decodedAudio.rmsAmplitude)) ? Number(decodedAudio.rmsAmplitude) : null,
    waveformPreview: Array.isArray(decodedAudio.waveformPreview) ? decodedAudio.waveformPreview.slice(0, 128) : [],
    nowIso: typeof nowIso === "string" ? nowIso : "",
    provenance: {
      method: "pcm-fft-spectrum-v0",
      sourceMethod: String(decodedAudio?.provenance?.method || "")
    }
  };
}
