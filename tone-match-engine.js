import { log } from './core/logger.js';

const SUPPORTED_DEVICES = ['mvave_tank_g', 'mvave_blackbox', 'zoom_g1four', 'hx_stomp'];

class ToneMatchEngine {
  generateDeviceSuggestions(referenceAnalysis, options = {}) {
    if (!referenceAnalysis?.perceptual) {
      throw new Error('Análise de referência inválida para tone match.');
    }

    const devices = (options.devices?.length ? options.devices : SUPPORTED_DEVICES)
      .filter((device) => SUPPORTED_DEVICES.includes(device));

    const familyId = referenceAnalysis.tonalFamily?.primary?.id || 'fender_like';
    const familyConfidence = referenceAnalysis.tonalFamily?.primary?.confidence || 0;
    const p = referenceAnalysis.perceptual;

    const suggestions = Object.fromEntries(
      devices.map((device) => [device, this._buildSuggestion(device, familyId, familyConfidence, p)])
    );

    return {
      source: {
        tonalFamily: familyId,
        confidence: familyConfidence
      },
      honestyNote: 'Sugestões aproximam a família tonal percebida. Não representam chute de amp exato.',
      suggestions
    };
  }

  _buildSuggestion(device, familyId, familyConfidence, perceptual) {
    const base = this._buildNormalizedBase(familyId, perceptual);

    switch (device) {
      case 'mvave_tank_g':
        return {
          paramScale: '0-100',
          ampFamilyHint: this._deviceAmpHint(device, familyId),
          drive: this._toPercent(base.drive, 0, 10),
          eq: {
            bass: this._toPercent(base.bass, 0, 10),
            mid: this._toPercent(base.mid, 0, 10),
            treble: this._toPercent(base.treble, 0, 10),
            presence: this._toPercent(base.presence, 0, 10)
          },
          comp: {
            sustain: this._toPercent(base.compression, 0, 10),
            mix: this._toPercent(base.compression * 0.7, 0, 10)
          },
          ambience: {
            delayMix: this._toPercent(base.delayMix, 0, 10),
            feedback: this._toPercent(base.delayFeedback, 0, 10),
            reverbMix: this._toPercent(base.reverbMix, 0, 10)
          },
          cabHint: this._cabHint(familyId),
          notes: this._buildNotes(device, familyId, familyConfidence, perceptual)
        };
      case 'mvave_blackbox':
        return {
          paramScale: '0-100',
          preampFamilyHint: this._deviceAmpHint(device, familyId),
          gain: this._toPercent(base.drive, 0, 10),
          tone: {
            low: this._toPercent(base.bass, 0, 10),
            mid: this._toPercent(base.mid, 0, 10),
            high: this._toPercent(base.treble, 0, 10)
          },
          dynamics: {
            compression: this._toPercent(base.compression, 0, 10),
            gate: this._toPercent(Math.max(0, base.drive - 2), 0, 10)
          },
          space: {
            delay: this._toPercent(base.delayMix, 0, 10),
            reverb: this._toPercent(base.reverbMix, 0, 10)
          },
          cabHint: this._cabHint(familyId),
          notes: this._buildNotes(device, familyId, familyConfidence, perceptual)
        };
      case 'zoom_g1four':
        return {
          paramScale: '0-100',
          ampSlotHint: this._deviceAmpHint(device, familyId),
          amp: {
            gain: this._toPercent(base.drive, 0, 10),
            bass: this._toPercent(base.bass, 0, 10),
            mid: this._toPercent(base.mid, 0, 10),
            treble: this._toPercent(base.treble, 0, 10),
            level: 80
          },
          fx: {
            comp: this._toPercent(base.compression, 0, 10),
            delayMix: this._toPercent(base.delayMix, 0, 10),
            reverbMix: this._toPercent(base.reverbMix, 0, 10)
          },
          eq: {
            lowCutHz: base.lowCutHz,
            highCutHz: base.highCutHz
          },
          notes: this._buildNotes(device, familyId, familyConfidence, perceptual)
        };
      case 'hx_stomp':
      default:
        return {
          paramScale: '0-10',
          ampFamilyHint: this._deviceAmpHint(device, familyId),
          amp: {
            drive: Number(base.drive.toFixed(1)),
            bass: Number(base.bass.toFixed(1)),
            mid: Number(base.mid.toFixed(1)),
            treble: Number(base.treble.toFixed(1)),
            presence: Number(base.presence.toFixed(1)),
            channelVolume: 7.0
          },
          compressor: {
            amount: Number(base.compression.toFixed(1)),
            mix: Number((Math.min(base.compression + 1.5, 10)).toFixed(1))
          },
          ambience: {
            delayMix: Number(base.delayMix.toFixed(1)),
            feedback: Number(base.delayFeedback.toFixed(1)),
            reverbMix: Number(base.reverbMix.toFixed(1)),
            decaySeconds: Number(base.reverbDecayS.toFixed(1))
          },
          eq: {
            lowCutHz: base.lowCutHz,
            highCutHz: base.highCutHz
          },
          cabHint: this._cabHint(familyId),
          notes: this._buildNotes(device, familyId, familyConfidence, perceptual)
        };
    }
  }

