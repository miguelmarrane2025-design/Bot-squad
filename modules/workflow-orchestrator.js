import { skillManager } from '../skills/skill-manager.js';
import { contextManager } from './context-manager.js';
import { stateManager } from './state-manager.js';
import { log } from '../core/logger.js';

class WorkflowOrchestrator {
  async executarWorkflow(workflowId, ctx = {}, opcoes = {}) {
    const ctxEnriquecido = await contextManager.enriquecer(ctx.userId || 'global', ctx.sessao || {});
    stateManager.definir(ctx.userId || 'global', 'workflow_ativo', workflowId);

    log('info', `[WorkflowOrchestrator] Stub executando workflow ${workflowId}`);

    const resultadoSkill = await skillManager.executar(`${workflowId}_stub`, ctxEnriquecido, opcoes.params || {});

    stateManager.remover(ctx.userId || 'global', 'workflow_ativo');

    return {
      workflowId,
      descricao: 'Workflow stub',
      ctx: contextManager.mesclar(ctxEnriquecido, resultadoSkill),
      resultados: [{ skill: `${workflowId}_stub`, sucesso: true }],
      sucesso: true
    };
  }

  async executarParalelo(skillIds = [], ctx = {}, params = {}) {
    return skillManager.executarParalelo(skillIds, ctx, params);
  }

  async detectarWorkflowIdeal(ctx = {}) {
    return null;
  }

  listarWorkflows() {
    return [];
  }
}

export const workflowOrchestrator = new WorkflowOrchestrator();
