import fs from 'fs-extra';
import path from 'path';
import { randomUUID } from 'crypto';
import { log } from './core/logger.js';
import { audioConverter } from './audio-converter.js';

const ANALYSIS_STORAGE_DIR = path.resolve('/opt/Bot-squad/storage/audio/analysis');

const TONAL_FAMILIES = {
  ac30_like: {
    ganho: 4.2,
    brilho: 8.0,
    graves: 4.5,
    medios: 5.3,
    harsh: 5.0,
    compressaoPercebida: 4.2,
    ambiencia: 3.2,
    delayReverb: 3.0
  },
  benson_like: {
    ganho: 3.4,
    brilho: 5.8,
    graves: 5.7,
    medios: 6.4,
    harsh: 2.4,
    compressaoPercebida: 4.5,
    ambiencia: 3.1,
    delayReverb: 2.8
  },
  dumble_like: {
    ganho: 5.8,
    brilho: 5.1,
    graves: 5.8,
    medios: 7.7,
    harsh: 2.2,
    compressaoPercebida: 6.3,
    ambiencia: 3.2,
    delayReverb: 2.3
  },
  fender_like: {
    ganho: 2.8,
    brilho: 7.1,
    graves: 6.8,
    medios: 4.6,
    harsh: 3.1,
    compressaoPercebida: 3.6,
    ambiencia: 3.0,
    delayReverb: 2.7
  },
  matchless_like: {
    ganho: 4.8,
    brilho: 8.4,
    graves: 4.8,
    medios: 6.5,
    harsh: 5.9,
    compressaoPercebida: 4.6,
    ambiencia: 3.4,
    delayReverb: 3.0
  },
  badcat_like: {
    ganho: 6.1,
    brilho: 7.3,
    graves: 5.3,
    medios: 6.7,
    harsh: 5.2,
    compressaoPercebida: 5.5,
    ambiencia: 3.1,
    delayReverb: 2.7
  }
};

const PROVABLE_USE_CASES = {
  worship_clean: {
    ganho: 2.5,
    brilho: 7.0,
    graves: 5.8,
    medios: 4.8,
    harsh: 2.8,
    compressaoPercebida: 3.7,
    ambiencia: 3.5,
    delayReverb: 3.0
  },
  ambient_worship: {
    ganho: 2.8,
    brilho: 6.8,
    graves: 5.2,
    medios: 4.8,
    harsh: 2.6,
    compressaoPercebida: 3.6,
    ambiencia: 7.8,
    delayReverb: 8.3
  },
  church_drive: {
    ganho: 5.7,
    brilho: 6.1,
    graves: 5.0,
    medios: 6.4,
    harsh: 4.1,
    compressaoPercebida: 5.0,
    ambiencia: 3.4,
    delayReverb: 3.3
  },
  emotional_lead: {
    ganho: 6.6,
    brilho: 6.2,
    graves: 4.9,
    medios: 7.2,
    harsh: 3.8,
    compressaoPercebida: 6.3,
    ambiencia: 4.4,
    delayReverb: 5.1
  }
};

class ToneAnalyzer {
  async analyzeFile(filePath, options = {}) {
    if (!filePath) {
      throw new Error('filePath é obrigatório para analisar o áudio de referência.');
    }

    const absolutePath = path.resolve(filePath);
    const exists = await fs.pathExists(absolutePath);
    if (!exists) {
      throw new Error(`Arquivo não encontrado: ${absolutePath}`);
    }

    const preparedAudio = await audioConverter.prepareForAnalysis(absolutePath, options);

    try {
      const buffer = await fs.readFile(preparedAudio.analysisPath);
      const wavData = this._parseWAV(buffer);

      if (!wavData) {
        throw new Error(
          'Formato de áudio ainda não suportado para análise heurística local. ' +
          'Use mp3, m4a ou wav válido.'
        );
      }

      const monoSamples = this._toMono(wavData.samples, wavData.numChannels);
      const features = this._extractFeatures(monoSamples, wavData.sampleRate);
      const perceptual = this._toPerceptualProfile(features);
      const tonalFamily = this._classifyProfile(perceptual, TONAL_FAMILIES, absolutePath);
      const probableUse = this._classifyProfile(perceptual, PROVABLE_USE_CASES, absolutePath);

      return {
        id: randomUUID(),
        filePath: absolutePath,
        fileName: path.basename(absolutePath),
        analyzedAt: new Date().toISOString(),
        engine: 'heuristic_reference_tone_analyzer_v1',
        honestyNote: 'Inferência por família tonal e traços perceptíveis. Não tenta adivinhar o amp exato.',
        technical: {
          sampleRate: wavData.sampleRate,
          numChannels: wavData.numChannels,
          bitsPerSample: wavData.bitsPerSample,
          durationSeconds: Number((monoSamples.length / wavData.sampleRate).toFixed(3)),
          format: wavData.audioFormat === 3 ? 'wav_float' : 'wav_pcm',
          originalExtension: path.extname(absolutePath).toLowerCase().replace('.', '') || 'unknown',
          convertedBeforeAnalysis: preparedAudio.converted
        },
        perceptual,
        derivedFeatures: features,
        tonalFamily,
        probableUse
      };
    } finally {
      await preparedAudio.cleanup();
    }
  }

