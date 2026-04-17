import { log } from '../core/logger.js';
import { expertRouter } from '../modules/expert-router.js';

function pickTemplate(templates = [], fallback) {
  return templates[0] || fallback;
}

function fillTemplate(template, tema) {
  return String(template || '').replaceAll('{tema}', tema);
}

export default async function expertCopySkill(ctx = {}, params = {}, tools = {}) {
  const domain = params.domain || ctx.intencao?.domain || 'content';
  const objetivo = params.objetivo || ctx.intencao?.task || 'copy';
  const tema = params.tema || ctx.sessao?.nicho || ctx.sessao?.ultimoTexto || 'oferta';

  const expert = await expertRouter.chooseExpert({
    domain,
    objetivo,
    expertId: params.expertId
  });

  if (!expert) {
    return {
      outputs: [{ tipo: 'texto', conteudo: '❌ Nenhum expert compatível encontrado.' }]
    };
  }

  const hook = fillTemplate(
    pickTemplate(expert.hookTemplates, 'Como melhorar {tema} com mais clareza.'),
    tema
  );

  const corpo = [
    `Expert ${expert.name}: ${expert.principles[0]}.`,
    `Aplicacao em ${tema}: ${expert.principles[1]}.`,
    `Direcao final: ${expert.principles[2]}.`
  ];

  const cta = fillTemplate(
    pickTemplate(expert.ctaTemplates, 'Entre agora para aplicar isso.'),
    tema
  );

  const result = {
    hook,
    corpo,
    cta,
    copy: {
      headline: hook,
      subheadline: `${expert.name} · ${expert.style}`,
      lead: corpo[0],
      corpo,
      cta,
      expert: {
        id: expert.id,
        name: expert.name,
        domain: expert.domain,
        objectives: expert.objectives,
        tone: expert.tone,
        style: expert.style
      }
    },
    expert: {
      id: expert.id,
      name: expert.name,
      domain: expert.domain,
      objectives: expert.objectives,
      tone: expert.tone,
      style: expert.style
    }
  };

  log('info', `[ExpertCopySkill] Copy gerada com expert ${expert.id}.`);

  return {
    ...result,
    outputs: [
      {
        tipo: 'texto',
        conteudo: `🧠 Expert: ${expert.name}\n\nHook: ${hook}\n\nCTA: ${cta}`
      }
    ]
  };
}
