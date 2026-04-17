// core/intent-engine.js
// Usa OpenAI (modelo forte) para entender o que o usuário quer.
// Retorna um objeto JSON estruturado com domain, task, e parâmetros.

import { openaiStrong } from './integrations/openai.js';
import { parseJsonSafe, callIAComRetry } from './json-validator.js';
import { log } from './logger.js';

// Prompt de sistema para classificação de intenção
const SYSTEM_PROMPT = `Você é o Intent Engine de um sistema de bot inteligente. 
Sua única função é analisar a mensagem do usuário + contexto da sessão e retornar um JSON estruturado classificando a intenção.

Domínios disponíveis:
- "content" → infoproduto, tráfego, funil, copy, aprendizado
- "visual" → carrossel, thumb, criativo, extração de SVG de sites
- "audio" → refino de IR, blend, comparação, tone match
- "pedal" → preset de pedaleira, configuração de amp, leitura de foto
- "research" → autopesquisa de copy/hooks/ganchos/tendências, aprendizado automático
- "hunter" → análise de perfis de redes sociais (TikTok, Instagram, YouTube), métricas visuais, retenção
- "system" → feedback, aprendizado, limpar sessão, status
- "analytics" → log de dados, análise de performance, métricas, relatórios
- "strategy" → planejamento estratégico, ecossistema de negócio, automação, riscos
- "growth" → audiência, retenção, SEO, distribuição, monetização, canais

Tarefas por domínio:
content: create_product | create_traffic | create_funnel | create_copy | analyze_niche | create_script | build_offer | validate_product | build_mechanism | repurpose_content
visual: create_carousel | create_thumb | create_creative | extract_svg | optimize_thumbnail
audio: refine_ir | compare_ir | blend_ir | tone_match | analyze_audio
pedal: create_preset | read_photo | configure_amp | suggest_settings
research: auto_search | auto_learn | predict_trends | collect_feedback | run_experiment
hunter: analyze_profile | compare_profiles | build_persona
system: process_feedback | clear_session | show_status | log_data | analyze_performance
analytics: log_data | analyze_performance | generate_report | register_metric
strategy: plan_strategy | build_ecosystem | manage_automation | assess_risk | optimize_learning
growth: build_audience | optimize_retention | optimize_seo | optimize_distribution | expand_monetization | remodel_channel | plan_social_media | schedule_content | optimize_offer

Para o domínio research, extraia também: categorias (array de [copy, hooks, ganchos, infoprodutos, tendencias]) e profundidade (media ou profunda).
Para visual/extract_svg, extraia: url (URL do site).
Para hunter, extraia: perfis (array de handles/URLs), plataforma (instagram|tiktok|youtube|null) e foco (array de [visual, retencao, crescimento, comparativo]).

Retorne APENAS um JSON válido, sem texto adicional, sem markdown:
{
  "domain": "audio",
  "task": "refine_ir",
  "style": "worship",
  "substyle": null,
  "context": "igreja",
  "guitarra": "strato",
  "pedaleira": "hx_stomp",
  "amp": null,
  "objetivo": ["menos_harsh", "mais_brilho"],
  "nicho": null,
  "formato": null,
  "confianca": 0.95,
  "resumo": "Refinar IR para worship em contexto de igreja com menos harsh"
}

Se não conseguir classificar com confiança acima de 0.6, retorne:
{"domain": null, "task": null, "confianca": 0.0, "resumo": "Não entendido"}`;

