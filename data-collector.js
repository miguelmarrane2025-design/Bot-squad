import axios from 'axios';
import { log } from './core/logger.js';

const DEFAULT_TIMEOUT_MS = parseInt(process.env.DATA_COLLECTOR_TIMEOUT_MS || '8000');
const DEFAULT_RETRIES = parseInt(process.env.DATA_COLLECTOR_RETRIES || '2');

const STATIC_BLOG_FEEDS = [
  'https://blog.youtube/feed/',
  'https://developers.googleblog.com/feeds/posts/default',
  'https://news.google.com/rss'
];

export class DataCollector {
  constructor(deps = {}) {
    this.http = deps.http || axios.create({
      timeout: DEFAULT_TIMEOUT_MS,
      headers: {
        'User-Agent': 'Bot-Squad/3.0 (+data-collector)',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8'
      }
    });
  }

  async collect(params = {}) {
    const {
      nicho = 'geral',
      youtube = true,
      trends = true,
      maxYoutubeResults = 6,
      maxTrendResults = 6,
      youtubeChannelIds = [],
      forceMock = false
    } = params;

    const sections = [];
    const rawItems = [];
    const warnings = [];
    const sourceStatus = {};

    if (youtube) {
      const youtubeData = await this._runStrategies('youtube', [
        () => this._collectYoutubeFromRss({ nicho, maxResults: maxYoutubeResults, youtubeChannelIds }),
        () => this._collectYoutubeFromPublicApi({ nicho, maxResults: maxYoutubeResults }),
        () => this._collectMock('youtube', nicho, maxYoutubeResults)
      ], { forceMock });

      rawItems.push(...youtubeData.items);
      sections.push(youtubeData.structuredText);
      warnings.push(...youtubeData.warnings);
      sourceStatus.youtube = youtubeData.status;
    }

    if (trends) {
      const trendData = await this._runStrategies('trends', [
        () => this._collectTrendsFromRss({ nicho, maxResults: maxTrendResults }),
        () => this._collectTrendsFromPublicApi({ nicho, maxResults: maxTrendResults }),
        () => this._collectMock('trends', nicho, maxTrendResults)
      ], { forceMock });

      rawItems.push(...trendData.items);
      sections.push(trendData.structuredText);
      warnings.push(...trendData.warnings);
      sourceStatus.trends = trendData.status;
    }

    return {
      nicho,
      collectedAt: new Date().toISOString(),
      totalItems: rawItems.length,
      rawItems,
      structuredText: sections.filter(Boolean).join('\n\n'),
      warnings,
      sourceStatus
    };
  }

  async _runStrategies(kind, strategies, options = {}) {
    if (options.forceMock) {
      const mockResult = await strategies[strategies.length - 1]();
      return {
        ...mockResult,
        status: {
          kind,
          selectedStrategy: mockResult.strategy,
          fallbackUsed: true
        }
      };
    }

    const errors = [];

    for (const strategy of strategies) {
      try {
        const result = await strategy();
        if (result?.items?.length) {
          return {
            ...result,
            warnings: [...(result.warnings || []), ...errors],
            status: {
              kind,
              selectedStrategy: result.strategy,
              fallbackUsed: errors.length > 0
            }
          };
        }

        errors.push(`${kind}:${result?.strategy || 'unknown'} sem itens`);
      } catch (err) {
        errors.push(`${kind}:${err.message}`);
      }
    }

    return {
      items: [],
      warnings: errors,
      structuredText: `${kind.toUpperCase()}:\nNenhum item coletado.`,
      status: {
        kind,
        selectedStrategy: null,
        fallbackUsed: true
      }
    };
  }

  async _collectYoutubeFromRss(params = {}) {
    const { nicho = 'geral', maxResults = 6, youtubeChannelIds = [] } = params;
    const rssUrls = youtubeChannelIds
      .map((channelId) => `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`);

    const items = await this._fetchRssEntries(rssUrls, {
      source: 'youtube_rss',
      maxResults,
      queryLabel: nicho
    });

    return {
      strategy: 'rss_youtube_channels',
      items,
      warnings: items.length === 0 ? ['RSS de YouTube indisponível ou sem channelId configurado.'] : [],
      structuredText: this._formatStructuredText('YOUTUBE', items)
    };
  }

  async _collectYoutubeFromPublicApi(params = {}) {
    const { nicho = 'geral', maxResults = 6 } = params;
    const instances = [
      'https://piped.video/api/search',
      'https://piped.adminforge.de/api/search'
    ];

    for (const baseUrl of instances) {
      try {
        const response = await this._requestWithRetry(() =>
          this.http.get(baseUrl, {
            params: { q: nicho, filter: 'videos' }
          })
        );

        const payload = Array.isArray(response.data) ? response.data : [];
        const items = payload
          .filter((entry) => entry.type === 'stream' || entry.url || entry.title)
          .slice(0, maxResults)
          .map((entry) => ({
            source: 'youtube_api',
            titulo: this._clean(entry.title),
            descricao: this._clean(entry.uploaderName || entry.shortDescription || ''),
            url: this._normalizeUrl(entry.url ? `https://www.youtube.com${entry.url}` : entry.uploaderUrl || ''),
            query: nicho
          }))
          .filter((item) => item.titulo);

        if (items.length > 0) {
          return {
            strategy: 'public_api_piped',
            items,
            warnings: [],
            structuredText: this._formatStructuredText('YOUTUBE', items)
          };
        }
      } catch (err) {
        log('warn', `[DataCollector] YouTube API simples falhou em ${baseUrl}: ${err.message}`);
      }
    }

    return {
      strategy: 'public_api_piped',
      items: [],
      warnings: ['API pública simples de YouTube indisponível.'],
      structuredText: this._formatStructuredText('YOUTUBE', [])
    };
  }

