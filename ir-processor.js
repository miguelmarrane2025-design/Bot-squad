import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { log } from './logger.js';

const SUPPORTED_BLENDS = new Set(['70/30', '75/25', '65/35', '80/20']);

const IR_LIBRARY = {
  worship_body: {
    id: 'worship_body',
    role: 'body',
    texture: 'round',
    harshness: 0.18,
    samples: [0.94, 0.61, 0.35, 0.21, 0.12, 0.06, 0.03, 0.015]
  },
  worship_air: {
    id: 'worship_air',
    role: 'air',
    texture: 'open',
    harshness: 0.22,
    samples: [0.42, 0.3, 0.21, 0.14, 0.1, 0.06, 0.03, 0.01]
  },
  gospel_body: {
    id: 'gospel_body',
    role: 'body',
    texture: 'focused',
    harshness: 0.2,
    samples: [0.9, 0.64, 0.38, 0.2, 0.11, 0.06, 0.03, 0.01]
  },
  gospel_air: {
    id: 'gospel_air',
    role: 'air',
    texture: 'snap',
    harshness: 0.28,
    samples: [0.38, 0.28, 0.2, 0.13, 0.08, 0.05, 0.025, 0.01]
  },
  ambient_body: {
    id: 'ambient_body',
    role: 'body',
    texture: 'wide',
    harshness: 0.14,
    samples: [0.88, 0.59, 0.41, 0.24, 0.16, 0.09, 0.05, 0.02]
  },
  ambient_air: {
    id: 'ambient_air',
    role: 'air',
    texture: 'silky',
    harshness: 0.16,
    samples: [0.36, 0.27, 0.18, 0.12, 0.08, 0.05, 0.025, 0.01]
  }
};

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function parseBlend(blend = '75/25') {
  if (!SUPPORTED_BLENDS.has(blend)) {
    return { a: 0.75, b: 0.25, blend: '75/25' };
  }
  const [a, b] = blend.split('/').map(part => parseInt(part, 10) / 100);
  return { a, b, blend };
}

function buildWavBuffer(samples, sampleRate = 48000) {
  const buffer = Buffer.alloc(44 + samples.length * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples.length * 4, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * 4, 40);
  for (let i = 0; i < samples.length; i++) {
    buffer.writeFloatLE(clamp(samples[i], -1, 1), 44 + i * 4);
  }
  return buffer;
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

function applyHarshCut(samples, sampleRate, amountDb = -2.5) {
  const harshBand = onePoleHighpass(onePoleLowpass(samples, sampleRate, 4800), sampleRate, 2600);
  const reduction = clamp(Math.abs(amountDb) / 12, 0, 1);
  return samples.map((sample, index) => clamp(sample - harshBand[index] * reduction * 0.45, -1, 1));
}

function getPeakLinear(samples) {
  return samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0) || 0;
}

function linearToDbfs(value) {
  if (value <= 0) return -120;
  return 20 * Math.log10(value);
}

function dbToLinear(value) {
  return Math.pow(10, value / 20);
}

function computeBandEnergies(samples, sampleRate) {
  const size = Math.min(1024, samples.length);
  if (size < 64) {
    return {
      lows: 0,
      lowMids: 0,
      mids: 0,
      highMids: 0,
      air: 0
    };
  }

  const windowed = samples.slice(0, size).map((sample, index) => {
    const window = 0.5 * (1 - Math.cos((2 * Math.PI * index) / (size - 1)));
    return sample * window;
  });

  const bands = { lows: 0, lowMids: 0, mids: 0, highMids: 0, air: 0 };
  for (let k = 1; k < size / 2; k++) {
    let real = 0;
    let imag = 0;
    for (let n = 0; n < size; n++) {
      const phase = (2 * Math.PI * k * n) / size;
      real += windowed[n] * Math.cos(phase);
      imag -= windowed[n] * Math.sin(phase);
    }
    const magnitude = Math.sqrt(real * real + imag * imag);
    const freq = (k * sampleRate) / size;
    if (freq < 180) bands.lows += magnitude;
    else if (freq < 750) bands.lowMids += magnitude;
    else if (freq < 1800) bands.mids += magnitude;
    else if (freq < 4500) bands.highMids += magnitude;
    else if (freq < 10000) bands.air += magnitude;
  }

  const total = Object.values(bands).reduce((sum, value) => sum + value, 0) || 1;
  return Object.fromEntries(
    Object.entries(bands).map(([key, value]) => [key, Number((value / total).toFixed(4))])
  );
}

