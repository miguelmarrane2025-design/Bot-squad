import { log } from '../core/logger.js';

function scoreLength(value = '', idealMin = 35, idealMax = 110) {
  const length = String(value).trim().length;
  if (length >= idealMin && length <= idealMax) return 10;
  if (length < idealMin) return Math.max(3, 10 - Math.ceil((idealMin - length) / 10));
  return Math.max(4, 10 - Math.ceil((length - idealMax) / 20));
}

function detectHookType(hook = '') {
  const text = String(hook).toLowerCase();
  if (text.includes('?')) return 'question';
  if (text.includes('erro') || text.includes('pare')) return 'provocation';
  if (text.includes('como')) return 'how-to';
  return 'statement';
}

export default async function performanceScorerSkill(input = {}) {
  const hook = input.hook || input.copy?.headline || '';
  const corpo = input.corpo || input.copy?.corpo || [];
  const cta = input.cta || input.copy?.cta || '';

  const hookScore = scoreLength(hook, 45, 120);
  const bodyScore = Array.isArray(corpo) ? Math.min(10, Math.max(4, corpo.length * 3)) : 4;
  const ctaScore = scoreLength(cta, 18, 70);
  const clarityScore = hook && cta ? 9 : 5;
  const finalScore = Number(((hookScore * 0.4) + (bodyScore * 0.2) + (ctaScore * 0.25) + (clarityScore * 0.15)).toFixed(2));

  const result = {
    score: finalScore,
    hookType: detectHookType(hook),
    breakdown: {
      hook: hookScore,
      body: bodyScore,
      cta: ctaScore,
      clarity: clarityScore
    }
  };

  log('info', `[PerformanceScorer] Score calculado: ${finalScore}`);
  return result;
}
