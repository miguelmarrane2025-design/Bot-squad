import { log } from '../core/logger.js';

class WebScraper {
  async raspar(url, opcoes = {}) {
    log('info', `[WebScraper] Stub para ${url}`);
    return { url, conteudo: '', sucesso: true };
  }

  async extrairMeta(url) {
    log('info', `[WebScraper] Extraindo meta stub de ${url}`);
    return { titulo: '', descricao: '', imagem: '', url };
  }

  async rasparMultiplo(urls = [], opcoes = {}) {
    return Promise.all(urls.map(url => this.raspar(url, opcoes)));
  }
}

export const webScraper = new WebScraper();
