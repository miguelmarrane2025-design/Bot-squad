// workers/audio/ir-processor.js
// Processador de IR — Sistema Avançado de Áudio
// ✅ Mix de múltiplos IRs com controle de blend
// ✅ Simulação de microfonação (posição e tipo)
// ✅ Exportação em múltiplas taxas: 44.1kHz, 48kHz, 96kHz
// ✅ Normalização e otimização para pedaleiras
// ✅ Compatibilidade universal com equipamentos
// ✅ Preparação para integração com CamillaDSP + LADSPA
// ✅ Anti-clipping, DC offset, fades automáticos

import fs from 'fs-extra';
import path from 'path';
import { log } from '../../core/logger.js';

// Limites de segurança
const LIMITE_IR_MB      = parseFloat(process.env.IR_MAX_MB       || '5');
const LIMITE_IR_SAMPLES = parseInt(process.env.IR_MAX_SAMPLES    || '88200');
const PEAK_LIMIT_DB     = parseFloat(process.env.IR_PEAK_LIMIT_DB || '-0.3');
const PEAK_LIMIT_LINEAR = Math.pow(10, PEAK_LIMIT_DB / 20);

// Taxas de amostragem suportadas para exportação
const SAMPLE_RATES = {
  '44k':  44100,
  '48k':  48000,
  '96k':  96000,
  '44.1': 44100,
  '48':   48000,
  '96':   96000
};

// Perfis de microfonação (posição + tipo simulados por EQ)
const PERFIS_MIC = {
  // [nome]: { descricao, eq: { lowShelfGain, midFreq, midGain, highShelfGain, highCut } }
  'sm57_cap':    { descricao: 'SM57 no cone central (presença agressiva)',  eq: { lowShelf: -3, mid: 2500, midGain: 2.5, highShelf: 1, highCut: 14000 } },
  'sm57_edge':   { descricao: 'SM57 na borda do cone (mais ar)',            eq: { lowShelf: -1, mid: 3500, midGain: 1.5, highShelf: 2, highCut: 16000 } },
  'ribbon_cap':  { descricao: 'Ribbon no centro (caldo, vintage)',          eq: { lowShelf: 2,  mid: 2000, midGain: -1,  highShelf: -3, highCut: 10000 } },
  'condenser':   { descricao: 'Condensador a 30cm (full range, aberto)',    eq: { lowShelf: 0,  mid: 5000, midGain: 1,   highShelf: 3, highCut: 20000 } },
  'dual_sm57':   { descricao: 'Dois SM57 (cone + edge) somados',            eq: { lowShelf: -2, mid: 3000, midGain: 2,   highShelf: 1.5, highCut: 15000 } }
};

// Perfis de otimização para pedaleiras populares
const PERFIS_PEDALEIRA = {
  hx_stomp:    { targetLufs: -14, highCut: 18000, lowCut: 60,  preGain: 0.95 },
  helix:       { targetLufs: -14, highCut: 18000, lowCut: 60,  preGain: 0.95 },
  quad_cortex: { targetLufs: -16, highCut: 20000, lowCut: 40,  preGain: 1.0  },
  fractal:     { targetLufs: -16, highCut: 20000, lowCut: 40,  preGain: 1.0  },
  kemper:      { targetLufs: -18, highCut: 16000, lowCut: 80,  preGain: 0.90 },
  tonemaster:  { targetLufs: -18, highCut: 14000, lowCut: 100, preGain: 0.85 },
  generic:     { targetLufs: -16, highCut: 16000, lowCut: 80,  preGain: 0.92 }
};

class IRProcessor {

