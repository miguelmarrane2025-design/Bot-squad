// skills/executors/infoproduct-builder-skill.js
// Skill: InfoproductBuilder — Cria a estrutura completa de um infoproduto do zero.

import { openaiStrong } from '../../integrations/openai.js';
import { log } from '../../core/logger.js';

export default async function infoproductBuilderSkill(ctx, params, tools) {
  const { webSearch, memoryMCP } = tools;
  const userId = ctx.userId;
  const nicho = ctx.sessao?.nicho || params.nicho || 'geral';
  const formato = params.formato || 'curso'; // curso | ebook | mentoria | comunidade | template
  const analiseNicho = ctx.analiseNicho || {};

  log('info', `[InfoproductBuilder] ${formato} para ${nicho}`);

  let tendencias = [];
  try {
    const r = await webSearch(`infoprodutos mais vendidos ${nicho} ${formato} hotmart 2025 estrutura`, { maxResultados: 5 });
    tendencias = r?.resultados?.slice(0, 4) || [];
  } catch {}

  const prompt = `Crie a estrutura completa de um ${formato} para o nicho "${nicho}".

ANÁLISE DO NICHO: ${JSON.stringify(analiseNicho).substring(0, 800)}
REFERÊNCIAS DE MERCADO: ${tendencias.map(r => `• ${r.titulo}`).join('\n')}

Retorne JSON:
{
  "nome": "nome do produto (memorável, orientado a resultado)",
  "tagline": "subtítulo de 1 linha",
  "transformacao": "DE onde para ONDE o aluno vai",
  "resultado_especifico": "resultado mensurável em X tempo",
  "formato": "${formato}",
  "nivel": "iniciante|intermediario|avancado",
  "duracao_estimada": "X horas/semanas",
  "modulos": [
    {
      "numero": 1,
      "titulo": "Módulo 1: Nome",
      "objetivo": "o que o aluno aprende",
      "aulas": ["Aula 1.1 — ...", "Aula 1.2 — ..."],
      "entregavel": "o que o aluno terá ao final"
    }
  ],
  "bonus_internos": ["bônus 1 que faz parte do produto", "bônus 2"],
  "ferramentas_necessarias": ["ferramenta 1", "ferramenta 2"],
  "prerequisitos": ["pré-requisito 1"] ,
  "diferenciais": ["diferencial 1 vs concorrência", "diferencial 2"],
  "plataformas_sugeridas": ["Hotmart", "Kiwify"],
  "modelo_entrega": "videoaulas|pdf|ao_vivo|hibrido",
  "precificacao_sugerida": { "basico": 97, "completo": 197, "premium": 497 },
  "cronograma_producao": [
    { "semana": 1, "tarefa": "o que fazer para criar" }
  ],
  "validacao_minima": "como validar antes de produzir tudo"
}`;

  try {
    const resposta = await openaiStrong([{ role: 'user', content: prompt }]);
    const produto = JSON.parse(resposta.replace(/```json|```/g, '').trim());

    await memoryMCP.salvar('products', `prod_${nicho}_${Date.now()}`, produto, userId);

    const linhas = [
      `📚 *${produto.nome}*`,
      `_"${produto.tagline}"_\n`,
      `🎯 Transformação: ${produto.transformacao}`,
      `✅ Resultado: ${produto.resultado_especifico}\n`,
      `📋 *Estrutura (${produto.modulos?.length} módulos):*`,
      ...(produto.modulos || []).map(m => `*${m.titulo}*\n${m.aulas?.slice(0,2).join('\n')}...`),
      `\n🎁 Bônus internos: ${produto.bonus_internos?.join(', ')}`,
      `💰 Preços: R$${produto.precificacao_sugerida?.basico} | R$${produto.precificacao_sugerida?.completo} | R$${produto.precificacao_sugerida?.premium}`,
      `\n⚡ Validação mínima: ${produto.validacao_minima}`
    ];

    return {
      produto,
      outputs: [{ tipo: 'texto', conteudo: linhas.join('\n') }]
    };
  } catch (err) {
    log('error', `[InfoproductBuilder] ${err.message}`);
    return { outputs: [{ tipo: 'texto', conteudo: '❌ Erro ao criar estrutura do produto.' }] };
  }
}
