// skills/executors/audio-skill.js
// Skill: AudioSkill — Analisa IRs, presets e tom de guitarra com IA.
// Adapter que integra workers de áudio ao sistema de skills.

import { log } from './logger.js';
import { parseJsonSafe } from './json-validator.js';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { irProcessor } from './ir-processor.js';
import { audioEngine } from './audio-engine.js';
import { toneLibrary } from './modules/tone-library.js';
import { presetAutoGenerator } from './preset-auto-generator.js';
import audioPanelAnalyzerSkill from './audio-panel-analyzer-skill.js';

function slugify(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function mergeEq(...chains) {
  return chains.reduce((acc, chain) => ({ ...acc, ...(chain || {}) }), {});
}

function buildZoomPreset({ styleProfile, functionProfile, deviceProfile, guitarProfile, substyle }) {
  const eq = mergeEq(styleProfile.eq_sugerida, functionProfile.eq_base, deviceProfile.eq_base, guitarProfile.eq_adjustments);
  return {
    amp: substyle || (styleProfile.id.includes('gospel') ? 'US BLUES' : 'FD COMBO'),
    cab: styleProfile.id.includes('gospel') ? '2x12' : '1x12',
    chain: ['comp_light', 'amp', 'cab', 'eq', 'delay', 'reverb'],
    eq,
    notes: [
      'Zoom G1 Four sem IR neste fluxo.',
      ...deviceProfile.correcoes_tipicas,
      `Blend recomendado apenas como referência tonal: ${styleProfile.blends_recomendados?.[0] || '75/25'}`
    ]
  };
}

export default async function audioSkill(ctx, params, tools) {
  const { openaiStrong, memoryMCP } = tools;
  const userId = ctx.userId;
  const acao = params.acao || 'analisar'; // analisar | comparar | recomendar | blend
  const contexto = params.contexto || ctx.audioAnalisado || '';
  const perfil = ctx.sessao?.perfilGuitarra || params.perfil || {};

  log('info', `[AudioSkill] Ação: ${acao}`);

  const prompts = {
    analisar: `Você é um engenheiro de som especialista em processamento de guitarra e IRs (Impulse Responses).
Analise o seguinte contexto de áudio e forneça um diagnóstico técnico detalhado.

CONTEXTO: ${JSON.stringify(contexto).substring(0, 800)}
PERFIL DO GUITARRISTA: ${JSON.stringify(perfil).substring(0, 400)}

Retorne JSON:
{
  "diagnostico": "análise técnica do som/IR",
  "caracteristicas": ["característica 1", "característica 2", "característica 3"],
  "pontosFortres": ["ponto forte 1", "ponto forte 2"],
  "pontosAMelhorar": ["ponto fraco 1", "ponto fraco 2"],
  "eq": { "graves": "orientação", "medios": "orientação", "agudos": "orientação", "presenca": "orientação" },
  "compressao": "orientação de compressão",
  "recomendacoes": ["recomendação 1", "recomendação 2", "recomendação 3"],
  "estiloAdequado": ["estilo musical 1", "estilo musical 2"]
}`,

    recomendar: `Você é um especialista em IRs de guitarra.
Com base no perfil do guitarrista, recomende as melhores IRs e configurações.

PERFIL: ${JSON.stringify(perfil).substring(0, 600)}

Retorne JSON:
{
  "recomendacoes": [
    {
      "ir": "nome/tipo da IR",
      "motivo": "por que recomendo",
      "configuracoes": { "gain": "nível", "bass": "nível", "mid": "nível", "treble": "nível" },
      "estilo": "melhor estilo musical para essa IR"
    }
  ],
  "dicas": ["dica 1", "dica 2"],
  "aviso": "informação importante sobre IRs"
}`
  };

  try {
    if (acao === 'analisar_imagem') {
      return audioPanelAnalyzerSkill(ctx, params);
    }

    if (acao === 'process_ir') {
      const filePath = params.filePath || params.caminho || ctx.sessao?.ultimoIR;
      if (!filePath) {
        return {
          outputs: [{ tipo: 'texto', conteudo: '❌ Informe `filePath` de um arquivo .wav para processar o IR.' }]
        };
      }

      const resultado = await irProcessor.processUploadedIR(filePath, {
        blendWithPath: params.blendWithPath || null,
        blend: params.blend || '75/25',
        targetPeakDb: -6
      });

      const response = {
        wavPath: resultado.wavPath,
        eq: resultado.eq,
        classificacao: resultado.classification,
        sampleRate: resultado.analysis.sampleRate,
        picoDbfs: resultado.analysis.peakDbfs,
        espectro: resultado.analysis.spectrum,
        blend: resultado.blend,
        sugestoesDeUso: resultado.usageSuggestions,
        originalPath: resultado.originalPath
      };

      if (userId) {
        await memoryMCP.salvar('audio', `process_ir_${Date.now()}`, response, userId);
      }

      return response;
    }

    if (acao === 'ingest_ir_library') {
      const filePaths = params.filePaths || params.caminhos || [];
      if (!Array.isArray(filePaths) || filePaths.length === 0) {
        return {
          outputs: [{ tipo: 'texto', conteudo: '❌ Informe `filePaths` com uma lista de arquivos .wav para ingestão.' }]
        };
      }

      const resultado = await irProcessor.ingestLibrary(filePaths, {
        notes: params.notes || {}
      });

      const response = {
        libraryPath: resultado.libraryPath,
        rawDir: resultado.rawDir,
        processedDir: resultado.processedDir,
        items: resultado.items
      };

      if (userId) {
        await memoryMCP.salvar('audio', `ir_library_ingest_${Date.now()}`, response, userId);
      }

      return response;
    }

    if (acao === 'tone_pro') {
      const style = params.style || 'worship';
      const substyle = params.substyle || style;
      const funcao = params.function || params.funcao || 'clean';
      const device = params.device || ctx.sessao?.pedaleira || 'hx_stomp';
      const guitar = params.guitar || ctx.sessao?.guitarra || 'strat';
      const pickup = params.pickup || ctx.sessao?.captador || 'single_coil';
      const exportRates = params.exportRates || [44100, 48000, 96000];

      const { styleProfile, functionProfile, deviceProfile, guitarProfile } = await toneLibrary.resolveSetup({
        style,
        funcao,
        device,
        guitar,
        pickup
      });

      if (device === 'zoom_g1four') {
        await mkdir(path.join(process.cwd(), 'storage', 'audio'), { recursive: true });
        const preset = buildZoomPreset({ styleProfile, functionProfile, deviceProfile, guitarProfile, substyle });
        const outputName = `${Date.now()}_${slugify(style)}_${slugify(device)}`;
        const metadataPath = path.join(process.cwd(), 'storage', 'audio', `${outputName}.json`);
        await writeFile(metadataPath, JSON.stringify({
          generatedAt: new Date().toISOString(),
          device,
          style,
          substyle,
          function: funcao,
          guitar,
          pickup,
          preset
        }, null, 2), 'utf8');

        const response = {
          filePath: metadataPath,
          device,
          settings: preset,
          blend: styleProfile.blends_recomendados?.[0] || '75/25',
          notes: [
            ...deviceProfile.observacoes_de_uso,
            ...styleProfile.observacoes_de_mix
          ]
        };

        if (userId) {
          await memoryMCP.salvar('audio', 'ultimo_tone_pro', response, userId);
        }

        return response;
      }

      const blend = params.blend || styleProfile.blends_recomendados?.[0] || '75/25';
      const blendResult = await irProcessor.criarBlendSeguro({
        style,
        blend,
        guitarProfile,
        device
      });
      const outputName = `${Date.now()}_${slugify(style)}_${slugify(funcao)}_${slugify(device)}`;
      const renderResult = await audioEngine.renderTone({
        outputName,
        styleProfile,
        functionProfile,
        deviceProfile,
        guitarProfile,
        blendResult,
        exportRates
      });

      const response = {
        filePath: renderResult.filePath,
        device,
        settings: {
          style: styleProfile.nome,
          substyle,
          function: functionProfile.nome,
          guitar: guitarProfile.nome,
          pickup,
          eq: mergeEq(styleProfile.eq_sugerida, functionProfile.eq_base, deviceProfile.eq_base, guitarProfile.eq_adjustments),
          exports: renderResult.renderedFiles,
          gainStage: renderResult.settings.gainStage,
          camillaConfigPath: renderResult.settings.camillaConfigPath
        },
        blend: {
          ratio: blendResult.blend,
          irA: blendResult.params.irA,
          irB: blendResult.params.irB,
          filePath: blendResult.filePath
        },
        notes: [
          ...deviceProfile.observacoes_de_uso,
          ...styleProfile.observacoes_de_mix,
          ...blendResult.warnings
        ]
      };

      if (userId) {
        await memoryMCP.salvar('audio', 'ultimo_tone_pro', response, userId);
      }

      return response;
    }

    // ── Preset automático ────────────────────────────────────────────────
    if (acao === 'preset_auto') {
      const presetParams = {
        estilo:    params.estilo    || ctx.sessao?.estilo    || 'worship',
        guitarra:  params.guitarra  || ctx.sessao?.guitarra,
        captador:  params.captador  || ctx.sessao?.captador,
        pedaleira: params.pedaleira || ctx.sessao?.pedaleira,
        contexto:  params.contexto  || ctx.sessao?.contexto  || 'igreja',
        ajustes:   params.objetivo  || ctx.sessao?.ajustesTonais || []
      };
      const preset = await presetAutoGenerator.gerar(presetParams, openaiStrong);
      const texto  = presetAutoGenerator.formatarParaTelegram(preset);
      if (userId) await memoryMCP.salvar('audio', 'ultimo_preset', preset, userId);
      return { preset, outputs: [{ tipo: 'texto', conteudo: texto }] };
    }

    // ── Blend de múltiplos IRs ────────────────────────────────────────────
    if (acao === 'blend_ir') {
      const caminhos = params.caminhos || (ctx.sessao?.ultimoIR ? [ctx.sessao.ultimoIR] : []);
      const ratios   = params.ratios   || caminhos.map(() => 1 / caminhos.length);
      const pedaleira = params.pedaleira || ctx.sessao?.pedaleira || 'generic';
      const taxas    = params.taxasSaida || ['44k', '48k'];

      if (caminhos.length < 2) {
        return { outputs: [{ tipo: 'texto', conteudo: '❌ Blend requer pelo menos 2 IRs. Envie os arquivos primeiro.' }] };
      }

      const resultado = await irProcessor.blendIRs(caminhos, ratios, { taxasSaida: taxas, pedaleira });
      if (userId) await memoryMCP.salvar('audio', `blend_${Date.now()}`, resultado.info, userId);

      const texto = [
        `🎚️ *BLEND DE IRs CONCLUÍDO*\n`,
        `📦 IRs combinados:`,
        ...(resultado.blend || []).map(b => `• ${b.arquivo}: ${b.ratio}`),
        `\n✅ Arquivos exportados:`,
        ...(resultado.arquivos || []).map(a => `• ${a.taxa}Hz — ${a.tamanhoMB}MB`),
        resultado.metaCamillaDSP ? `\n🔧 CamillaDSP config: ${resultado.metaCamillaDSP}` : '',
        `\n📋 Avisos:`,
        ...(resultado.avisos || []).map(v => `• ${v}`)
      ].filter(Boolean).join('\n');

      return { blendResultado: resultado, outputs: [{ tipo: 'texto', conteudo: texto }] };
    }

    // ── Exportação multi-taxa ─────────────────────────────────────────────
    if (acao === 'exportar_multi') {
      const caminhoIR = params.caminho || ctx.sessao?.ultimoIR;
      if (!caminhoIR) {
        return { outputs: [{ tipo: 'texto', conteudo: '❌ Nenhum IR disponível para exportar.' }] };
      }

      const resultado = await irProcessor.processar(caminhoIR, {
        mic:        params.mic,
        pedaleira:  params.pedaleira || ctx.sessao?.pedaleira || 'generic',
        taxasSaida: params.taxasSaida || ['44k', '48k', '96k'],
        camillaDSP: params.camillaDSP || false
      });

      const texto = [
        `📤 *EXPORTAÇÃO MULTI-TAXA CONCLUÍDA*\n`,
        `✅ Arquivos gerados:`,
        ...(resultado.arquivos || []).map(a => `• ${a.taxa}Hz — ${a.caminho.split('/').pop()} (${a.tamanhoMB}MB)`),
        resultado.metaCamillaDSP ? `\n🔧 CamillaDSP: ${resultado.metaCamillaDSP}` : '',
        resultado.info?.mic !== 'nenhum' ? `\n🎤 Mic: ${resultado.info.mic}` : '',
        `\n📋 Processamento:`,
        ...(resultado.avisos || []).map(v => `• ${v}`)
      ].filter(Boolean).join('\n');

      return { exportacao: resultado, outputs: [{ tipo: 'texto', conteudo: texto }] };
    }

    const promptKey = prompts[acao] ? acao : 'analisar';
    const resposta = await openaiStrong([{ role: 'user', content: prompts[promptKey] }]);
    const resultado = parseJsonSafe(resposta);

    if (userId) {
      await memoryMCP.salvar('audio', `${acao}_resultado`, resultado, userId);
    }

    let texto = `🎸 *ANÁLISE DE ÁUDIO — ${acao.toUpperCase()}*\n\n`;

    if (resultado.diagnostico) {
      texto += `📋 *Diagnóstico:* ${resultado.diagnostico}\n\n`;
    }

    if (resultado.recomendacoes) {
      texto += `✅ *Recomendações:*\n`;
      const recs = Array.isArray(resultado.recomendacoes)
        ? resultado.recomendacoes
        : [];

      if (typeof recs[0] === 'string') {
        recs.forEach(r => { texto += `• ${r}\n`; });
      } else {
        recs.forEach((r, i) => {
          texto += `\n*${i + 1}. ${r.ir || r.nome || ''}*\n`;
          if (r.motivo) texto += `_${r.motivo}_\n`;
          if (r.estilo) texto += `🎵 Estilo: ${r.estilo}\n`;
        });
      }
    }

    if (resultado.dicas?.length) {
      texto += `\n💡 *Dicas:*\n`;
      resultado.dicas.forEach(d => { texto += `• ${d}\n`; });
    }

    return {
      audioAnalysis: resultado,
      outputs: [{ tipo: 'texto', conteudo: texto }]
    };

  } catch (err) {
    log('error', `[AudioSkill] Erro: ${err.message}`);
    return { outputs: [{ tipo: 'texto', conteudo: `❌ Erro na análise de áudio: ${err.message}` }] };
  }
}
