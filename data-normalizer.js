const STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'das', 'dos', 'para', 'com', 'sem', 'um', 'uma',
  'em', 'no', 'na', 'nos', 'nas', 'the', 'and', 'or', 'to', 'how', 'what', 'como',
  'por', 'que', 'your', 'you', '2025', '2026'
]);

const NOISE_PATTERNS = [
  /\bsubscribe\b/gi,
  /\bwatch now\b/gi,
  /\bclick here\b/gi,
  /\bsaiba mais\b/gi,
  /\bleia mais\b/gi,
  /\bshare\b/gi,
  /\bcomments?\b/gi,
  /\bviews?\b/gi
];

class DataNormalizer {
  normalize(payload = {}) {
    const rawItems = Array.isArray(payload.rawItems) ? payload.rawItems : [];
    const normalizedItems = this._dedupeItems(
      rawItems.map((item) => ({
        ...item,
        titulo: this._cleanText(item.titulo),
        descricao: this._cleanText(item.descricao),
        url: this._cleanText(item.url),
        mocked: !!item.mocked
      }))
    );

    const patterns = this._extractPatterns(normalizedItems);

    return {
      ...payload,
      totalItems: normalizedItems.length,
      normalizedItems,
      patterns,
      structuredText: this._buildStructuredText(normalizedItems, patterns),
      sourceQuality: {
        mockedItems: normalizedItems.filter((item) => item.mocked).length,
        realItems: normalizedItems.filter((item) => !item.mocked).length
      }
    };
  }

  _dedupeItems(items) {
    const seen = new Set();
    const deduped = [];

    for (const item of items) {
      const key = `${item.source || 'unknown'}|${item.url || ''}|${item.titulo || ''}`.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(item);
      }
    }

    return deduped;
  }

  _extractPatterns(items) {
    const tokenCounts = new Map();
    const sourceCounts = new Map();
    const titleShapes = {
      question: 0,
      list: 0,
      tutorial: 0,
      trend: 0
    };

    for (const item of items) {
      sourceCounts.set(item.source, (sourceCounts.get(item.source) || 0) + 1);

      const title = (item.titulo || '').toLowerCase();
      if (title.includes('?')) titleShapes.question += 1;
      if (/^\d+/.test(title) || title.includes(' top ') || title.includes('melhores')) titleShapes.list += 1;
      if (title.includes('como ') || title.includes('tutorial')) titleShapes.tutorial += 1;
      if (title.includes('trend') || title.includes('tend')) titleShapes.trend += 1;

      const text = `${item.titulo} ${item.descricao}`.toLowerCase();
      for (const token of text.split(/[^a-z0-9à-ÿ_]+/i)) {
        if (!token || token.length < 3 || STOPWORDS.has(token)) {
          continue;
        }
        tokenCounts.set(token, (tokenCounts.get(token) || 0) + 1);
      }
    }

    const topTerms = [...tokenCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([term, count]) => ({ term, count }));

    const sourceMix = Object.fromEntries([...sourceCounts.entries()]);

    return {
      topTerms,
      sourceMix,
      titleShapes
    };
  }

  _buildStructuredText(items, patterns) {
    const lines = [
      `ITENS NORMALIZADOS: ${items.length}`,
      `FONTES: ${Object.entries(patterns.sourceMix).map(([source, count]) => `${source}=${count}`).join(', ') || 'nenhuma'}`,
      `TERMOS RECORRENTES: ${patterns.topTerms.map((item) => `${item.term}(${item.count})`).join(', ') || 'nenhum'}`,
      `PADRÕES DE TÍTULO: question=${patterns.titleShapes.question}, list=${patterns.titleShapes.list}, tutorial=${patterns.titleShapes.tutorial}, trend=${patterns.titleShapes.trend}`,
      `QUALIDADE: reais=${items.filter((item) => !item.mocked).length}, mockados=${items.filter((item) => item.mocked).length}`
    ];

    for (const item of items.slice(0, 12)) {
      lines.push(`- [${item.source}] ${item.titulo} | ${item.descricao}`);
    }

    return lines.join('\n');
  }

  _cleanText(value = '') {
    let text = String(value || '')
      .replace(/\u0000/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\[[^\]]+\]/g, ' ')
      .replace(/\([^)]+(subscribe|cookie|privacy)[^)]+\)/gi, ' ');

    for (const pattern of NOISE_PATTERNS) {
      text = text.replace(pattern, ' ');
    }

    return text
      .replace(/\s+/g, ' ')
      .trim();
  }
}

export const dataNormalizer = new DataNormalizer();