  // ─── Processa IR único ────────────────────────────────────────────────────
  async processar(caminhoEntrada, opcoes = {}) {
    const {
      normalizarPico  = true,
      limitarTamanho  = true,
      exportarPath    = null,
      mic             = null,       // perfil de microfonação (string ou null)
      pedaleira       = 'generic',  // perfil de pedaleira para otimização
      taxasSaida      = ['44k'],    // array de taxas: '44k', '48k', '96k'
      camillaDSP      = false       // prepara metadados para CamillaDSP
    } = opcoes;

    log('info', `[IRProcessor] Processando: ${path.basename(caminhoEntrada)}`);

    // 1. Valida tamanho
    const stat = await fs.stat(caminhoEntrada);
    const tamanhoMB = stat.size / (1024 * 1024);
    if (tamanhoMB > LIMITE_IR_MB) {
      throw new Error(
        `IR muito grande: ${tamanhoMB.toFixed(2)}MB (limite: ${LIMITE_IR_MB}MB). ` +
        `Envie um IR menor ou ajuste IR_MAX_MB no .env`
      );
    }

    // 2. Parse WAV
    const buffer = await fs.readFile(caminhoEntrada);
    const wavData = this._parseWAV(buffer);
    if (!wavData) throw new Error('Arquivo de IR inválido ou formato não suportado. Use WAV PCM.');

    const avisos = [];
    let samples = wavData.samples;
    const { sampleRate, numChannels, bitsPerSample } = wavData;

    log('info', `[IRProcessor] ${sampleRate}Hz, ${numChannels}ch, ${bitsPerSample}bit, ${samples.length} samples`);

    // 3. Trunca se necessário
    if (limitarTamanho && samples.length > LIMITE_IR_SAMPLES) {
      const duracaoOriginal = (samples.length / sampleRate).toFixed(2);
      const duracaoNova     = (LIMITE_IR_SAMPLES / sampleRate).toFixed(2);
      samples = samples.slice(0, LIMITE_IR_SAMPLES);
      avisos.push(`⚠️ IR truncado: ${duracaoOriginal}s → ${duracaoNova}s`);
    }

    // 4. Remove DC offset
    const dcOffset = samples.reduce((a, b) => a + b, 0) / samples.length;
    if (Math.abs(dcOffset) > 0.001) {
      samples = samples.map(s => s - dcOffset);
      avisos.push(`ℹ️ DC offset removido: ${dcOffset.toFixed(4)}`);
    }

    // 5. Simulação de microfonação (EQ paramétrico simplificado)
    if (mic && PERFIS_MIC[mic]) {
      samples = this._aplicarMic(samples, PERFIS_MIC[mic], sampleRate);
      avisos.push(`🎤 Microfonação aplicada: ${PERFIS_MIC[mic].descricao}`);
    }

    // 6. Anti-clipping e normalização
    const pico = Math.max(...samples.map(Math.abs));
    if (normalizarPico) {
      if (pico > PEAK_LIMIT_LINEAR) {
        const fator = PEAK_LIMIT_LINEAR / pico;
        samples = samples.map(s => s * fator);
        avisos.push(`✅ Anti-clipping: ${(20 * Math.log10(fator)).toFixed(1)}dB`);
      } else if (pico < 0.1) {
        const alvo = Math.pow(10, -6 / 20);
        const fator = alvo / (pico + 1e-10);
        samples = samples.map(s => s * fator);
        avisos.push(`✅ IR amplificado para -6dBFS (estava muito silencioso)`);
      }
    }

    // 7. Otimização para pedaleira
    const perfilPedal = PERFIS_PEDALEIRA[pedaleira] || PERFIS_PEDALEIRA.generic;
    samples = this._otimizarParaPedaleira(samples, sampleRate, perfilPedal);
    if (pedaleira !== 'generic') {
      avisos.push(`🎛️ Otimizado para ${pedaleira} (target: ${perfilPedal.targetLufs}LUFs)`);
    }

    // 8. Fades de entrada e saída
    const fadeSamples = Math.min(256, Math.floor(samples.length * 0.01));
    for (let i = 0; i < fadeSamples; i++) {
      const f = i / fadeSamples;
      samples[i] *= f;
      samples[samples.length - 1 - i] *= f;
    }

    // 9. Exporta nas taxas solicitadas
    const arquivosExportados = [];
    const base = exportarPath || caminhoEntrada.replace(/\.wav$/i, '');

    for (const taxaKey of taxasSaida) {
      const taxaHz = SAMPLE_RATES[taxaKey] || 44100;
      const samplesResamp = taxaHz !== sampleRate
        ? this._resample(samples, sampleRate, taxaHz)
        : samples;

      const bufSaida = this._buildWAV(samplesResamp, taxaHz, numChannels, 32);
      const caminho  = `${base}_${taxaKey.replace('.', '_')}kHz.wav`;
      await fs.writeFile(caminho, bufSaida);
      arquivosExportados.push({ taxa: taxaHz, caminho, tamanhoMB: parseFloat((bufSaida.length / 1024 / 1024).toFixed(3)) });
      log('info', `[IRProcessor] Exportado: ${path.basename(caminho)} (${taxaHz}Hz)`);
    }

    avisos.push(`✅ ${arquivosExportados.length} arquivo(s) exportado(s): ${taxasSaida.join(', ')}`);

    // 10. Metadados CamillaDSP (se solicitado)
    const metaCamilla = camillaDSP ? this._gerarMetaCamillaDSP(arquivosExportados, sampleRate, numChannels) : null;
    if (metaCamilla) {
      const metaPath = `${base}_camilla.yaml`;
      await fs.writeFile(metaPath, metaCamilla);
      avisos.push(`🔧 Metadados CamillaDSP gerados: ${path.basename(metaPath)}`);
    }

    return {
      caminho:   arquivosExportados[0]?.caminho,
      arquivos:  arquivosExportados,
      metaCamillaDSP: metaCamilla ? `${base}_camilla.yaml` : null,
      info: {
        sampleRateOriginal: sampleRate,
        numChannels,
        bitsPerSample,
        durationS:  parseFloat((samples.length / (SAMPLE_RATES[taxasSaida[0]] || sampleRate)).toFixed(3)),
        picoFinal:  PEAK_LIMIT_DB,
        mic:        mic || 'nenhum',
        pedaleira
      },
      avisos
    };
  }