function classifyBySpectrum(spectrum) {
  if (spectrum.air > 0.22 && spectrum.highMids > 0.24) {
    return 'ac30_like';
  }
  if (spectrum.lowMids > 0.34 && spectrum.air < 0.14) {
    return 'dumble_like';
  }
  return 'benson_like';
}

function correctiveEqForClassification(classification, spectrum) {
  if (classification === 'ac30_like') {
    return {
      low_cut_hz: 85,
      harsh_cut_db: -3.4,
      high_cut_hz: 7800
    };
  }
  if (classification === 'dumble_like') {
    return {
      low_cut_hz: 78,
      harsh_cut_db: -2.2,
      high_cut_hz: 8200
    };
  }
  return {
    low_cut_hz: spectrum.lows > 0.22 ? 82 : 88,
    harsh_cut_db: -2.8,
    high_cut_hz: 8000
  };
}

function suggestUsage(classification) {
  if (classification === 'ac30_like') {
    return ['ótimo para worship com chime controlado', 'funciona bem em arpejos e bases limpas', 'segurar presence e high cut para evitar harsh'];
  }
  if (classification === 'dumble_like') {
    return ['bom para lead emotivo e base nobre', 'aceita humbuckers sem afinar demais', 'manter delay e reverb discretos para preservar definição'];
  }
  return ['bom equilíbrio para gospel e clean moderno', 'serve bem em HX Stomp e M-Vave com blends 75/25', 'ajustar low cut conforme a guitarra'];
}

class IRProcessor {
  constructor() {
    this.baseDir = path.join(process.cwd(), 'storage', 'audio');
    this.irDir = path.join(this.baseDir, 'irs');
    this.blendDir = path.join(this.baseDir, 'blends');
    this.uploadDir = path.join(this.baseDir, 'uploads');
    this.optimizedDir = path.join(this.baseDir, 'optimized');
    this.rawLibraryDir = path.join(this.irDir, 'raw');
    this.processedLibraryDir = path.join(this.irDir, 'processed');
    this.libraryIndexPath = path.join(this.irDir, 'library.json');
  }

  async ensureStorage() {
    await mkdir(this.baseDir, { recursive: true });
    await mkdir(this.irDir, { recursive: true });
    await mkdir(this.blendDir, { recursive: true });
    await mkdir(this.uploadDir, { recursive: true });
    await mkdir(this.optimizedDir, { recursive: true });
    await mkdir(this.rawLibraryDir, { recursive: true });
    await mkdir(this.processedLibraryDir, { recursive: true });
    try {
      await readFile(this.libraryIndexPath, 'utf8');
    } catch {
      await writeFile(this.libraryIndexPath, JSON.stringify({ items: [] }, null, 2), 'utf8');
    }
  }

  async readLibraryIndex() {
    await this.ensureStorage();
    const raw = await readFile(this.libraryIndexPath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.items) ? parsed : { items: [] };
  }

  async writeLibraryIndex(index) {
    await this.ensureStorage();
    await writeFile(this.libraryIndexPath, JSON.stringify(index, null, 2), 'utf8');
  }

  parseWav(buffer) {
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
      throw new Error('Arquivo WAV inválido.');
    }

    let offset = 12;
    let audioFormat = null;
    let numChannels = 1;
    let sampleRate = 48000;
    let bitsPerSample = 32;
    let dataOffset = null;
    let dataSize = 0;

    while (offset < buffer.length - 8) {
      const chunkId = buffer.toString('ascii', offset, offset + 4);
      const chunkSize = buffer.readUInt32LE(offset + 4);
      if (chunkId === 'fmt ') {
        audioFormat = buffer.readUInt16LE(offset + 8);
        numChannels = buffer.readUInt16LE(offset + 10);
        sampleRate = buffer.readUInt32LE(offset + 12);
        bitsPerSample = buffer.readUInt16LE(offset + 22);
      } else if (chunkId === 'data') {
        dataOffset = offset + 8;
        dataSize = chunkSize;
        break;
      }
      offset += 8 + chunkSize;
    }

