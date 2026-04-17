import path from 'node:path';
import { log } from './logger.js';

function detectDevice(text = '') {
  const normalized = text.toLowerCase();
  if (normalized.includes('g1four') || normalized.includes('zoom')) return 'zoom_g1four';
  if (normalized.includes('hx') || normalized.includes('stomp')) return 'hx_stomp';
  if (normalized.includes('blackbox')) return 'mvave_blackbox';
  if (normalized.includes('tank')) return 'mvave_tank_g';
  return 'unknown';
}

function parseVisibleParameters(text = '') {
  const normalized = text.toLowerCase();
  return {
    amp: normalized.includes('deluxe') ? 'deluxe' : normalized.includes('ac30') ? 'ac30' : null,
    cab: normalized.includes('2x12') ? '2x12' : normalized.includes('4x12') ? '4x12' : null,
    eq: {
      bass: normalized.match(/bass[:= ]+(\d+)/)?.[1] || null,
      mid: normalized.match(/mid[:= ]+(\d+)/)?.[1] || null,
      treble: normalized.match(/treble[:= ]+(\d+)/)?.[1] || null
    }
  };
}

export default async function audioPanelAnalyzerSkill(ctx = {}, params = {}) {
  const imagePath = params.imagePath || ctx.imagePath || '';
  const visibleText = params.visibleText || ctx.visibleText || '';
  const sourceText = `${path.basename(imagePath)} ${visibleText}`.trim();
  const device = detectDevice(sourceText);
  const visibleParameters = parseVisibleParameters(sourceText);

  const suggestions = device === 'zoom_g1four'
    ? [
        'manter cadeia simples: comp -> amp -> cab -> eq -> delay -> reverb',
        'reduzir treble e presence antes de abrir delay',
        'usar low cut no eq final e evitar IR neste device'
      ]
    : [
        'priorizar high cut entre 7kHz e 8kHz',
        'reduzir harsh em 3.2kHz a 3.8kHz se a foto indicar ponte ou brilho alto',
        'usar blend de IR com corpo dominante para igreja'
      ];

  log('info', `[AudioPanelAnalyzer] Dispositivo detectado: ${device}`);

  return {
    device,
    visibleParameters,
    suggestions,
    outputs: [
      {
        tipo: 'texto',
        conteudo: `Dispositivo detectado: ${device}\nSugestoes: ${suggestions.join(' | ')}`
      }
    ]
  };
}
