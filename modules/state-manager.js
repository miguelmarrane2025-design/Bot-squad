class StateManager {
  constructor() {
    this._estado = new Map();
  }

  definir(userId, campo, valor) {
    const atual = this._estado.get(userId) || {};
    atual[campo] = valor;
    this._estado.set(userId, atual);
  }

  obter(userId, campo) {
    return this._estado.get(userId)?.[campo] ?? null;
  }

  remover(userId, campo) {
    const atual = this._estado.get(userId) || {};
    delete atual[campo];
    this._estado.set(userId, atual);
  }

  obterTudo(userId) {
    return { ...(this._estado.get(userId) || {}) };
  }

  limpar(userId) {
    this._estado.delete(userId);
  }

  async salvarPersistente(userId, namespace, chave, valor) {
    return { userId, namespace, chave, valor };
  }

  async obterPersistente(userId, namespace, chave) {
    return null;
  }

  async incrementarContador(userId, nome) {
    const atual = this.obter(userId, nome) || 0;
    const novo = atual + 1;
    this.definir(userId, nome, novo);
    return novo;
  }

  async adquirirLock(lockId) {
    return () => {};
  }

  async enfileirar(userId, fn) {
    return fn();
  }

  snapshot(userId) {
    return { efemero: this.obterTudo(userId), locks_ativos: [], tem_timer: false };
  }

  stats() {
    return { usuarios_ativos: this._estado.size, locks_ativos: 0, timers_ativos: 0 };
  }
}

export const stateManager = new StateManager();
