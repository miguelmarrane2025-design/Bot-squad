# CHANGELOG — v5.0.0

## Melhorias aplicadas com base em sistema_inteligencia_avancada.pdf

---

## 🧠 SEÇÃO 1 — Inteligência Real

### 1. Motor de decisão baseado em histórico — `core/decision-engine.js` (NOVO)
- Seleciona skills com base em histórico ponderado de sucesso (score, velocidade, recência)
- Escolha dinâmica entre modelos: `gpt-4o-mini` (custo) vs `gpt-4o` (qualidade) vs `gpt-4-turbo` (balance)
- Modelo rápido preferido automaticamente quando score ≥ 0.7 em 3+ execuções
- Planejamento multi-step com `planejarComFallback()` — substitui módulos com taxa de falha > 30%
- Score ponderado: taxa de sucesso (40%), score médio (30%), velocidade (15%), recência (15%)
- Decaimento de recência com meia-vida de 30 dias

### 2. Seleção automática de skills por histórico — `skills/skill-manager.js` (ATUALIZADO)
- `selecionarMelhorSkill()` usa `decisionEngine.selecionarSkill()` como primeira opção
- Fallback para seleção por IA quando histórico insuficiente

---

## 🔄 SEÇÃO 2 — Sistema de Aprendizado

### 3. Loop fechado de aprendizado — `modules/workflow-orchestrator.js` (ATUALIZADO)
- Novo método `_registrarAprendizado()`: registra resultado de cada skill executada
- Fluxo automático: executar → medir → aprender → melhorar
- Registro individual por skill com domain/task como contexto de chave

### 4. Base de conhecimento evolutiva — `core/decision-engine.js` (NOVO)
- `registrarExecucao()`: persiste histórico em memoryMCP com chave `decision_history`
- Cache em memória por userId para leituras rápidas
- `gerarRelatorio()`: top performers + skills precisando de melhoria
- Ranking automático por score_medio desc

---

## 📈 SEÇÃO 3 — Camada de Performance (Growth Engine)

### 5. Growth Engine — `modules/growth-engine.js` (NOVO)
- `analisarPerfil()`: análise de perfis TikTok, Instagram, YouTube com dados reais
- `extrairHooksVirais()`: hooks baseados em padrões da plataforma + web
  - Padrões: pergunta_choque, revelacao, contra_intuitivo, numero_especifico, storytelling, transformacao, etc.
- `classificarFormatos()`: ordena por performance com histórico real do usuário
- `scorearConteudo()`: score ponderado em 7 critérios — gancho (25%), clareza (20%), especificidade (15%), prova social (10%), urgência (10%), originalidade (10%), CTA (10%)
- `reproduzirPadrao()`: adapta padrões virais ao nicho com estrutura completa

### 6. Hunter Skill integrado ao Growth Engine — `skills/executors/hunter-skill.js` (ATUALIZADO)
- Nova param `acao`: analisar_perfil | extrair_hooks | score_copy | reproduzir_padrao | classificar_formatos
- Resultados salvos em growth_scores, hooks_virais, hunter no memoryMCP

---

## 🎸 SEÇÃO 4 — Áudio Avançado

### 7. Blend de múltiplos IRs — `workers/audio/ir-processor.js` (ATUALIZADO)
- `blendIRs(caminhos, ratios, opcoes)`: mix ponderado de 2+ IRs
- Ratios normalizados automaticamente; resample para taxa máxima presente
- Exporta blend em múltiplas taxas

### 8. Simulação de microfonação — `workers/audio/ir-processor.js` (ATUALIZADO)
- Parâmetro `mic`: sm57_cap, sm57_edge, ribbon_cap, condenser, dual_sm57
- EQ paramétrico por perfil: high-cut, low shelf, mid boost/cut

### 9. Exportação multi-taxa — `workers/audio/ir-processor.js` (ATUALIZADO)
- Parâmetro `taxasSaida: ['44k', '48k', '96k']`
- Resample por interpolação linear para todas as taxas
- Arquivo separado por taxa com sufixo explícito

### 10. Otimização para pedaleiras — `workers/audio/ir-processor.js` (ATUALIZADO)
- Perfis: hx_stomp, helix, quad_cortex, fractal, kemper, tonemaster, generic
- Cada perfil: targetLufs, highCut, lowCut, preGain

### 11. Integração CamillaDSP + LADSPA — `workers/audio/ir-processor.js` (ATUALIZADO)
- Parâmetro `camillaDSP: true` gera arquivo .yaml de configuração
- YAML com device config, filtro Conv, pipeline por canal, comentários LADSPA (jconv)

### 12. Novas ações no Audio Skill — `skills/executors/audio-skill.js` (ATUALIZADO)
- `blend_ir`: aciona irProcessor.blendIRs() com formatação Telegram
- `exportar_multi`: exporta em múltiplas taxas com mic + pedaleira

---

## 📁 Arquivos novos

```
core/decision-engine.js
modules/growth-engine.js
```

## 📁 Arquivos modificados

```
skills/skill-manager.js          (selecionarMelhorSkill usa decision-engine)
modules/workflow-orchestrator.js (loop de aprendizado + import decision-engine)
workers/audio/ir-processor.js   (blend, mic, multi-rate, pedaleiras, CamillaDSP)
skills/executors/audio-skill.js  (ações blend_ir, exportar_multi)
skills/executors/hunter-skill.js (integrado ao growth-engine, 5 ações)
```
