import { log } from '../core/logger.js';
import { memoryMCP } from '../mcps/memory-mcp.js';

class ContextManager {
  constructor() {
    this._cache = new Map();
  }

  async enriquecer(userId, sessao = {}) {
    const ctx = {
      userId,
      sessao,
      perfil: await memoryMCP.recuperar('user_profiles', `profile_${userId}`, userId) || {},
      historico: [],
      outputs: []
    };
    this._cache.set(userId, ctx);
    log('info', `[ContextManager] Stub enriqueceu contexto para ${userId}`);
    return ctx;
  }

  async resolverAmbiguidade(ctx, campo, opcoes = []) {
    return opcoes[0] ?? null;
  }

  async persistir(userId, dados = {}) {
    await memoryMCP.salvar('session_history', `sess_${Date.now()}`, dados, userId);
    return true;
  }

  async extrairPreferencias(userId) {
    return { total_interacoes: 0, userId };
  }

  mesclar(ctxBase = {}, resultadoSkill = {}) {
    return {
      ...ctxBase,
      ...resultadoSkill,
      outputs: [...(ctxBase.outputs || []), ...(resultadoSkill.outputs || [])]
    };
  }

  validar(ctx = {}, camposObrigatorios = []) {
    const faltando = camposObrigatorios.filter(campo => !ctx?.[campo]);
    return { valido: faltando.length === 0, faltando };
  }

  limparCache(userId) {
    this._cache.delete(userId);
  }
}

export const contextManager = new ContextManager();
