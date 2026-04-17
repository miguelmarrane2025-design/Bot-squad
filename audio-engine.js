import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { log } from './logger.js';

const SAMPLE_RATES = {
  44100: 44100,
  48000: 48000,
  96000: 96000
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function onePoleLowpass(samples, sampleRate, cutoffHz) {
  if (!cutoffHz || cutoffHz >= sampleRate / 2) return [...samples];
  const alpha = Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  const out = new Array(samples.length);
  let prev = 0;
  for (let i = 0; i < samples.length; i++) {
    prev = (1 - alpha) * samples[i] + alpha * prev;
    out[i] = prev;
  }
  return out;
}

function onePoleHighpass(samples, sampleRate, cutoffHz) {
  if (!cutoffHz || cutoffHz <= 20) return [...samples];
  const alpha = Math.exp((-2 * Math.PI * cutoffHz) / sampleRate);
  const out = new Array(samples.length);
  let prevIn = samples[0] || 0;
  let prevOut = 0;
  for (let i = 0; i < samples.length; i++) {
    const current = samples[i];
    const next = alpha * (prevOut + current - prevIn);
    out[i] = next;
    prevOut = next;
    prevIn = current;
  }
  return out;
}

function applyPresence(samples, sampleRate, amountDb = 0) {
  if (!amountDb) return [...samples];
  const hp = onePoleHighpass(samples, sampleRate, 2200);
  const gain = Math.pow(10, amountDb / 20) - 1;
  return samples.map((sample, index) => clamp(sample + hp[index] * gain * 0.18, -1, 1));
}

function applyHarshCut(samples, sampleRate, amountDb = 0) {
  if (!amountDb) return [...samples];
  const harshBand = onePoleHighpass(onePoleLowpass(samples, sampleRate, 4800), sampleRate, 2600);
  const reduction = clamp(Math.abs(amountDb) / 12, 0, 1);
  return samples.map((sample, index) => clamp(sample - harshBand[index] * reduction * 0.45, -1, 1));
}

function applyGentleSaturation(samples, drive = 0) {
  if (!drive) return [...samples];
  const normalizedDrive = clamp(drive / 10, 0, 0.75);
  return samples.map(sample => Math.tanh(sample * (1 + normalizedDrive * 2.5)));
}

function resampleLinear(samples, fromRate, toRate) {
  if (fromRate === toRate) return [...samples];
  const ratio = fromRate / toRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const frac = position - index;
    const left = samples[index] || 0;
    const right = samples[index + 1] || left;
    out[i] = left + (right - left) * frac;
  }
  return out;
}

function getPeakLinear(samples) {
  return samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0) || 0;
}

function linearToDbfs(value) {
  if (value <= 0) return -120;
  return 20 * Math.log10(value);
}

function dbfsToLinear(value) {
  return Math.pow(10, value / 20);
}

function resolveTargetPeak(functionProfile = {}) {
  const id = String(functionProfile.id || '').toLowerCase();
  const name = String(functionProfile.nome || '').toLowerCase();
  const token = `${id} ${name}`;

  if (token.includes('lead') || token.includes('solo')) {
    return { minDb: -5, maxDb: -4, targetDb: -4.5, category: 'lead' };
  }

  if (token.includes('drive') || token.includes('crunch') || token.includes('high_gain') || token.includes('high gain') || token.includes('rhythm')) {
    return { minDb: -6, maxDb: -5, targetDb: -5.5, category: 'drive' };
  }

  return { minDb: -8, maxDb: -6, targetDb: -7, category: 'clean' };
}

function applyAutoGain(samples, functionProfile = {}) {
  const peakLinear = getPeakLinear(samples);
  const peakDb = linearToDbfs(peakLinear);
  const target = resolveTargetPeak(functionProfile);

  if (peakLinear <= 0) {
    return {
      samples: [...samples],
      gainDb: 0,
      peakBeforeDbfs: peakDb,
      peakAfterDbfs: peakDb,
      target
    };
  }

  let desiredGainDb = 0;
  if (peakDb < target.minDb) {
    desiredGainDb = target.targetDb - peakDb;
  } else if (peakDb > target.maxDb) {
    desiredGainDb = target.targetDb - peakDb;
  }

  // Evita "normalização agressiva": pouco boost, trims mais livres.
  desiredGainDb = clamp(desiredGainDb, -12, 4);

  const safePeakCeilingDb = -0.5;
  const maxAllowedGainDb = safePeakCeilingDb - peakDb;
  const appliedGainDb = Math.min(desiredGainDb, maxAllowedGainDb);
  const factor = dbfsToLinear(appliedGainDb);
  const adjusted = samples.map(sample => clamp(sample * factor, -1, 1));
  const peakAfter = linearToDbfs(getPeakLinear(adjusted));

  return {
    samples: adjusted,
    gainDb: Number(appliedGainDb.toFixed(2)),
    peakBeforeDbfs: Number(peakDb.toFixed(2)),
    peakAfterDbfs: Number(peakAfter.toFixed(2)),
    target
  };
}