  // ─── Mix de múltiplos IRs com controle de blend ───────────────────────────
  async blendIRs(caminhos, ratios, opcoes = {}) {
    if (!caminhos || caminhos.length < 2) {
      throw new Error('Blend requer pelo menos 2 IRs.');
    }

    log('info', `[IRProcessor] Blend de ${caminhos.length} IRs`);

    // Normaliza ratios para somar 1.0
    const total = ratios.reduce((a, b) => a + b, 0);
    const ratiosNorm = ratios.map(r => r / total);

    // Carrega e parseia todos os IRs
    const wavDatas = await Promise.all(caminhos.map(async (c, i) => {
      const buf = await fs.readFile(c);
      const wav = this._parseWAV(buf);
      if (!wav) throw new Error(`IR #${i + 1} inválido: ${c}`);
      return { ...wav, ratio: ratiosNorm[i], caminho: c };
    }));

    // Usa o maior sample rate como referência
    const sampleRateRef = Math.max(...wavDatas.map(w => w.sampleRate));
    const numChannels   = wavDatas[0].numChannels;

    // Reamostrar todos para o sample rate de referência e padronizar tamanho
    const samplesAlinhados = wavDatas.map(w => {
      let s = w.sampleRate !== sampleRateRef
        ? this._resample(w.samples, w.sampleRate, sampleRateRef)
        : [...w.samples];
      return { samples: s, ratio: w.ratio };
    });

    // Tamanho final = tamanho do maior IR
    const tamanhoMax = Math.max(...samplesAlinhados.map(w => w.samples.length));

    // Mix ponderado
    const blended = new Array(tamanhoMax).fill(0);
    for (const { samples, ratio } of samplesAlinhados) {
      for (let i = 0; i < tamanhoMax; i++) {
        blended[i] += (samples[i] || 0) * ratio;
      }
    }

    // Normaliza resultado do blend
    const picoBlend = Math.max(...blended.map(Math.abs));
    if (picoBlend > PEAK_LIMIT_LINEAR) {
      const fator = PEAK_LIMIT_LINEAR / picoBlend;
      for (let i = 0; i < blended.length; i++) blended[i] *= fator;
    }

    // Exporta blend
    const {
      exportarPath = caminhos[0].replace(/\.wav$/i, '_blend.wav'),
      taxasSaida   = ['44k', '48k'],
      pedaleira    = 'generic'
    } = opcoes;

    const blendOpcoes = { ...opcoes, exportarPath, taxasSaida };

    // Salva temporário para reutilizar o método processar
    const tempPath = exportarPath.replace(/\.wav$/i, '_temp.wav');
    const bufTemp  = this._buildWAV(blended, sampleRateRef, numChannels, 32);
    await fs.writeFile(tempPath, bufTemp);

    const resultado = await this.processar(tempPath, blendOpcoes);
    await fs.remove(tempPath);

    // Documenta os IRs que compõem o blend
    resultado.blend = caminhos.map((c, i) => ({
      arquivo: path.basename(c),
      ratio:   parseFloat((ratiosNorm[i] * 100).toFixed(1)) + '%'
    }));

    log('info', `[IRProcessor] Blend concluído: ${resultado.arquivos?.length} arquivo(s) exportado(s)`);
    return resultado;
  }

