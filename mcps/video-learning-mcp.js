import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { log } from '../core/logger.js';

const STORAGE_DIR = path.join(process.cwd(), 'storage', 'video-learning');
const STORAGE_FILE = path.join(STORAGE_DIR, 'history.json');

async function ensureStore() {
  await mkdir(STORAGE_DIR, { recursive: true });
  try {
    const raw = await readFile(STORAGE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function saveStore(entries) {
  await mkdir(STORAGE_DIR, { recursive: true });
  await writeFile(STORAGE_FILE, JSON.stringify(entries, null, 2), 'utf8');
}

class VideoLearningMCP {
  async saveContentMetric(entry = {}) {
    const entries = await ensureStore();
    const record = {
      id: entry.id || `video-learning-${Date.now()}`,
      timestamp: new Date().toISOString(),
      contentType: entry.contentType || 'unknown',
      expertId: entry.expertId || null,
      hookType: entry.hookType || null,
      visualStyle: entry.visualStyle || null,
      score: typeof entry.score === 'number' ? entry.score : null,
      metrics: entry.metrics || {},
      payload: entry.payload || {}
    };
    entries.push(record);
    await saveStore(entries);
    log('info', `[VideoLearningMCP] Conteudo salvo: ${record.id}`);
    return record;
  }

  async listHistory(limit = 20) {
    const entries = await ensureStore();
    return entries.slice(-limit).reverse();
  }

  async summarizePerformance() {
    const entries = await ensureStore();
    const summary = {
      total: entries.length,
      byExpert: {},
      byHookType: {},
      byVisualStyle: {}
    };

    for (const entry of entries) {
      if (entry.expertId) {
        summary.byExpert[entry.expertId] = summary.byExpert[entry.expertId] || { total: 0, scoreSum: 0 };
        summary.byExpert[entry.expertId].total += 1;
        summary.byExpert[entry.expertId].scoreSum += entry.score || 0;
      }
      if (entry.hookType) {
        summary.byHookType[entry.hookType] = (summary.byHookType[entry.hookType] || 0) + 1;
      }
      if (entry.visualStyle) {
        summary.byVisualStyle[entry.visualStyle] = (summary.byVisualStyle[entry.visualStyle] || 0) + 1;
      }
    }

    return summary;
  }
}

export const videoLearningMCP = new VideoLearningMCP();