  _buildNormalizedBase(familyId, perceptual) {
    const drive = this._clamp(perceptual.ganho, 1, 8.5);
    const bass = this._clamp(perceptual.graves, 2, 8.5);
    const mid = this._clamp(perceptual.medios + (familyId === 'dumble_like' ? 0.6 : 0), 2, 8.8);
    const treble = this._clamp(perceptual.brilho - perceptual.harsh * 0.15, 2, 9);
    const presence = this._clamp(perceptual.brilho - perceptual.harsh * 0.25 + 1, 1.5, 8.5);
    const compression = this._clamp(perceptual.compressaoPercebida, 1, 8.5);
    const delayMix = this._clamp(perceptual.delayReverb * 0.8, 0, 8.5);
    const delayFeedback = this._clamp(perceptual.delayReverb * 0.7, 0, 7.5);
    const reverbMix = this._clamp((perceptual.ambiencia + perceptual.delayReverb) / 2, 0, 9);
    const reverbDecayS = this._clamp(0.9 + perceptual.ambiencia * 0.6, 0.8, 7.0);
    const lowCutHz = Math.round(65 + (10 - perceptual.graves) * 8);
    const highCutHz = Math.round(10500 - perceptual.harsh * 450);

    return {
      drive,
      bass,
      mid,
      treble,
      presence,
      compression,
      delayMix,
      delayFeedback,
      reverbMix,
      reverbDecayS,
      lowCutHz,
      highCutHz
    };
  }

  _deviceAmpHint(device, familyId) {
    const hints = {
      ac30_like: 'british_chime_family',
      benson_like: 'boutique_clean_family',
      dumble_like: 'boutique_mid_forward_family',
      fender_like: 'american_clean_family',
      matchless_like: 'articulate_british_family',
      badcat_like: 'hot_british_boutique_family'
    };

    return `${device}:${hints[familyId] || 'generic_clean_family'}`;
  }

  _cabHint(familyId) {
    const cabs = {
      ac30_like: '2x12_alnico_style',
      benson_like: '1x12_or_2x12_open_back_style',
      dumble_like: '1x12_evm_or_open_back_style',
      fender_like: '1x12_or_2x12_american_open_back_style',
      matchless_like: '2x12_chime_open_back_style',
      badcat_like: '2x12_british_style'
    };

    return cabs[familyId] || '2x12_generic_style';
  }

  _buildNotes(device, familyId, confidence, perceptual) {
    const notes = [
      `Baseado em ${familyId} com confiança ${Math.round(confidence * 100)}%.`,
      'Trabalhe por aproximação da família tonal, não por nome de amp específico.'
    ];

    if (perceptual.harsh >= 6) {
      notes.push('Reduza high cut ou presence se o ataque continuar áspero no device.');
    }

    if (perceptual.ambiencia >= 6 || perceptual.delayReverb >= 6) {
      notes.push(`No ${device}, priorize delay/reverb em paralelo se disponível para manter definição.`);
    }

    if (perceptual.ganho <= 3.5) {
      notes.push('Use headroom alto e deixe o drive mais para edge-of-breakup do que saturado.');
    }

    return notes;
  }

  _toPercent(value, min, max) {
    return Math.round(((value - min) / (max - min)) * 100);
  }

  _clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }
}

export const toneMatchEngine = new ToneMatchEngine();

export function convertReferenceToneToDevices(referenceAnalysis, options = {}) {
  const result = toneMatchEngine.generateDeviceSuggestions(referenceAnalysis, options);
  log('info', '[ToneMatchEngine] Sugestões por device geradas');
  return result;
}
