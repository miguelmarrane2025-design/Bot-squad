import { log } from '../core/logger.js';

class WebSearch {
  async buscar(query, opcoes = {}) {
    log('info', `[WebSearch] Stub para "${query}"`);
    return [];
  }

  async buscarTexto(query, opcoes = {}) {
    const resultados = await this.buscar(query, opcoes);
    return resultados.map(item => item.snippet || '').join('\n');
  }

  async buscarMultiplo(queries = [], opcoes = {}) {
    const resultados = await Promise.all(queries.map(query => this.buscar(query, opcoes)));
    return resultados.flat();
  }
}

export const webSearch = new WebSearch();