  async saveAnalysis(analysis, options = {}) {
    const storageDir = path.resolve(options.storageDir || ANALYSIS_STORAGE_DIR);
    await fs.ensureDir(storageDir);

    const fileBase = this._sanitizeFileName(path.parse(analysis.fileName || analysis.id).name);
    const outputPath = path.join(storageDir, `${fileBase}-${analysis.id}.json`);
    await fs.writeJson(outputPath, analysis, { spaces: 2 });

    return outputPath;
  }

  _classifyProfile(perceptual, profiles, filePath) {
    const hints = this._collectFileNameHints(filePath);
    const ranked = Object.entries(profiles)
      .map(([id, profile]) => {
        const distance = this._profileDistance(perceptual, profile);
        const hintBoost = hints.includes(id) ? 0.18 : 0;
        const confidence = this._clamp(1 - distance / 7.5 + hintBoost, 0.05, 0.97);
        return { id, confidence: Number(confidence.toFixed(3)) };
      })
      .sort((a, b) => b.confidence - a.confidence);

    return {
      primary: ranked[0],
      alternatives: ranked.slice(1, 3)
    };
  }

  _collectFileNameHints(filePath) {
    const name = path.basename(filePath).toLowerCase();
    return Object.keys(TONAL_FAMILIES).filter((family) => {
      const token = family.replace('_like', '').replace(/_/g, '');
      return name.includes(token);
    });
  }

  _profileDistance(perceptual, profile) {
    const weights = {
      ganho: 1.2,
      brilho: 1.1,
      graves: 0.9,
      medios: 1.0,
      harsh: 1.0,
      compressaoPercebida: 1.1,
      ambiencia: 0.8,
      delayReverb: 0.9
    };

    let weightedDistance = 0;
    let totalWeight = 0;

    for (const [key, weight] of Object.entries(weights)) {
      weightedDistance += Math.abs((perceptual[key] || 0) - (profile[key] || 0)) * weight;
      totalWeight += weight;
    }

    return weightedDistance / totalWeight;
  }

