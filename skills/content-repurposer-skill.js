import { log } from '../core/logger.js';
import { expertMemoryMCP } from '../mcps/expert-memory-mcp.js';
import { videoLearningMCP } from '../mcps/video-learning-mcp.js';
import performanceScorerSkill from './performance-scorer-skill.js';

function fillTemplate(template, tema) {
  return String(template || '').replaceAll('{tema}', tema);
}

function buildShortScript(expert, tema, hook) {
  return [
    `Abertura: ${hook}`,
    `Ponto 1: ${expert.principles[0]} aplicado a ${tema}.`,
    `Ponto 2: ${expert.principles[1]}.`,
    `Fechamento: ${expert.ctaTemplates[0] || 'Entre agora e aplique.'}`
  ];
}

function buildCarousel(expert, tema, hook) {
  return [
    `Slide 1: ${hook}`,
    `Slide 2: ${expert.principles[0]}`,
    `Slide 3: ${expert.principles[1]}`,
    `Slide 4: ${expert.principles[2]}`,
    `Slide 5: ${expert.ctaTemplates[0] || `Aplique isso em ${tema}`}`
  ];
}

export default async function contentRepurposerSkill(ctx = {}, params = {}) {
  const conteudo = params.conteudo || ctx.sessao?.ultimoTexto || '';
  const tema = params.tema || ctx.sessao?.nicho || conteudo || 'conteudo';
  const domain = params.domain || ctx.intencao?.domain || 'content';

  if (!conteudo) {
    return {
      outputs: [{ tipo: 'texto', conteudo: '❌ Conteudo ausente para repurpose.' }]
    };
  }

  const experts = (await expertMemoryMCP.getExpertsByDomain(domain)).slice(0, 3);
  const posts = [];

  for (const expert of experts) {
    const hook = fillTemplate(expert.hookTemplates[0], tema);
    const cta = fillTemplate(expert.ctaTemplates[0], tema);
    const corpo = [
      `${expert.principles[0]}.`,
      `${expert.principles[1]}.`,
      `${expert.principles[2]}.`
    ];

    const score = await performanceScorerSkill({ hook, corpo, cta });

    const variation = {
      expert: {
        id: expert.id,
        name: expert.name,
        style: expert.style,
        tone: expert.tone
      },
      hook,
      shorts: buildShortScript(expert, tema, hook),
      carrossel: buildCarousel(expert, tema, hook),
      corpo,
      cta,
      score
    };

    posts.push(variation);

    await videoLearningMCP.saveContentMetric({
      contentType: 'repurpose',
      expertId: expert.id,
      hookType: score.hookType,
      visualStyle: expert.style,
      score: score.score,
      payload: {
        tema,
        hook,
        cta
      }
    });
  }

  log('info', `[ContentRepurposerLayer] ${posts.length} variacoes geradas.`);

  return {
    tema,
    conteudo,
    posts,
    outputs: [
      {
        tipo: 'texto',
        conteudo: `♻️ ${posts.length} variacoes geradas para ${tema}.`
      }
    ]
  };
}