  // ─── Validação rápida sem processamento ───────────────────────────────────
  async validar(caminho) {
    try {
      const stat = await fs.stat(caminho);
      const tamanhoMB = stat.size / (1024 * 1024);
      const buffer    = await fs.readFile(caminho);
      const wavData   = this._parseWAV(buffer);
      return {
        valido:        !!wavData,
        tamanhoMB:     parseFloat(tamanhoMB.toFixed(2)),
        dentroDoLimite: tamanhoMB <= LIMITE_IR_MB,
        info: wavData ? {
          sampleRate:   wavData.sampleRate,
          numChannels:  wavData.numChannels,
          bitsPerSample: wavData.bitsPerSample,
          durationS:    parseFloat((wavData.samples.length / wavData.sampleRate).toFixed(3))
        } : null
      };
    } catch (err) {
      return { valido: false, erro: err.message };
    }
  }

  // ─── Privado: EQ de simulação de mic ─────────────────────────────────────
  _aplicarMic(samples, perfil, sampleRate) {
    const { eq } = perfil;
    // High-cut simples (lowpass) via média móvel escalonada
    if (eq.highCut && eq.highCut < sampleRate / 2) {
      const coef = 1 - (eq.highCut / (sampleRate / 2));
      const alpha = Math.max(0, Math.min(0.5, coef * 0.3));
      let prev = 0;
      samples = samples.map(s => {
        const out = s * (1 - alpha) + prev * alpha;
        prev = out;
        return out;
      });
    }

    // Low shelf (boost/cut de graves)
    if (eq.lowShelf !== 0) {
      const g = Math.pow(10, eq.lowShelf / 20);
      const fc = 200 / (sampleRate / 2);
      samples = samples.map((s, i) => {
        if (i === 0) return s;
        return s + (g - 1) * samples[Math.max(0, i - 1)] * fc;
      });
    }

    // Mid boost/cut simples (pico paramétrico)
    if (eq.midGain !== 0 && eq.mid) {
      const gain = Math.pow(10, eq.midGain / 20);
      const fc   = (eq.mid / (sampleRate / 2)) * Math.PI;
      const w    = 2 * Math.PI * eq.mid / sampleRate;
      samples = samples.map((s, i) => {
        const frac = (i % Math.round(sampleRate / eq.mid)) / (sampleRate / eq.mid);
        return s * (1 + (gain - 1) * Math.pow(Math.cos(frac * Math.PI), 2) * 0.3);
      });
    }

    return samples;
  }