function convolve(signal, impulse) {
  const output = new Array(signal.length + impulse.length - 1).fill(0);
  for (let i = 0; i < signal.length; i++) {
    const source = signal[i];
    for (let j = 0; j < impulse.length; j++) {
      output[i + j] += source * impulse[j];
    }
  }
  return output;
}

function buildReferenceSignal({ sampleRate, durationSeconds = 3.5, guitarProfile = {}, styleProfile = {}, functionProfile = {} }) {
  const totalSamples = Math.max(1, Math.round(sampleRate * durationSeconds));
  const fundamental = guitarProfile.referenceHz || 110;
  const sparkle = styleProfile.eq_sugerida?.presence_db || 0;
  const attack = functionProfile.transient || 0.55;
  const output = new Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const time = i / sampleRate;
    const envelope = Math.exp(-time * (1.6 - attack * 0.4));
    const vibrato = 1 + Math.sin(time * 2 * Math.PI * 4.2) * 0.002;
    const f0 = fundamental * vibrato;
    const sample =
      Math.sin(2 * Math.PI * f0 * time) * 0.58 +
      Math.sin(2 * Math.PI * f0 * 2 * time) * 0.22 +
      Math.sin(2 * Math.PI * f0 * 3 * time) * 0.09 +
      Math.sin(2 * Math.PI * f0 * 5 * time) * (0.03 + sparkle * 0.0025);
    output[i] = sample * envelope;
  }

  return output;
}

function buildWavBuffer(samples, sampleRate) {
  const clamped = samples.map(sample => clamp(sample, -1, 1));
  const bytesPerSample = 4;
  const dataSize = clamped.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < clamped.length; i++) {
    buffer.writeFloatLE(clamped[i], 44 + i * 4);
  }

  return buffer;
}

class AudioEngine {
  constructor() {
    this.baseDir = path.join(process.cwd(), 'storage', 'audio');
  }

  async ensureStorage() {
    await mkdir(this.baseDir, { recursive: true });
    await mkdir(path.join(this.baseDir, 'renders'), { recursive: true });
    await mkdir(path.join(this.baseDir, 'metadata'), { recursive: true });
    await mkdir(path.join(this.baseDir, 'camilladsp'), { recursive: true });
  }

  buildEqChain(eq = {}) {
    return {
      low_cut_hz: eq.low_cut_hz || 80,
      harsh_cut_db: eq.harsh_cut_db || -2.5,
      harsh_cut_center_hz: eq.harsh_cut_center_hz || 3400,
      high_cut_hz: eq.high_cut_hz || 7800,
      presence_db: eq.presence_db || 1.2
    };
  }

  buildLadspaChain({ styleProfile = {}, deviceProfile = {}, guitarProfile = {} } = {}) {
    const drive = clamp((styleProfile.ladspa?.saturation_drive || 1.2) + (guitarProfile.saturation_bias || 0), 0, 4);
    const compressorMix = clamp(deviceProfile.ladspa?.compressor_mix || 0.12, 0.05, 0.25);
    return {
      plugins: [
        {
          plugin: 'tap_tubewarmth',
          label: 'tap_tubewarmth',
          role: 'organic_smoothing',
          controls: {
            drive,
            warmth: clamp(1.4 + (styleProfile.ladspa?.warmth || 0), 0.8, 3.2)
          }
        },
        {
          plugin: 'sc4m',
          label: 'sc4m',
          role: 'gentle_leveling',
          controls: {
            ratio: 1.6,
            attack_ms: 24,
            release_ms: 140,
            makeup_db: 0.8,
            mix: compressorMix
          }
        }
      ]
    };
  }