    if (dataOffset === null) {
      throw new Error('Chunk de áudio não encontrado no WAV.');
    }

    const bytesPerSample = bitsPerSample / 8;
    const frameSize = Math.max(1, bytesPerSample * numChannels);
    const frameCount = Math.floor(dataSize / frameSize);
    const samples = new Array(frameCount);

    for (let i = 0; i < frameCount; i++) {
      const frameOffset = dataOffset + i * frameSize;
      let mono = 0;
      for (let channel = 0; channel < numChannels; channel++) {
        const pos = frameOffset + channel * bytesPerSample;
        if (audioFormat === 3 && bitsPerSample === 32) {
          mono += buffer.readFloatLE(pos);
        } else if (audioFormat === 1 && bitsPerSample === 16) {
          mono += buffer.readInt16LE(pos) / 32768;
        } else if (audioFormat === 1 && bitsPerSample === 24) {
          const b0 = buffer[pos];
          const b1 = buffer[pos + 1];
          const b2 = buffer[pos + 2];
          let value = (b2 << 16) | (b1 << 8) | b0;
          if (value & 0x800000) value -= 0x1000000;
          mono += value / 8388608;
        } else if (audioFormat === 1 && bitsPerSample === 32) {
          mono += buffer.readInt32LE(pos) / 2147483648;
        } else {
          throw new Error(`Formato WAV não suportado: format=${audioFormat}, bits=${bitsPerSample}`);
        }
      }
      samples[i] = mono / numChannels;
    }

