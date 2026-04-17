import { openaiStrong } from '../integrations/openai.js';
import { log } from './logger.js';

class IntentEngine {
  async analisar(sessao = {}) {
    const texto = sessao.ultimoTexto || '';

    if (!texto.trim()) {
      return null;
    }

    await openaiStrong([{ role: 'user', content: texto }], { maxTokens: 32 });

    const intencao = {
      domain: null,
      task: null,
      confianca: 0,
      resumo: 'Stub de intent engine'
    };

    log('info', '[IntentEngine] Stub executado.');
    return intencao;
  }
}

export const intentEngine = new IntentEngine();
