import { log } from './logger.js';

class Planner {
  async planejar(intencao = {}, sessao = {}) {
    log('info', '[Planner] Stub executado.');
    return {
      domain: intencao.domain || null,
      task: intencao.task || null,
      descricao: intencao.resumo || 'Plano mínimo de bootstrap',
      intencao,
      sessao,
      steps: []
    };
  }
}

export const planner = new Planner();