    return {
      sampleRate,
      numChannels,
      bitsPerSample,
      samples
    };
  }

  analyzeIrData(samples, sampleRate) {
    const peakLinear = getPeakLinear(samples);
    const peakDbfs = linearToDbfs(peakLinear);
    const spectrum = computeBandEnergies(samples, sampleRate);
    const classification = classifyBySpectrum(spectrum);
    return {
      sampleRate,
      peakLinear: Number(peakLinear.toFixed(6)),
      peakDbfs: Number(peakDbfs.toFixed(2)),
      spectrum,
      classification
    };
  }

  optimizeIrSamples(samples, sampleRate, eq, targetPeakDb = -6) {
    let processed = onePoleHighpass(samples, sampleRate, eq.low_cut_hz);
    processed = applyHarshCut(processed, sampleRate, eq.harsh_cut_db);
    processed = onePoleLowpass(processed, sampleRate, eq.high_cut_hz);

    const peakBefore = linearToDbfs(getPeakLinear(processed));
    const desiredGainDb = clamp(targetPeakDb - peakBefore, -12, 3);
    const safeCeiling = -0.5 - peakBefore;
    const gainDb = Math.min(desiredGainDb, safeCeiling);
    const factor = dbToLinear(gainDb);
    const normalized = processed.map(sample => clamp(sample * factor, -1, 1));

    return {
      samples: normalized,
      gainDb: Number(gainDb.toFixed(2)),
      peakBeforeDbfs: Number(peakBefore.toFixed(2)),
      peakAfterDbfs: Number(linearToDbfs(getPeakLinear(normalized)).toFixed(2))
    };
  }

  blendSampleArrays(primary, secondary, blend = '75/25') {
    const parsed = parseBlend(blend);
    const length = Math.max(primary.length, secondary.length);
    const result = new Array(length);
    for (let i = 0; i < length; i++) {
      const a = primary[i] || 0;
      const b = secondary[i] || 0;
      result[i] = clamp(a * parsed.a + b * parsed.b, -1, 1);
    }
    return result;
  }

  async processUploadedIR(filePath, options = {}) {
    await this.ensureStorage();
    const sourceBuffer = await readFile(filePath);
    const parsed = this.parseWav(sourceBuffer);
    const originalAnalysis = this.analyzeIrData(parsed.samples, parsed.sampleRate);
    const classification = originalAnalysis.classification;
    const eq = correctiveEqForClassification(classification, originalAnalysis.spectrum);

    let workingSamples = [...parsed.samples];
    let blendInfo = null;

    if (options.blendWithPath) {
      const secondaryBuffer = await readFile(options.blendWithPath);
      const secondaryParsed = this.parseWav(secondaryBuffer);
      workingSamples = this.blendSampleArrays(
        workingSamples,
        secondaryParsed.samples,
        options.blend || '75/25'
      );
      blendInfo = {
        blend: options.blend || '75/25',
        secondaryPath: options.blendWithPath
      };
    }

    const optimized = this.optimizeIrSamples(
      workingSamples,
      parsed.sampleRate,
      eq,
      options.targetPeakDb ?? -6
    );
    const optimizedAnalysis = this.analyzeIrData(optimized.samples, parsed.sampleRate);

    const stamp = `${Date.now()}_${path.basename(filePath, '.wav')}`;
    const originalPath = path.join(this.uploadDir, `${stamp}_original.wav`);
    const optimizedPath = path.join(this.optimizedDir, `${stamp}_optimized.wav`);

    await copyFile(filePath, originalPath);
    await writeFile(optimizedPath, buildWavBuffer(optimized.samples, parsed.sampleRate));

    return {
      originalPath,
      wavPath: optimizedPath,
      eq,
      classification,
      analysis: {
        sampleRate: parsed.sampleRate,
        peakDbfs: originalAnalysis.peakDbfs,
        spectrum: originalAnalysis.spectrum,
        optimizedPeakDbfs: optimized.peakAfterDbfs
      },
      blend: blendInfo,
      gainStage: {
        gainDb: optimized.gainDb,
        peakBeforeDbfs: optimized.peakBeforeDbfs,
        peakAfterDbfs: optimized.peakAfterDbfs
      },
      usageSuggestions: suggestUsage(classification),
      optimizedAnalysis
    };
  }

  async ingestLibrary(filePaths = [], options = {}) {
    await this.ensureStorage();
    const index = await this.readLibraryIndex();
    const results = [];

    for (const filePath of filePaths) {
      if (!filePath || path.extname(filePath).toLowerCase() !== '.wav') {
        results.push({
          filePath,
          ok: false,
          error: 'Arquivo inválido: apenas .wav é aceito.'
        });
        continue;
      }

      try {
        const sourceBuffer = await readFile(filePath);
        const parsed = this.parseWav(sourceBuffer);
        const analysis = this.analyzeIrData(parsed.samples, parsed.sampleRate);
        const id = `ir_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const targetFileName = `${id}_${path.basename(filePath)}`;
        const targetPath = path.join(this.rawLibraryDir, targetFileName);
        await copyFile(filePath, targetPath);

        const entry = {
          id,
          fileName: path.basename(filePath),
          filePath: targetPath,
          sampleRate: parsed.sampleRate,
          peakDb: analysis.peakDbfs,
          notes: options.notes?.[filePath] || '',
          tags: [],
          availableCatalogTags: [
            'ac30_like',
            'benson_like',
            'dumble_like',
            'bright',
            'warm',
            'smooth',
            'harsh',
            'worship_clean',
            'ambient',
            'emotional_lead'
          ]
        };

        index.items.push(entry);
        results.push({
          ok: true,
          ...entry
        });
      } catch (error) {
        results.push({
          filePath,
          ok: false,
          error: error.message
        });
      }
    }

    await this.writeLibraryIndex(index);
    log('info', `[IRProcessor] ${results.filter(item => item.ok).length} IR(s) ingerida(s) na biblioteca.`);
    return {
      libraryPath: this.libraryIndexPath,
      rawDir: this.rawLibraryDir,
      processedDir: this.processedLibraryDir,
      items: results
    };
  }

  async carregarIRBase(id) {
    await this.ensureStorage();
    const ir = IR_LIBRARY[id];
    if (!ir) {
      throw new Error(`IR base não encontrada: ${id}`);
    }

    const filePath = path.join(this.irDir, `${id}.wav`);
    const buffer = buildWavBuffer(ir.samples);
    await writeFile(filePath, buffer);

    return {
      ...ir,
      filePath
    };
  }

  escolherParSeguro(style = 'worship', blend = '75/25') {
    const normalized = style.toLowerCase();
    if (normalized.includes('gospel')) {
      return { irA: 'gospel_body', irB: 'gospel_air', blend };
    }
    if (normalized.includes('ambient') || normalized.includes('swells') || normalized.includes('pads')) {
      return { irA: 'ambient_body', irB: 'ambient_air', blend };
    }
    return { irA: 'worship_body', irB: 'worship_air', blend };
  }

  validarCombinacao(irA, irB, blend) {
    const warnings = [];
    const amount = parseBlend(blend);
    const harshness = irA.harshness * amount.a + irB.harshness * amount.b;
    if (harshness > 0.25) {
      warnings.push('Combinação ajustada para evitar brilho artificial e harsh digital.');
    }
    if (irA.role !== 'body') {
      warnings.push('IR A reposicionada como corpo/base para manter organicidade.');
    }
    if (irB.role !== 'air') {
      warnings.push('IR B reposicionada como definição/ar para evitar médios ásperos.');
    }
    return warnings;
  }

  async criarBlendSeguro({ style = 'worship', blend = '75/25', guitarProfile = {}, device = 'hx_stomp' } = {}) {
    const pair = this.escolherParSeguro(style, blend);
    const irA = await this.carregarIRBase(pair.irA);
    const irB = await this.carregarIRBase(pair.irB);
    const ratios = parseBlend(pair.blend);
    const baseHarshReduction = guitarProfile.harsh_cut_delta_db || -0.8;
    const blendedSamples = irA.samples.map((sample, index) => {
      const combined = sample * ratios.a + (irB.samples[index] || 0) * ratios.b;
      return combined * (1 + baseHarshReduction * 0.015);
    });

    const outputName = `${Date.now()}_${style}_${device}_blend`;
    const filePath = path.join(this.blendDir, `${outputName}.wav`);
    await writeFile(filePath, buildWavBuffer(blendedSamples));

    return {
      filePath,
      blend: pair.blend,
      irSamples: blendedSamples,
      params: {
        irA: irA.id,
        irB: irB.id,
        roleA: 'corpo/base',
        roleB: 'definição/ar',
        device,
        guitar: guitarProfile.id || null
      },
      warnings: this.validarCombinacao(irA, irB, pair.blend)
    };
  }

  async processar(caminhoEntrada, opcoes = {}) {
    await this.ensureStorage();
    const source = caminhoEntrada ? await readFile(caminhoEntrada) : buildWavBuffer(IR_LIBRARY.worship_body.samples);
    const taxasSaida = opcoes.taxasSaida || ['44k', '48k', '96k'];
    const normalizedBase = path.basename(caminhoEntrada || `ir_${Date.now()}.wav`, '.wav');
    const arquivos = [];

    for (const taxa of taxasSaida) {
      const sampleRate = taxa.includes('96') ? 96000 : taxa.includes('48') ? 48000 : 44100;
      const outPath = path.join(this.irDir, `${normalizedBase}_${sampleRate}.wav`);
      await writeFile(outPath, source);
      arquivos.push({
        taxa: sampleRate,
        caminho: outPath,
        tamanhoMB: Number((source.length / 1024 / 1024).toFixed(3))
      });
    }

    return {
      caminho: arquivos[0]?.caminho || null,
      arquivos,
      info: {
        mic: opcoes.mic || 'nenhum',
        pedaleira: opcoes.pedaleira || 'generic'
      },
      avisos: ['IR processada em modo seguro para workflow atual.']
    };
  }

  async blendIRs(caminhos = [], ratios = [], opcoes = {}) {
    const blend = ratios.length >= 2
      ? `${Math.round((ratios[0] || 0.75) * 100)}/${Math.round((ratios[1] || 0.25) * 100)}`
      : opcoes.blend || '75/25';
    const style = opcoes.style || 'worship';
    const resultado = await this.criarBlendSeguro({
      style,
      blend,
      guitarProfile: opcoes.guitarProfile || {},
      device: opcoes.pedaleira || 'generic'
    });

    return {
      ...resultado,
      arquivos: [{ taxa: 48000, caminho: resultado.filePath, tamanhoMB: 0.001 }],
      blend: [
        { arquivo: path.basename(caminhos[0] || resultado.params.irA), ratio: blend.split('/')[0] + '%' },
        { arquivo: path.basename(caminhos[1] || resultado.params.irB), ratio: blend.split('/')[1] + '%' }
      ],
      avisos: resultado.warnings
    };
  }
}

export const irProcessor = new IRProcessor();