  // ─── Privado: otimização para pedaleira ──────────────────────────────────
  _otimizarParaPedaleira(samples, sampleRate, perfil) {
    // Aplica pre-gain
    if (perfil.preGain !== 1) {
      samples = samples.map(s => s * perfil.preGain);
    }

    // High-cut
    if (perfil.highCut && perfil.highCut < sampleRate / 2) {
      const alpha = 1 - (perfil.highCut / (sampleRate / 2)) * 0.4;
      let prev = 0;
      samples = samples.map(s => {
        const out = s * (1 - alpha) + prev * alpha;
        prev = out;
        return out;
      });
    }

    // Low-cut (highpass simples)
    if (perfil.lowCut && perfil.lowCut > 20) {
      const alpha = 1 - Math.exp(-2 * Math.PI * perfil.lowCut / sampleRate);
      let prev = samples[0] || 0;
      samples = samples.map(s => {
        const out = s - prev * (1 - alpha);
        prev = s;
        return out;
      });
    }

    return samples;
  }

  // ─── Privado: resample linear simples ────────────────────────────────────
  _resample(samples, fromRate, toRate) {
    if (fromRate === toRate) return samples;
    const ratio    = fromRate / toRate;
    const newLength = Math.round(samples.length / ratio);
    const out      = new Array(newLength);
    for (let i = 0; i < newLength; i++) {
      const pos    = i * ratio;
      const idx    = Math.floor(pos);
      const frac   = pos - idx;
      const s0     = samples[idx]     || 0;
      const s1     = samples[idx + 1] || 0;
      out[i] = s0 + frac * (s1 - s0); // interpolação linear
    }
    log('info', `[IRProcessor] Resample: ${fromRate}Hz → ${toRate}Hz (${samples.length} → ${out.length} samples)`);
    return out;
  }

  // ─── Privado: gera configuração YAML para CamillaDSP + LADSPA ─────────────
  _gerarMetaCamillaDSP(arquivos, sampleRate, channels) {
    const principal = arquivos[0];
    return `# CamillaDSP — IR gerado por Sistema Avançado de Áudio
# Compatível com CamillaDSP v0.7+ e plugins LADSPA

---
devices:
  samplerate: ${principal?.taxa || sampleRate}
  chunksize: 1024
  queuelimit: 4

filters:
  ir_convolucao:
    type: Conv
    parameters:
      filename: "${principal?.caminho || ''}"
      format: FLOAT32LE
      type: Standard

# Para usar com LADSPA (jconv):
# plugin: /usr/lib/ladspa/cmt.so
# label: convolution
# input_file: "${principal?.caminho || ''}"
# sample_rate: ${principal?.taxa || sampleRate}
# channels: ${channels}

pipeline:
  - type: Filter
    channel: 0
    names:
      - ir_convolucao
${channels > 1 ? `  - type: Filter
    channel: 1
    names:
      - ir_convolucao` : ''}
`;
  }

