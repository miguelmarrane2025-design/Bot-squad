import { log } from '../core/logger.js';
import { expertMemoryMCP } from '../mcps/expert-memory-mcp.js';
import { videoLearningMCP } from '../mcps/video-learning-mcp.js';

function averageScore(summaryItem) {
  if (!summaryItem || !summaryItem.total) return 0;
  return summaryItem.scoreSum / summaryItem.total;
}

export default async function adaptiveStrategySkill(ctx = {}, params = {}) {
  const domain = params.domain || ctx.intencao?.domain || 'content';
  const experts = await expertMemoryMCP.getExpertsByDomain(domain);
  const summary = await videoLearningMCP.summarizePerformance();

  let bestExpert = experts[0] || null;
  let bestExpertScore = -1;

  for (const expert of experts) {
    const score = averageScore(summary.byExpert[expert.id]);
    if (score > bestExpertScore) {
      bestExpert = expert;
      bestExpertScore = score;
    }
  }

  const bestHookType = Object.entries(summary.byHookType)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || 'provocation';

  const bestVisualStyle = Object.entries(summary.byVisualStyle)
    .sort((a, b) => b[1] - a[1])[0]?.[0] || bestExpert?.style || 'clean editorial';

  const result = {
    bestExpert: bestExpert ? {
      id: bestExpert.id,
      name: bestExpert.name,
      style: bestExpert.style,
      tone: bestExpert.tone
    } : null,
    bestHookType,
    bestVisualStyle,
    source: {
      totalLearned: summary.total
    }
  };

  log('info', `[AdaptiveStrategy] Recomendacao pronta para ${domain}.`);

  return {
    ...result,
    outputs: [
      {
        tipo: 'texto',
        conteudo: `🧭 Melhor expert: ${result.bestExpert?.name || 'N/D'}\nMelhor hook: ${bestHookType}\nMelhor visual: ${bestVisualStyle}`
      }
    ]
  };
}
