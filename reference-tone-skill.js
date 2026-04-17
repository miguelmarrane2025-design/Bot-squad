import path from 'path';
import { log } from './core/logger.js';
import { toneAnalyzer } from './tone-analyzer.js';

function formatAnalysisForText(analysis, savedPath) {
  const perceptual = analysis.perceptual;
  const family = analysis.tonalFamily?.primary;
  const probableUse = analysis.probableUse?.primary;

  return [
    '🎧 *ANÁLISE DE TIMBRE DE REFERÊNCIA*',
    '',
    `Arquivo: ${analysis.fileName}`,
    `Família tonal provável: ${family?.id || 'indefinida'} (${Math.round((family?.confidence || 0) * 100)}%)`,
    `Uso provável: ${probableUse?.id || 'indefinido'} (${Math.round((probableUse?.confidence || 0) * 100)}%)`,
    '',
    'Traços perceptíveis:',
    `• Ganho: ${perceptual.ganho}/10`,
    `• Brilho: ${perceptual.brilho}/10`,
    `• Graves: ${perceptual.graves}/10`,
    `• Médios: ${perceptual.medios}/10`,
    `• Harsh: ${perceptual.harsh}/10`,
    `• Compressão percebida: ${perceptual.compressaoPercebida}/10`,
    `• Ambiência: ${perceptual.ambiencia}/10`,
    `• Delay/Reverb: ${perceptual.delayReverb}/10`,
    '',
    `Nota: ${analysis.honestyNote}`,
    savedPath ? `JSON salvo em: ${savedPath}` : ''
  ].filter(Boolean).join('\n');
}

export default async function referenceToneSkill(ctx = {}, params = {}, tools = {}) {
  const filePath = params.filePath || ctx.sessao?.ultimoAudio || ctx.ultimoAudio;

  if (!filePath) {
    return {
      outputs: [{ tipo: 'texto', conteudo: '❌ Nenhum arquivo de áudio informado para análise de referência.' }]
    };
  }

  try {
    const analysis = await toneAnalyzer.analyzeFile(filePath, params);
    const savedPath = await toneAnalyzer.saveAnalysis(analysis, params);

    if (ctx.userId && tools.memoryMCP) {
      await tools.memoryMCP.salvar('audio', 'reference_tone_analysis', analysis, ctx.userId);
    }

    return {
      referenceToneAnalysis: analysis,
      savedAnalysisPath: savedPath,
      outputs: [{ tipo: 'texto', conteudo: formatAnalysisForText(analysis, savedPath) }]
    };
  } catch (err) {
    log('error', `[ReferenceToneSkill] Erro: ${err.message}`);
    return {
      outputs: [{ tipo: 'texto', conteudo: `❌ Erro ao analisar áudio de referência: ${err.message}` }],
      error: {
        message: err.message,
        filePath: path.resolve(filePath)
      }
    };
  }
}
