// integrations/openai.js
// Integração OpenAI com retry exponencial, rate limit handling e timeout.
// Substitui a versão anterior com suporte a backoff automático.

import 'dotenv/config';
import OpenAI from 'openai';
import { log } from './core/logger.js';

const OPENAI_KEYS = [
  process.env.OPENAI_API_KEY,
  process.env.OPENAI_API_KEY_1,
  process.env.OPENAI_API_KEY_2
].filter(Boolean).filter((key, index, keys) => keys.indexOf(key) === index);

const CLIENT_CONFIG = {
  timeout: parseInt(process.env.OPENAI_TIMEOUT_MS || '60000'),
  maxRetries: 0 // Gerenciamos retry manualmente para controle total
};

const clients = OPENAI_KEYS.map(apiKey => new OpenAI({
  apiKey,
  ...CLIENT_CONFIG
}));

const MODELOS = {
  forte: process.env.OPENAI_MODEL_STRONG || 'gpt-4o',
  rapido: process.env.OPENAI_MODEL_FAST || 'gpt-4o-mini'
};

const RETRY_CONFIG = {
  maxTentativas: parseInt(process.env.OPENAI_MAX_RETRIES || '3'),
  delayBaseMs: parseInt(process.env.OPENAI_RETRY_BASE_MS || '1000'),
  delayMaxMs: parseInt(process.env.OPENAI_RETRY_MAX_MS || '30000'),
  jitter: true // Adiciona aleatoriedade para evitar thundering herd
};

// Códigos de erro que valem retry
const ERROS_RETRYABLE = [
  'rate_limit_exceeded',
  'server_error',
  'overloaded_error',
  'timeout',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT'
];

/**
 * Chama a API OpenAI com retry exponencial automático.
 * @param {Array} messages - Array de mensagens no formato {role, content}
 * @param {object} opcoes - Opções adicionais (model, maxTokens, temperature, etc.)
 * @returns {string} Conteúdo da resposta
 */
async function chamarOpenAI(messages, opcoes = {}) {
  const {
    model = MODELOS.forte,
    maxTokens = 2000,
    temperature = 0.7,
    responseFormat = null
  } = opcoes;

  for (let tentativa = 1; tentativa <= RETRY_CONFIG.maxTentativas; tentativa++) {
    try {
      const params = {
        model,
        messages,
        max_tokens: maxTokens,
        temperature
      };

      if (responseFormat) {
        params.response_format = responseFormat;
      }

      const response = await criarComFallback(params);
      const conteudo = response.choices[0]?.message?.content || '';

      if (tentativa > 1) {
        log('info', `[OpenAI] Sucesso na tentativa ${tentativa}`);
      }

      return conteudo;

    } catch (err) {
      const { deveRetry, delayMs } = avaliarErro(err, tentativa);

      log('warn', `[OpenAI] Erro tentativa ${tentativa}/${RETRY_CONFIG.maxTentativas}: ${err.message}`);

      if (!deveRetry || tentativa >= RETRY_CONFIG.maxTentativas) {
        log('error', `[OpenAI] Falha definitiva: ${err.message}`);
        throw err;
      }

      log('info', `[OpenAI] Retry em ${delayMs}ms (tentativa ${tentativa + 1}/${RETRY_CONFIG.maxTentativas})`);
      await sleep(delayMs);
    }
  }
}

async function criarComFallback(params) {
  let ultimoErro = null;

  for (let index = 0; index < clients.length; index++) {
    try {
      if (index > 0) {
        log('warn', `[OpenAI] Tentando chave fallback ${index + 1}`);
      }

      return await clients[index].chat.completions.create(params);
    } catch (err) {
      ultimoErro = err;

      if (index < clients.length - 1) {
        log('warn', `[OpenAI] Falha com chave ${index + 1}: ${err.message}`);
        continue;
      }
    }
  }

  throw ultimoErro;
}

/**
 * Avalia se o erro merece retry e calcula delay exponencial com jitter.
 */
function avaliarErro(err, tentativa) {
  const codigo = err.code || err.type || err.status || '';
  const mensagem = err.message || '';

  // Verifica se é erro retryable
  const ehRetryable = ERROS_RETRYABLE.some(e =>
    codigo.includes(e) || mensagem.toLowerCase().includes(e.replace(/_/g, ' '))
  ) || err.status === 429 || err.status >= 500;

  if (!ehRetryable) {
    return { deveRetry: false, delayMs: 0 };
  }

  // Para rate limit (429), usa o header Retry-After se disponível
  if (err.status === 429) {
    const retryAfter = err.headers?.['retry-after'];
    if (retryAfter) {
      const delay = parseInt(retryAfter) * 1000;
      log('info', `[OpenAI] Rate limit — aguardando ${delay}ms (Retry-After header)`);
      return { deveRetry: true, delayMs: Math.min(delay, RETRY_CONFIG.delayMaxMs) };
    }
  }

  // Backoff exponencial: base * 2^(tentativa-1) com jitter
  let delay = RETRY_CONFIG.delayBaseMs * Math.pow(2, tentativa - 1);

  if (RETRY_CONFIG.jitter) {
    // Adiciona ±25% de jitter
    delay = delay * (0.75 + Math.random() * 0.5);
  }

  delay = Math.min(delay, RETRY_CONFIG.delayMaxMs);

  return { deveRetry: true, delayMs: Math.round(delay) };
}

/**
 * Modelo forte (GPT-4o) — para análises complexas, planejamento e geração criativa.
 */
export async function openaiStrong(messages, opcoes = {}) {
  return chamarOpenAI(messages, { ...opcoes, model: MODELOS.forte });
}

/**
 * Modelo rápido (GPT-4o-mini) — para classificações, validações e tarefas simples.
 */
export async function openaiRapido(messages, opcoes = {}) {
  return chamarOpenAI(messages, { ...opcoes, model: MODELOS.rapido });
}

/**
 * Modelo forte com output JSON garantido.
 */
export async function openaiStrongJSON(messages, opcoes = {}) {
  return chamarOpenAI(messages, {
    ...opcoes,
    model: MODELOS.forte,
    responseFormat: { type: 'json_object' }
  });
}

/**
 * Modelo rápido com output JSON garantido.
 */
export async function openaiRapidoJSON(messages, opcoes = {}) {
  return chamarOpenAI(messages, {
    ...opcoes,
    model: MODELOS.rapido,
    maxTokens: opcoes.maxTokens || 1000,
    responseFormat: { type: 'json_object' }
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
