import { log } from '../core/logger.js';

class MemoryMCP {
  constructor() {
    this._store = new Map();
  }

  _namespace(namespace, userId = 'global') {
    return `${userId}:${namespace}`;
  }

  async salvar(namespace, chave, valor, userId = 'global') {
    const ns = this._namespace(namespace, userId);
    const dados = this._store.get(ns) || {};
    dados[chave] = {
      valor,
      timestamp: Date.now(),
      userId
    };
    this._store.set(ns, dados);
    log('info', `[MemoryMCP] Stub salvou ${ns}/${chave}`);
    return true;
  }

  async recuperar(namespace, chave, userId = 'global') {
    const ns = this._namespace(namespace, userId);
    return this._store.get(ns)?.[chave]?.valor ?? null;
  }

  async recuperarCategoria(namespace, userId = 'global', limite = 10) {
    const ns = this._namespace(namespace, userId);
    const dados = this._store.get(ns) || {};
    return Object.fromEntries(
      Object.entries(dados)
        .sort(([, a], [, b]) => (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, limite)
        .map(([chave, registro]) => [chave, registro.valor])
    );
  }

  async remover(namespace, chave, userId = 'global') {
    const ns = this._namespace(namespace, userId);
    const dados = this._store.get(ns) || {};
    delete dados[chave];
    this._store.set(ns, dados);
    return true;
  }

  async listar(namespace, userId = 'global') {
    const ns = this._namespace(namespace, userId);
    return Object.keys(this._store.get(ns) || {});
  }

  async limpar(namespace, userId = 'global') {
    this._store.delete(this._namespace(namespace, userId));
    return true;
  }
}

export const memoryMCP = new MemoryMCP();