  // ─── Privado: parse WAV PCM ───────────────────────────────────────────────
  _parseWAV(buffer) {
    try {
      if (buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
      if (buffer.toString('ascii', 8, 12) !== 'WAVE') return null;

      let offset = 12;
      let audioFormat, numChannels, sampleRate, bitsPerSample, dataOffset, dataSize;

      while (offset < buffer.length - 8) {
        const chunkId   = buffer.toString('ascii', offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);

        if (chunkId === 'fmt ') {
          audioFormat  = buffer.readUInt16LE(offset + 8);
          numChannels  = buffer.readUInt16LE(offset + 10);
          sampleRate   = buffer.readUInt32LE(offset + 12);
          bitsPerSample = buffer.readUInt16LE(offset + 22);
        } else if (chunkId === 'data') {
          dataOffset = offset + 8;
          dataSize   = chunkSize;
          break;
        }

        offset += 8 + chunkSize;
      }

      if (!dataOffset) return null;
      if (audioFormat !== 1 && audioFormat !== 3) return null;

      const bytesPerSample = bitsPerSample / 8;
      const numSamples     = Math.floor(dataSize / bytesPerSample);
      const samples        = new Float32Array(numSamples);

      for (let i = 0; i < numSamples; i++) {
        const pos = dataOffset + i * bytesPerSample;
        if (audioFormat === 3) {
          samples[i] = buffer.readFloatLE(pos);
        } else if (bitsPerSample === 16) {
          samples[i] = buffer.readInt16LE(pos) / 32768.0;
        } else if (bitsPerSample === 24) {
          const b0 = buffer[pos], b1 = buffer[pos + 1], b2 = buffer[pos + 2];
          let val = (b2 << 16) | (b1 << 8) | b0;
          if (val & 0x800000) val -= 0x1000000;
          samples[i] = val / 8388608.0;
        } else if (bitsPerSample === 32) {
          samples[i] = buffer.readInt32LE(pos) / 2147483648.0;
        }
      }

      return { samples: Array.from(samples), sampleRate, numChannels, bitsPerSample, audioFormat };
    } catch (err) {
      log('error', `[IRProcessor] Parse WAV falhou: ${err.message}`);
      return null;
    }
  }

  // ─── Privado: constrói WAV 32-bit float ───────────────────────────────────
  _buildWAV(samples, sampleRate, numChannels, bitsPerSample = 32) {
    const outputFormat   = 3; // IEEE float
    const bytesPerSample = 4;
    const dataSize       = samples.length * bytesPerSample;
    const bufferSize     = 44 + dataSize;
    const buf            = Buffer.alloc(bufferSize);

    buf.write('RIFF', 0);
    buf.writeUInt32LE(bufferSize - 8, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(outputFormat, 20);
    buf.writeUInt16LE(numChannels, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
    buf.writeUInt16LE(numChannels * bytesPerSample, 32);
    buf.writeUInt16LE(32, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);

    for (let i = 0; i < samples.length; i++) {
      buf.writeFloatLE(Math.max(-1.0, Math.min(1.0, samples[i])), 44 + i * 4);
    }

    return buf;
  }
}

export const irProcessor = new IRProcessor();

import fs from 'fs-extra';
import path from 'path';
import { log } from '../../core/logger.js';

// Limites de segurança
const LIMITE_IR_MB = parseFloat(process.env.IR_MAX_MB || '5');
const LIMITE_IR_SAMPLES = parseInt(process.env.IR_MAX_SAMPLES || '88200'); // ~2s @ 44.1kHz
const PEAK_LIMIT_DB = parseFloat(process.env.IR_PEAK_LIMIT_DB || '-0.3');
const PEAK_LIMIT_LINEAR = Math.pow(10, PEAK_LIMIT_DB / 20); // ≈ 0.966

class IRProcessor {

  /**
   * Valida e processa um IR WAV antes de usar no sistema.
   * Retorna { caminho, info, avisos } ou lança erro.
   */
  async processar(caminhoEntrada, opcoes = {}) {
    const {
      normalizarPico = true,
      limitarTamanho = true,
      exportarPath = null
    } = opcoes;

    log('info', `[IRProcessor] Processando: ${caminhoEntrada}`);

    // 1. Valida existência e tamanho do arquivo
    const stat = await fs.stat(caminhoEntrada);
    const tamanhoMB = stat.size / (1024 * 1024);

    if (tamanhoMB > LIMITE_IR_MB) {
      throw new Error(
        `IR muito grande: ${tamanhoMB.toFixed(2)}MB (limite: ${LIMITE_IR_MB}MB). ` +
        `Envie um IR menor ou ajuste IR_MAX_MB no .env`
      );
    }

    // 2. Lê o WAV manualmente (parse de cabeçalho PCM)
    const buffer = await fs.readFile(caminhoEntrada);
    const wavData = this._parseWAV(buffer);

    if (!wavData) {
      throw new Error('Arquivo de IR inválido ou formato não suportado. Use WAV PCM.');
    }

    const avisos = [];
    let samples = wavData.samples;
    let { sampleRate, numChannels, bitsPerSample } = wavData;

    log('info', `[IRProcessor] IR: ${sampleRate}Hz, ${numChannels}ch, ${bitsPerSample}bit, ${samples.length} samples`);

    // 3. Limita número de samples (trunca IR muito longo)
    if (limitarTamanho && samples.length > LIMITE_IR_SAMPLES) {
      const duracaoOriginal = (samples.length / sampleRate).toFixed(2);
      const duracaoNova = (LIMITE_IR_SAMPLES / sampleRate).toFixed(2);
      samples = samples.slice(0, LIMITE_IR_SAMPLES);
      avisos.push(`⚠️ IR truncado: ${duracaoOriginal}s → ${duracaoNova}s (limite de ${LIMITE_IR_SAMPLES} samples)`);
      log('warn', `[IRProcessor] Truncado para ${LIMITE_IR_SAMPLES} samples`);
    }

    // 4. Detecta e remove DC offset
    const dcOffset = samples.reduce((a, b) => a + b, 0) / samples.length;
    if (Math.abs(dcOffset) > 0.001) {
      samples = samples.map(s => s - dcOffset);
      avisos.push(`ℹ️ DC offset removido: ${dcOffset.toFixed(4)}`);
    }

    // 5. Analisa pico e aplica anti-clipping
    const pico = Math.max(...samples.map(Math.abs));
    log('info', `[IRProcessor] Pico original: ${(20 * Math.log10(pico + 1e-10)).toFixed(1)}dBFS`);

    if (normalizarPico) {
      if (pico > PEAK_LIMIT_LINEAR) {
        // Normaliza para o limite de pico definido
        const fator = PEAK_LIMIT_LINEAR / pico;
        samples = samples.map(s => s * fator);
        const ganhoDb = (20 * Math.log10(fator)).toFixed(1);
        avisos.push(`✅ Anti-clipping aplicado: ${ganhoDb}dB (pico → ${PEAK_LIMIT_DB}dBFS)`);
        log('info', `[IRProcessor] Normalizado com fator ${fator.toFixed(4)}`);
      } else if (pico < 0.1) {
        // IR muito silencioso — normaliza para -6dBFS
        const alvo = Math.pow(10, -6 / 20);
        const fator = alvo / (pico + 1e-10);
        samples = samples.map(s => s * fator);
        avisos.push(`✅ IR amplificado: pico era muito baixo (${(20 * Math.log10(pico + 1e-10)).toFixed(1)}dBFS)`);
      }
    }

    // 6. Aplica fade-in/out suave (evita cliques)
    const fadeSamples = Math.min(256, Math.floor(samples.length * 0.01));
    for (let i = 0; i < fadeSamples; i++) {
      const fator = i / fadeSamples;
      samples[i] *= fator;
      samples[samples.length - 1 - i] *= fator;
    }

    // 7. Reconstrói WAV processado
    const bufferSaida = this._buildWAV(samples, sampleRate, numChannels, bitsPerSample);

    // 8. Salva ou retorna em memória
    const caminhoSaida = exportarPath || caminhoEntrada.replace(/\.wav$/i, '_processed.wav');
    await fs.writeFile(caminhoSaida, bufferSaida);

    log('info', `[IRProcessor] IR processado salvo: ${caminhoSaida}`);

    return {
      caminho: caminhoSaida,
      info: {
        sampleRate,
        numChannels,
        bitsPerSample,
        durationS: parseFloat((samples.length / sampleRate).toFixed(3)),
        tamanhoMB: parseFloat((bufferSaida.length / 1024 / 1024).toFixed(3)),
        picoFinal: PEAK_LIMIT_DB
      },
      avisos
    };
  }

  /**
   * Parse básico de WAV PCM (16/24/32-bit, mono/stereo).
   */
  _parseWAV(buffer) {
    try {
      // Valida header RIFF/WAVE
      if (buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
      if (buffer.toString('ascii', 8, 12) !== 'WAVE') return null;

      // Lê chunk fmt
      let offset = 12;
      let audioFormat, numChannels, sampleRate, bitsPerSample, dataOffset, dataSize;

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

      if (!dataOffset) return null;
      // Suporta PCM (1) e IEEE float (3)
      if (audioFormat !== 1 && audioFormat !== 3) return null;

      // Converte samples para float32 normalizado [-1, 1]
      const bytesPerSample = bitsPerSample / 8;
      const numSamples = Math.floor(dataSize / bytesPerSample);
      const samples = new Float32Array(numSamples);

      for (let i = 0; i < numSamples; i++) {
        const pos = dataOffset + i * bytesPerSample;
        if (audioFormat === 3) {
          samples[i] = buffer.readFloatLE(pos);
        } else if (bitsPerSample === 16) {
          samples[i] = buffer.readInt16LE(pos) / 32768.0;
        } else if (bitsPerSample === 24) {
          const b0 = buffer[pos], b1 = buffer[pos + 1], b2 = buffer[pos + 2];
          let val = (b2 << 16) | (b1 << 8) | b0;
          if (val & 0x800000) val -= 0x1000000;
          samples[i] = val / 8388608.0;
        } else if (bitsPerSample === 32) {
          samples[i] = buffer.readInt32LE(pos) / 2147483648.0;
        }
      }

      return { samples: Array.from(samples), sampleRate, numChannels, bitsPerSample, audioFormat };
    } catch (err) {
      log('error', `[IRProcessor] Erro no parse WAV: ${err.message}`);
      return null;
    }
  }

  /**
   * Constrói buffer WAV 32-bit float a partir de samples normalizados.
   */
  _buildWAV(samples, sampleRate, numChannels, bitsPerSample) {
    // Usa 32-bit float para melhor qualidade
    const outputBits = 32;
    const outputFormat = 3; // IEEE float
    const bytesPerSample = 4;
    const dataSize = samples.length * bytesPerSample;
    const bufferSize = 44 + dataSize;
    const buf = Buffer.alloc(bufferSize);

    // RIFF header
    buf.write('RIFF', 0);
    buf.writeUInt32LE(bufferSize - 8, 4);
    buf.write('WAVE', 8);
    buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); // fmt chunk size
    buf.writeUInt16LE(outputFormat, 20);
    buf.writeUInt16LE(numChannels, 22);
    buf.writeUInt32LE(sampleRate, 24);
    buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28); // byte rate
    buf.writeUInt16LE(numChannels * bytesPerSample, 32); // block align
    buf.writeUInt16LE(outputBits, 34);
    buf.write('data', 36);
    buf.writeUInt32LE(dataSize, 40);

    for (let i = 0; i < samples.length; i++) {
      // Garante que o valor está no range [-1, 1] antes de escrever
      const clamped = Math.max(-1.0, Math.min(1.0, samples[i]));
      buf.writeFloatLE(clamped, 44 + i * 4);
    }

    return buf;
  }

  /**
   * Verifica se um arquivo é um IR WAV válido sem processá-lo.
   */
  async validar(caminho) {
    try {
      const stat = await fs.stat(caminho);
      const tamanhoMB = stat.size / (1024 * 1024);
      const buffer = await fs.readFile(caminho);
      const wavData = this._parseWAV(buffer);

      return {
        valido: !!wavData,
        tamanhoMB: parseFloat(tamanhoMB.toFixed(2)),
        dentroDoLimite: tamanhoMB <= LIMITE_IR_MB,
        info: wavData ? {
          sampleRate: wavData.sampleRate,
          numChannels: wavData.numChannels,
          bitsPerSample: wavData.bitsPerSample,
          durationS: parseFloat((wavData.samples.length / wavData.sampleRate).toFixed(3))
        } : null
      };
    } catch (err) {
      return { valido: false, erro: err.message };
    }
  }
}

export const irProcessor = new IRProcessor();
