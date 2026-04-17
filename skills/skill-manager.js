import { log } from '../core/logger.js';

class SkillManager {
  constructor() {
    this.skills = new Map();
  }

  getSkillsParaDominio(domain, task) {
    return [];
  }

  async executar(skillId, ctx, params = {}) {
    log('warn', `[SkillManager] Stub executou skill inexistente: ${skillId}`);
    return {
      skillId,
      ctx,
      params,
      outputs: [{ tipo: 'texto', conteudo: `Stub da skill "${skillId}" executado.` }]
    };
  }

  async selecionarMelhorSkill(domain, task, ctx) {
    return null;
  }

  async executarParalelo(skillIds = [], ctx, params = {}) {
    return Promise.all(skillIds.map(skillId => this.executar(skillId, ctx, params)));
  }

  listarSkills() {
    return [];
  }

  stats() {
    return { total: this.skills.size, por_dominio: {} };
  }
}

export const skillManager = new SkillManager();
