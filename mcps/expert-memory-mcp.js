import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { log } from '../core/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPERTS_DIR = path.join(__dirname, '..', 'experts');

class ExpertMemoryMCP {
  constructor() {
    this._cache = null;
  }

  async _loadAll() {
    if (this._cache) {
      return this._cache;
    }

    const files = (await readdir(EXPERTS_DIR))
      .filter(file => file.endsWith('.json'))
      .sort();

    const experts = [];

    for (const file of files) {
      const fullPath = path.join(EXPERTS_DIR, file);
      const raw = await readFile(fullPath, 'utf8');
      experts.push(JSON.parse(raw));
    }

    this._cache = experts;
    log('info', `[ExpertMemoryMCP] ${experts.length} experts carregados.`);
    return experts;
  }

  async listExperts() {
    return this._loadAll();
  }

  async getExpertById(id) {
    const experts = await this._loadAll();
    return experts.find(expert => expert.id === id) || null;
  }

  async getExpertsByDomain(domain) {
    const experts = await this._loadAll();
    return experts.filter(expert => expert.domain === domain);
  }
}

export const expertMemoryMCP = new ExpertMemoryMCP();