  buildCamillaConfig({ irPath, eq, ladspa, outputName, sampleRate }) {
    return `devices:
  samplerate: ${sampleRate}
  chunksize: 1024
  queuelimit: 4

filters:
  cabinet_ir:
    type: Conv
    parameters:
      filename: "${irPath}"
      type: Standard
      format: FLOAT32LE
  low_cut:
    type: Biquad
    parameters:
      type: Highpass
      freq: ${eq.low_cut_hz}
      q: 0.707
  harsh_cut:
    type: Biquad
    parameters:
      type: Peaking
      freq: ${eq.harsh_cut_center_hz || 3400}
      q: 1.1
      gain: ${eq.harsh_cut_db}
  high_cut:
    type: Biquad
    parameters:
      type: Lowpass
      freq: ${eq.high_cut_hz}
      q: 0.707
  presence:
    type: Biquad
    parameters:
      type: Highshelf
      freq: 2500
      q: 0.707
      gain: ${eq.presence_db}

ladspa:
  chain:
    ${ladspa.plugins.map(plugin => `- plugin: ${plugin.plugin}\n      label: ${plugin.label}\n      role: ${plugin.role}`).join('\n    ')}

pipeline:
  - type: Filter
    channel: 0
    names:
      - cabinet_ir
      - low_cut
      - harsh_cut
      - high_cut
      - presence

meta:
  output_name: "${outputName}"
`;
  }

  processSamples(samples, sampleRate, { eq, ladspa, irSamples }) {
    let processed = convolve(samples, irSamples?.length ? irSamples : [1]);
    processed = onePoleHighpass(processed, sampleRate, eq.low_cut_hz);
    processed = applyHarshCut(processed, sampleRate, eq.harsh_cut_db);
    processed = onePoleLowpass(processed, sampleRate, eq.high_cut_hz);
    processed = applyPresence(processed, sampleRate, eq.presence_db);
    processed = applyGentleSaturation(processed, ladspa.plugins[0]?.controls?.drive || 0);
    return processed;
  }

  async renderTone({ outputName, styleProfile, functionProfile, deviceProfile, guitarProfile, blendResult, exportRates = [44100, 48000, 96000] }) {
    await this.ensureStorage();

    const eq = this.buildEqChain({
      ...styleProfile.eq_sugerida,
      ...deviceProfile.eq_base,
      ...guitarProfile.eq_adjustments
    });
    const ladspa = this.buildLadspaChain({ styleProfile, deviceProfile, guitarProfile });
    const camillaConfig = this.buildCamillaConfig({
      irPath: blendResult.filePath,
      eq,
      ladspa,
      outputName,
      sampleRate: 48000
    });

    const configPath = path.join(this.baseDir, 'camilladsp', `${outputName}.yaml`);
    await writeFile(configPath, camillaConfig, 'utf8');

    const renderedFiles = [];
    const baseSignal48 = buildReferenceSignal({
      sampleRate: 48000,
      guitarProfile,
      styleProfile,
      functionProfile
    });
    const processedRaw48 = this.processSamples(baseSignal48, 48000, {
      eq,
      ladspa,
      irSamples: blendResult.irSamples
    });
    const gainStage = applyAutoGain(processedRaw48, functionProfile);
    const processed48 = gainStage.samples;

    for (const rate of exportRates) {
      const sampleRate = SAMPLE_RATES[rate] || 48000;
      const rendered = sampleRate === 48000 ? processed48 : resampleLinear(processed48, 48000, sampleRate);
      const buffer = buildWavBuffer(rendered, sampleRate);
      const filePath = path.join(this.baseDir, 'renders', `${outputName}_${sampleRate}.wav`);
      await writeFile(filePath, buffer);
      renderedFiles.push({ sampleRate, filePath });
    }

    const metadata = {
      outputName,
      generatedAt: new Date().toISOString(),
      engine: 'camilladsp+ladspa-compatible',
      eq,
      ladspa,
      device: deviceProfile.id,
      style: styleProfile.id,
      function: functionProfile.id,
      guitar: guitarProfile.id,
      blend: blendResult.blend,
      gain_stage: gainStage,
      camillaConfigPath: configPath,
      renderedFiles
    };

    const metadataPath = path.join(this.baseDir, 'metadata', `${outputName}.json`);
    await writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');

    log('info', `[AudioEngine] Render gerado: ${outputName}`);
    return {
      outputName,
      filePath: renderedFiles[0]?.filePath || null,
      renderedFiles,
      settings: {
        eq,
        ladspa,
        gainStage,
        camillaConfigPath: configPath
      },
      metadataPath
    };
  }
}

export const audioEngine = new AudioEngine();