  _extractFeatures(samples, sampleRate) {
    const maxSamples = Math.min(samples.length, sampleRate * 18);
    const limited = samples.slice(0, maxSamples);
    const absValues = limited.map((sample) => Math.abs(sample));
    const peak = Math.max(...absValues, 1e-6);
    const rms = Math.sqrt(limited.reduce((sum, sample) => sum + sample * sample, 0) / Math.max(limited.length, 1));
    const crestFactor = peak / Math.max(rms, 1e-6);

    let zeroCrossings = 0;
    for (let i = 1; i < limited.length; i += 1) {
      if ((limited[i - 1] >= 0 && limited[i] < 0) || (limited[i - 1] < 0 && limited[i] >= 0)) {
        zeroCrossings += 1;
      }
    }

    const frameSize = 2048;
    const hopSize = 1024;
    const frameEnergies = [];
    for (let start = 0; start + frameSize <= limited.length; start += hopSize) {
      let frameSum = 0;
      for (let i = 0; i < frameSize; i += 1) {
        const sample = limited[start + i];
        frameSum += sample * sample;
      }
      frameEnergies.push(Math.sqrt(frameSum / frameSize));
    }

    const sortedEnergies = [...frameEnergies].sort((a, b) => a - b);
    const p10 = sortedEnergies[Math.floor(sortedEnergies.length * 0.1)] || 0;
    const p90 = sortedEnergies[Math.floor(sortedEnergies.length * 0.9)] || 0;
    const dynamicsSpread = p90 - p10;

    const firstHalfRms = this._segmentRms(limited.slice(0, Math.floor(limited.length / 2)));
    const secondHalfRms = this._segmentRms(limited.slice(Math.floor(limited.length / 2)));
    const sustainRatio = secondHalfRms / Math.max(firstHalfRms, 1e-6);

    const bandEnergies = this._estimateBandEnergies(limited, sampleRate);
    const totalBandEnergy = Object.values(bandEnergies).reduce((sum, value) => sum + value, 0) || 1;
    const spectralCentroid = (
      bandEnergies.low * 180 +
      bandEnergies.lowMid * 520 +
      bandEnergies.mid * 1350 +
      bandEnergies.highMid * 3200 +
      bandEnergies.high * 6200
    ) / totalBandEnergy;

    return {
      rmsDb: Number((20 * Math.log10(Math.max(rms, 1e-6))).toFixed(2)),
      peakDb: Number((20 * Math.log10(Math.max(peak, 1e-6))).toFixed(2)),
      crestFactor: Number(crestFactor.toFixed(3)),
      zeroCrossRate: Number((zeroCrossings / Math.max(limited.length - 1, 1)).toFixed(4)),
      dynamicsSpread: Number(dynamicsSpread.toFixed(4)),
      sustainRatio: Number(sustainRatio.toFixed(4)),
      spectralCentroidHz: Number(spectralCentroid.toFixed(1)),
      lowEnergyRatio: Number((bandEnergies.low / totalBandEnergy).toFixed(4)),
      lowMidEnergyRatio: Number((bandEnergies.lowMid / totalBandEnergy).toFixed(4)),
      midEnergyRatio: Number((bandEnergies.mid / totalBandEnergy).toFixed(4)),
      highMidEnergyRatio: Number((bandEnergies.highMid / totalBandEnergy).toFixed(4)),
      highEnergyRatio: Number((bandEnergies.high / totalBandEnergy).toFixed(4))
    };
  }

  _estimateBandEnergies(samples, sampleRate) {
    const probe = samples.slice(0, Math.min(samples.length, 4096));
    const bands = {
      low: [90, 140, 220],
      lowMid: [320, 420, 650],
      mid: [900, 1300, 1800],
      highMid: [2600, 3400, 4200],
      high: [5200, 6800, 8200]
    };

    return Object.fromEntries(
      Object.entries(bands).map(([name, frequencies]) => {
        const value = frequencies.reduce((sum, frequency) => sum + this._goertzelEnergy(probe, sampleRate, frequency), 0);
        return [name, value];
      })
    );
  }

  _goertzelEnergy(samples, sampleRate, targetFrequency) {
    const normalizedFrequency = targetFrequency / sampleRate;
    const omega = 2 * Math.PI * normalizedFrequency;
    const coeff = 2 * Math.cos(omega);
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;

    for (const sample of samples) {
      s0 = sample + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }

    return s1 * s1 + s2 * s2 - coeff * s1 * s2;
  }

  _toPerceptualProfile(features) {
    const gain = this._scale(features.rmsDb, -32, -8, 0, 10);
    const brilho = this._scale(
      features.highEnergyRatio + features.highMidEnergyRatio * 0.7 + features.spectralCentroidHz / 12000,
      0.22,
      1.4,
      0,
      10
    );
    const graves = this._scale(features.lowEnergyRatio + features.lowMidEnergyRatio * 0.4, 0.1, 0.55, 0, 10);
    const medios = this._scale(features.midEnergyRatio + features.lowMidEnergyRatio * 0.6, 0.12, 0.58, 0, 10);
    const harsh = this._scale(features.highMidEnergyRatio * 1.6 + features.zeroCrossRate * 3.5, 0.12, 0.95, 0, 10);
    const compressaoPercebida = this._scale(
      (1 / Math.max(features.crestFactor, 1.05)) * 5 + (1 - Math.min(features.dynamicsSpread / 0.25, 1)),
      0.5,
      5.4,
      0,
      10
    );
    const ambiencia = this._scale(features.sustainRatio + features.dynamicsSpread * 0.8, 0.18, 1.15, 0, 10);
    const delayReverb = this._scale(features.sustainRatio + features.highEnergyRatio * 0.25, 0.18, 1.05, 0, 10);

    return {
      ganho: Number(gain.toFixed(2)),
      brilho: Number(brilho.toFixed(2)),
      graves: Number(graves.toFixed(2)),
      medios: Number(medios.toFixed(2)),
      harsh: Number(harsh.toFixed(2)),
      compressaoPercebida: Number(compressaoPercebida.toFixed(2)),
      ambiencia: Number(ambiencia.toFixed(2)),
      delayReverb: Number(delayReverb.toFixed(2))
    };
  }

