import { log } from '../core/logger.js';
import { expertMemoryMCP } from '../mcps/expert-memory-mcp.js';

function normalizeObjective(objetivo) {
  if (!objetivo) return [];
  if (Array.isArray(objetivo)) return objetivo.map(item => String(item).toLowerCase());
  return [String(objetivo).toLowerCase()];
}

class ExpertRouter {
  async chooseExpert({ domain, objetivo, expertId } = {}) {
    if (expertId) {
      const direct = await expertMemoryMCP.getExpertById(expertId);
      if (direct) {
        return direct;
      }
    }

    const allExperts = await expertMemoryMCP.listExperts();
    const normalizedObjectives = normalizeObjective(objetivo);

    const scored = allExperts.map(expert => {
      let score = 0;

      if (domain && expert.domain === domain) {
        score += 3;
      }

      for (const objective of normalizedObjectives) {
        if ((expert.objectives || []).includes(objective)) {
          score += 2;
        }
      }

      return { expert, score };
    });

    scored.sort((a, b) => b.score - a.score || a.expert.id.localeCompare(b.expert.id));

    const winner = scored[0]?.expert || null;
    if (winner) {
      log('info', `[ExpertRouter] Expert selecionado: ${winner.id}`);
    }
    return winner;
  }
}

export const expertRouter = new ExpertRouter();
