// core/compute/audio-decode.js
//
// Provider-backed PCM decode + deterministic Hann-window FFT for
// `audio.decode.v0`. The runtime provider owns codec decoding; this module
// validates the decoded PCM and computes the fixed 1024-bin magnitude vector
// consumed by `audio.spectrum.v0`.

const FFT_SIZE = 2048;
const BIN_COUNT = 1024;
const WAVEFORM_PREVIEW_COUNT = 128;

function isFiniteNumber(x) {
  return typeof x === "number" && Number.isFinite(x);
}

function clampSample(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  if (n < -1) return -1;
  if (n > 1) return 1;
  return n;
}

function normalizeChannel(channel) {
  if (!channel || typeof channel.length !== "number") return [];
  const out = new Array(channel.length);
  for (let i = 0; i < channel.length; i++) out[i] = clampSample(channel[i]);
  return out;
}

function normalizeChannels(res) {
  const raw = Array.isArray(res?.channelData)
    ? res.channelData
    : (Array.isArray(res?.channels) ? res.channels : []);
  const channels = raw.map(normalizeChannel).filter((ch) => ch.length > 0);
  if (!channels.length) throw new Error("audio.decode.v0: provider returned no PCM channels");
  const frameCount = Math.min(...channels.map((ch) => ch.length));
  if (!Number.isFinite(frameCount) || frameCount <= 0) {
    throw new Error("audio.decode.v0: provider returned empty PCM channels");
  }
  return channels.map((ch) => ch.slice(0, frameCount));
}

function mixdown(channels) {
  const frameCount = channels[0].length;
  const mixed = new Array(frameCount).fill(0);
  for (const ch of channels) {
    for (let i = 0; i < frameCount; i++) mixed[i] += ch[i];
  }
  const scale = 1 / channels.length;
  for (let i = 0; i < frameCount; i++) mixed[i] = clampSample(mixed[i] * scale);
  return mixed;
}

function hannWindow(i, n) {
  if (n <= 1) return 1;
  return 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
}

function computeMagnitudes(samples) {
  const windowed = new Array(FFT_SIZE).fill(0);
  const n = Math.min(samples.length, FFT_SIZE);
  for (let i = 0; i < n; i++) windowed[i] = samples[i] * hannWindow(i, FFT_SIZE);

  const magnitudes = new Array(BIN_COUNT);
  let peakMagnitude = 0;
  let dominantBinIndex = 0;
  for (let k = 0; k < BIN_COUNT; k++) {
    let re = 0;
    let im = 0;
    for (let t = 0; t < FFT_SIZE; t++) {
      const angle = (2 * Math.PI * k * t) / FFT_SIZE;
      re += windowed[t] * Math.cos(angle);
      im -= windowed[t] * Math.sin(angle);
    }
    const mag = Math.sqrt(re * re + im * im) / (FFT_SIZE / 2);
    const rounded = Number(mag.toFixed(8));
    magnitudes[k] = rounded;
    if (rounded > peakMagnitude) {
      peakMagnitude = rounded;
      dominantBinIndex = k;
    }
  }
  return { magnitudes, peakMagnitude, dominantBinIndex };
}

function computeRms(samples) {
  if (!samples.length) return 0;
  let sumSq = 0;
  for (const s of samples) sumSq += s * s;
  return Number(Math.sqrt(sumSq / samples.length).toFixed(8));
}

function waveformPreview(samples) {
  if (!samples.length) return [];
  const out = [];
  const step = Math.max(1, Math.floor(samples.length / WAVEFORM_PREVIEW_COUNT));
  for (let i = 0; i < samples.length && out.length < WAVEFORM_PREVIEW_COUNT; i += step) {
    out.push(Number(samples[i].toFixed(6)));
  }
  return out;
}

export async function runAudioDecode({
  bytesBase64,
  mime,
  audioDecodeProvider,
  nowIso,
  fftSize = FFT_SIZE
} = {}) {
  if (fftSize !== FFT_SIZE) {
    return { ok: false, error: { code: "audio.decode.invalid_fft_size", message: "audio.decode.v0: fftSize must be 2048 for the locked 1024-bin contract" } };
  }
  if (!audioDecodeProvider || typeof audioDecodeProvider.decode !== "function") {
    return { ok: false, error: { code: "audio.decode.provider_missing", message: "audio.decode.v0: audioDecodeProvider not configured" } };
  }
  const bytes = String(bytesBase64 || "");
  if (!bytes) {
    return { ok: false, error: { code: "audio.decode.no_input", message: "audio.decode.v0: bytesBase64 required" } };
  }

  let res;
  try {
    res = await audioDecodeProvider.decode({
      bytesBase64: bytes,
      mime: String(mime || ""),
      nowIso: String(nowIso || new Date().toISOString())
    });
  } catch (err) {
    return { ok: false, error: { code: "audio.decode.failed", message: `audio.decode.v0: ${String(err?.message || err)}` } };
  }

  try {
    const sampleRate = Number(res?.sampleRate);
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new Error("audio.decode.v0: provider response missing finite sampleRate");
    }
    const channels = normalizeChannels(res);
    const mixed = mixdown(channels);
    const { magnitudes, peakMagnitude, dominantBinIndex } = computeMagnitudes(mixed);
    const frameCount = mixed.length;
    const durationSec = isFiniteNumber(res?.durationSec)
      ? Number(res.durationSec.toFixed(6))
      : Number((frameCount / sampleRate).toFixed(6));
    return {
      ok: true,
      mime: String(res?.mime || mime || ""),
      sampleRate,
      channelCount: channels.length,
      frameCount,
      durationSec,
      fftSize: FFT_SIZE,
      binCount: BIN_COUNT,
      magnitudes,
      peakMagnitude,
      dominantBinIndex,
      dominantFrequencyHz: Number(((dominantBinIndex * sampleRate) / FFT_SIZE).toFixed(4)),
      rmsAmplitude: computeRms(mixed),
      waveformPreview: waveformPreview(mixed),
      nowIso: typeof nowIso === "string" ? nowIso : "",
      provenance: {
        method: "pcm-decode-hann-fft-v0"
      }
    };
  } catch (err) {
    return { ok: false, error: { code: "audio.decode.invalid_pcm", message: String(err?.message || err) } };
  }
}

export const AUDIO_DECODE_FFT_SIZE = FFT_SIZE;
export const AUDIO_DECODE_BIN_COUNT = BIN_COUNT;