  _segmentRms(samples) {
    if (!samples.length) {
      return 0;
    }

    const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
    return Math.sqrt(power);
  }

  _parseWAV(buffer) {
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
      return null;
    }

    let offset = 12;
    let audioFormat;
    let numChannels;
    let sampleRate;
    let bitsPerSample;
    let dataOffset;
    let dataSize;

    while (offset + 8 <= buffer.length) {
      const chunkId = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);

      if (chunkId === 'fmt ') {
        audioFormat = buffer.readUInt16LE(offset + 8);
        numChannels = buffer.readUInt16LE(offset + 10);
        sampleRate = buffer.readUInt32LE(offset + 12);
        bitsPerSample = buffer.readUInt16LE(offset + 22);
      }

      if (chunkId === 'data') {
        dataOffset = offset + 8;
        dataSize = chunkSize;
        break;
      }

      offset += 8 + chunkSize + (chunkSize % 2);
    }

    if (!audioFormat || !numChannels || !sampleRate || !bitsPerSample || dataOffset == null || dataSize == null) {
      return null;
    }

    if (![1, 3].includes(audioFormat)) {
      return null;
    }

    const bytesPerSample = bitsPerSample / 8;
    const sampleCount = dataSize / bytesPerSample;
    const samples = new Array(sampleCount);

    for (let i = 0; i < sampleCount; i += 1) {
      const sampleOffset = dataOffset + i * bytesPerSample;

      if (audioFormat === 3 && bitsPerSample === 32) {
        samples[i] = buffer.readFloatLE(sampleOffset);
        continue;
      }

      if (audioFormat === 1 && bitsPerSample === 16) {
        samples[i] = buffer.readInt16LE(sampleOffset) / 32768;
        continue;
      }

      if (audioFormat === 1 && bitsPerSample === 24) {
        const value = buffer.readIntLE(sampleOffset, 3);
        samples[i] = value / 8388608;
        continue;
      }

      if (audioFormat === 1 && bitsPerSample === 32) {
        samples[i] = buffer.readInt32LE(sampleOffset) / 2147483648;
        continue;
      }

      return null;
    }

    return { samples, sampleRate, numChannels, bitsPerSample, audioFormat };
  }

  _toMono(samples, numChannels) {
    if (!numChannels || numChannels === 1) {
      return samples;
    }

    const mono = [];
    for (let i = 0; i < samples.length; i += numChannels) {
      let sum = 0;
      for (let channel = 0; channel < numChannels; channel += 1) {
        sum += samples[i + channel] || 0;
      }
      mono.push(sum / numChannels);
    }
    return mono;
  }

  _scale(value, inMin, inMax, outMin, outMax) {
    if (inMax === inMin) {
      return outMin;
    }

    const ratio = (value - inMin) / (inMax - inMin);
    return this._clamp(outMin + ratio * (outMax - outMin), outMin, outMax);
  }

  _clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  _sanitizeFileName(value) {
    return value.replace(/[^a-zA-Z0-9-_]+/g, '_').replace(/^_+|_+$/g, '') || 'analysis';
  }
}

export const toneAnalyzer = new ToneAnalyzer();

export async function analyzeReferenceTone(filePath, options = {}) {
  const analysis = await toneAnalyzer.analyzeFile(filePath, options);
  log('info', `[ToneAnalyzer] Análise concluída para ${analysis.fileName}`);
  return analysis;
}