class IntentEngine {
  async analisar(sessao) {
    // Monta contexto completo para o modelo
    const contextoSessao = this._montarContextoSessao(sessao);
    const textoUsuario = sessao.ultimoTexto || '';

    if (!textoUsuario && !sessao.ultimoIR && !sessao.ultimaFoto && !sessao.ultimoAudio) {
      return null;
    }

    // Se só tem arquivo sem texto, tenta inferir pelo tipo
    if (!textoUsuario) {
      return this._inferirPorArquivo(sessao);
    }

    try {
      const resposta = await openaiStrong([
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: `SESSÃO ATUAL:\n${JSON.stringify(contextoSessao, null, 2)}\n\nMENSAGEM DO USUÁRIO:\n"${textoUsuario}"`
        }
      ]);

      const intencao = parseJsonSafe(resposta, null);
      if (!intencao) throw new Error("JSON inválido retornado pelo Intent Engine");

      // Enriquece com dados da sessão se o modelo não extraiu
      if (!intencao.guitarra && sessao.guitarra) intencao.guitarra = sessao.guitarra;
      if (!intencao.pedaleira && sessao.pedaleira) intencao.pedaleira = sessao.pedaleira;
      if (!intencao.amp && sessao.amp) intencao.amp = sessao.amp;
      if (!intencao.style && sessao.estilo) intencao.style = sessao.estilo;
      if (!intencao.context && sessao.contexto) intencao.context = sessao.contexto;

      // Garante objetivo tonal da sessão
      if (sessao.ajustesTonais.length > 0 && (!intencao.objetivo || intencao.objetivo.length === 0)) {
        intencao.objetivo = sessao.ajustesTonais;
      }

      log('info', `Intent: ${intencao.domain}/${intencao.task} (confiança: ${intencao.confianca})`);

      // Retorna null se confiança muito baixa
      if (intencao.confianca < 0.6 || !intencao.domain) {
        return null;
      }

      return intencao;

    } catch (err) {
      log('error', 'Erro no Intent Engine:', err.message);
      // Fallback: tenta classificação simples por palavras-chave
      return this._classificacaoFallback(textoUsuario, sessao);
    }
  }

  // Infere intenção quando só tem arquivo (sem texto)
  _inferirPorArquivo(sessao) {
    if (sessao.ultimoIR) {
      return {
        domain: 'audio',
        task: 'refine_ir',
        style: sessao.estilo,
        context: sessao.contexto,
        guitarra: sessao.guitarra,
        pedaleira: sessao.pedaleira,
        objetivo: sessao.ajustesTonais,
        confianca: 0.7,
        resumo: 'IR recebido — refinamento padrão'
      };
    }
    if (sessao.ultimaFoto) {
      return {
        domain: 'pedal',
        task: 'read_photo',
        guitarra: sessao.guitarra,
        pedaleira: sessao.pedaleira,
        confianca: 0.7,
        resumo: 'Foto recebida — leitura de pedaleira'
      };
    }
    if (sessao.ultimoAudio) {
      return {
        domain: 'audio',
        task: 'analyze_audio',
        style: sessao.estilo,
        context: sessao.contexto,
        guitarra: sessao.guitarra,
        pedaleira: sessao.pedaleira,
        objetivo: sessao.ajustesTonais,
        confianca: 0.72,
        resumo: 'Áudio recebido — análise de timbre de referência'
      };
    }
    return null;
  }

  // Fallback por palavras-chave simples quando OpenAI falha
  _classificacaoFallback(texto, sessao) {
    const t = texto.toLowerCase();

    if (t.includes('carrossel')) return { domain: 'visual', task: 'create_carousel', confianca: 0.8, resumo: 'Criar carrossel' };
    if (t.includes('thumb')) return { domain: 'visual', task: 'create_thumb', confianca: 0.8, resumo: 'Criar thumbnail' };
    if (t.includes('referencia') && t.includes('timbre')) return { domain: 'audio', task: 'analyze_audio', confianca: 0.82, resumo: 'Analisar timbre de referência' };
    if (t.includes('analisar audio') || t.includes('análise de áudio') || t.includes('analise de audio')) return { domain: 'audio', task: 'analyze_audio', confianca: 0.78, resumo: 'Analisar áudio' };
    if (t.includes('refina') || t.includes('refine') || t.includes('ir')) return { domain: 'audio', task: 'refine_ir', confianca: 0.75, resumo: 'Refinar IR' };
    if (t.includes('infoproduto') || t.includes('produto')) return { domain: 'content', task: 'create_product', confianca: 0.8, resumo: 'Criar produto' };
    if (t.includes('tráfego') || t.includes('trafego') || t.includes('hook')) return { domain: 'content', task: 'create_traffic', confianca: 0.8, resumo: 'Criar tráfego' };
    if (t.includes('funil') || t.includes('funnel')) return { domain: 'content', task: 'create_funnel', confianca: 0.8, resumo: 'Criar funil' };
    if (t.includes('preset')) return { domain: 'pedal', task: 'create_preset', confianca: 0.8, resumo: 'Criar preset' };

    // Novos domínios
    if (t.includes('autopesquis') || t.includes('pesquisa automática') || t.includes('buscar copy') || t.includes('buscar hook')) return { domain: 'research', task: 'auto_search', confianca: 0.85, resumo: 'AutoPesquisa de referências' };
    if (t.includes('aprender automático') || t.includes('atualizar base') || t.includes('autolearner')) return { domain: 'research', task: 'auto_learn', confianca: 0.85, resumo: 'Ciclo de aprendizado automático' };
    if (t.includes('extrair svg') || t.includes('pegar svg') || t.includes('svgs do site')) return { domain: 'visual', task: 'extract_svg', confianca: 0.9, resumo: 'Extrair SVGs de site' };
    if (t.includes('hunter') || t.includes('analisar perfil') || t.includes('analise de perfil') || t.includes('métricas do perfil') || t.includes('tiktok') || (t.includes('instagram') && t.includes('analis')) || (t.includes('youtube') && t.includes('analis'))) return { domain: 'hunter', task: 'analyze_profile', confianca: 0.85, resumo: 'Hunter: analisar perfil de rede social' };
    if (t.includes('comparar perfis') || t.includes('compare perfil')) return { domain: 'hunter', task: 'compare_profiles', confianca: 0.85, resumo: 'Hunter: comparar perfis' };

    return null;
  }

  _montarContextoSessao(sessao) {
    return {
      pedaleira: sessao.pedaleira,
      amp: sessao.amp,
      guitarra: sessao.guitarra,
      estilo: sessao.estilo,
      contexto: sessao.contexto,
      ajustesTonais: sessao.ajustesTonais,
      temIR: !!sessao.ultimoIR,
      temFoto: !!sessao.ultimaFoto,
      temAudio: !!sessao.ultimoAudio,
      nicho: sessao.nicho,
      produto: sessao.produto ? 'definido' : null
    };
  }
}

export const intentEngine = new IntentEngine();