  async _collectTrendsFromRss(params = {}) {
    const { nicho = 'geral', maxResults = 6 } = params;
    const rssUrls = [
      `https://news.google.com/rss/search?q=${encodeURIComponent(nicho)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`,
      `https://news.google.com/rss/search?q=${encodeURIComponent(`${nicho} trend OR tendência OR mercado`)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`,
      ...STATIC_BLOG_FEEDS
    ];

    const items = await this._fetchRssEntries(rssUrls, {
      source: 'trends_rss',
      maxResults,
      queryLabel: nicho
    });

    return {
      strategy: 'rss_news_and_blogs',
      items,
      warnings: items.length === 0 ? ['RSS de notícias/blogs não retornou itens.'] : [],
      structuredText: this._formatStructuredText('TRENDS', items)
    };
  }

  async _collectTrendsFromPublicApi(params = {}) {
    const { nicho = 'geral', maxResults = 6 } = params;

    try {
      const response = await this._requestWithRetry(() =>
        this.http.get('https://hn.algolia.com/api/v1/search_by_date', {
          params: { query: nicho, tags: 'story', hitsPerPage: maxResults }
        })
      );

      const items = (response.data?.hits || [])
        .slice(0, maxResults)
        .map((entry) => ({
          source: 'trends_api',
          titulo: this._clean(entry.title || entry.story_title),
          descricao: this._clean(entry.story_text || entry._highlightResult?.title?.value || ''),
          url: this._normalizeUrl(entry.url || ''),
          query: nicho
        }))
        .filter((item) => item.titulo);

      return {
        strategy: 'public_api_hn_algolia',
        items,
        warnings: items.length === 0 ? ['API pública de tendências sem itens úteis.'] : [],
        structuredText: this._formatStructuredText('TRENDS', items)
      };
    } catch (err) {
      return {
        strategy: 'public_api_hn_algolia',
        items: [],
        warnings: [`API pública de tendências falhou: ${err.message}`],
        structuredText: this._formatStructuredText('TRENDS', [])
      };
    }
  }

  async _collectMock(kind, nicho, maxResults) {
    const items = Array.from({ length: Math.min(maxResults, 4) }, (_, index) => ({
      source: `${kind}_mock`,
      titulo: `${this._capitalize(kind)} insight ${index + 1} sobre ${nicho}`,
      descricao: `Fallback local ativado sem internet estável. Sinal sintético para ${nicho} com foco em padrões recorrentes e hipóteses de tendência.`,
      url: '',
      query: nicho,
      mocked: true
    }));

    return {
      strategy: 'mock_fallback',
      items,
      warnings: [`Fallback mockado usado para ${kind}.`],
      structuredText: this._formatStructuredText(kind.toUpperCase(), items)
    };
  }

  async _fetchRssEntries(urls, options = {}) {
    const { source = 'rss', maxResults = 6, queryLabel = '' } = options;
    const collected = [];

    for (const url of urls) {
      if (collected.length >= maxResults) {
        break;
      }

      try {
        const response = await this._requestWithRetry(() => this.http.get(url));
        const entries = this._parseRssXml(response.data)
          .map((entry) => ({
            source,
            titulo: this._clean(entry.title),
            descricao: this._clean(entry.description || entry.summary || ''),
            url: this._normalizeUrl(entry.link),
            query: queryLabel
          }))
          .filter((entry) => entry.titulo);

        for (const entry of entries) {
          if (collected.length >= maxResults) {
            break;
          }
          collected.push(entry);
        }
      } catch (err) {
        log('warn', `[DataCollector] RSS falhou em ${url}: ${err.message}`);
      }
    }

    return collected;
  }

  async _requestWithRetry(fn) {
    let lastError = null;

    for (let attempt = 1; attempt <= DEFAULT_RETRIES; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError || new Error('Falha desconhecida na coleta de dados.');
  }

  _parseRssXml(xml = '') {
    const normalized = String(xml || '');
    const itemBlocks = normalized.match(/<item\b[\s\S]*?<\/item>/gi)
      || normalized.match(/<entry\b[\s\S]*?<\/entry>/gi)
      || [];

    return itemBlocks.map((block) => ({
      title: this._extractXmlValue(block, ['title']),
      description: this._extractXmlValue(block, ['description', 'summary', 'content']),
      link: this._extractXmlLink(block)
    }));
  }

  _extractXmlValue(block, tags) {
    for (const tag of tags) {
      const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
      const match = block.match(regex);
      if (match?.[1]) {
        return this._stripXml(match[1]);
      }
    }
    return '';
  }

  _extractXmlLink(block) {
    const atomHref = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
    if (atomHref?.[1]) {
      return atomHref[1];
    }

    const plainLink = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    if (plainLink?.[1]) {
      return this._stripXml(plainLink[1]);
    }

    return '';
  }

  _stripXml(value = '') {
    return String(value || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  }

  _formatStructuredText(label, items) {
    return [
      `${label}:`,
      ...(items.length
        ? items.map((item, index) => `${index + 1}. ${item.titulo} | ${item.descricao}`)
        : ['Nenhum item coletado.'])
    ].join('\n');
  }

  _clean(value = '') {
    return String(value || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  _normalizeUrl(url = '') {
    const trimmed = String(url || '').trim();
    if (!trimmed) {
      return '';
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    return `https://${trimmed.replace(/^\/+/, '')}`;
  }

  _capitalize(value = '') {
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
  }
}

export const dataCollector = new DataCollector();
