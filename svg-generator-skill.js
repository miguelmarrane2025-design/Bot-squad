import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { log } from './logger.js';

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildSvgTextLines(copy = {}) {
  const hook = copy.headline || copy.versaoShort || 'Sua oferta aqui';
  const body = Array.isArray(copy.corpo) && copy.corpo.length > 0
    ? copy.corpo.slice(0, 2)
    : [copy.lead || 'Mensagem principal da oferta.'];
  const cta = copy.cta || 'Saiba mais';

  return { hook, body, cta };
}

function slugify(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'conteudo';
}

function createCopyVariants(copy = {}) {
  const baseBody = Array.isArray(copy.corpo) && copy.corpo.length > 0
    ? copy.corpo
    : [copy.lead || 'Mensagem principal da oferta.'];

  return [
    {
      ...copy,
      headline: copy.headline || copy.versaoShort || 'Oferta principal',
      corpo: baseBody
    },
    {
      ...copy,
      headline: copy.subheadline || copy.headline || 'Transforme sua oferta em acao',
      corpo: [
        copy.lead || baseBody[0] || 'Clareza para iniciar.',
        baseBody[0] || 'Estrutura simples para vender.'
      ],
      cta: copy.cta || 'Veja como comecar'
    },
    {
      ...copy,
      headline: copy.versaoShort || copy.headline || 'Comece com uma oferta simples',
      corpo: [
        baseBody[1] || baseBody[0] || 'Execute com consistencia.',
        copy.ps || 'Entre em acao com uma mensagem clara.'
      ],
      cta: copy.cta || 'Entrar agora'
    }
  ];
}

function buildSvgMarkup({ hook, body, cta }, variantIndex) {
  const palettes = [
    { bgStart: '#101828', bgEnd: '#1d4ed8', tag: '#93c5fd', button: '#f59e0b', buttonText: '#111827' },
    { bgStart: '#0f172a', bgEnd: '#0f766e', tag: '#99f6e4', button: '#facc15', buttonText: '#111827' },
    { bgStart: '#172554', bgEnd: '#7c3aed', tag: '#ddd6fe', button: '#fb7185', buttonText: '#ffffff' }
  ];
  const palette = palettes[variantIndex % palettes.length];

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080" role="img" aria-label="${escapeXml(hook)}">
  <defs>
    <linearGradient id="bg-${variantIndex}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bgStart}"/>
      <stop offset="100%" stop-color="${palette.bgEnd}"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#bg-${variantIndex})"/>
  <rect x="64" y="64" width="952" height="952" rx="36" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.14)"/>
  <text x="96" y="180" fill="${palette.tag}" font-size="34" font-family="Arial, sans-serif" font-weight="700">HOOK</text>
  <text x="96" y="250" fill="#ffffff" font-size="62" font-family="Arial, sans-serif" font-weight="700">
    <tspan x="96" dy="0">${escapeXml(hook)}</tspan>
  </text>
  <text x="96" y="420" fill="#cbd5e1" font-size="34" font-family="Arial, sans-serif">
    <tspan x="96" dy="0">${escapeXml(body[0] || '')}</tspan>
    <tspan x="96" dy="54">${escapeXml(body[1] || '')}</tspan>
  </text>
  <rect x="96" y="844" width="520" height="108" rx="54" fill="${palette.button}"/>
  <text x="132" y="912" fill="${palette.buttonText}" font-size="40" font-family="Arial, sans-serif" font-weight="700">${escapeXml(cta)}</text>
</svg>`;
}

function expertTheme(expertId) {
  const themes = {
    'eugene-awareness': [
      { bgStart: '#111827', bgEnd: '#312e81', tag: '#c4b5fd', button: '#fbbf24', buttonText: '#111827' },
      { bgStart: '#1f2937', bgEnd: '#4338ca', tag: '#ddd6fe', button: '#fde68a', buttonText: '#111827' },
      { bgStart: '#0f172a', bgEnd: '#1d4ed8', tag: '#bfdbfe', button: '#f59e0b', buttonText: '#111827' }
    ],
    'gary-direct': [
      { bgStart: '#111827', bgEnd: '#7f1d1d', tag: '#fca5a5', button: '#f97316', buttonText: '#ffffff' },
      { bgStart: '#1f2937', bgEnd: '#b91c1c', tag: '#fecaca', button: '#fb7185', buttonText: '#ffffff' },
      { bgStart: '#172033', bgEnd: '#dc2626', tag: '#fee2e2', button: '#facc15', buttonText: '#111827' }
    ],
    'sugarman-story': [
      { bgStart: '#172554', bgEnd: '#0f766e', tag: '#a7f3d0', button: '#f9a8d4', buttonText: '#111827' },
      { bgStart: '#1e1b4b', bgEnd: '#0369a1', tag: '#bfdbfe', button: '#fcd34d', buttonText: '#111827' },
      { bgStart: '#111827', bgEnd: '#155e75', tag: '#a5f3fc', button: '#fb7185', buttonText: '#ffffff' }
    ]
  };

  return themes[expertId] || null;
}

export default async function svgGeneratorSkill(ctx, params, tools) {
  const { memoryMCP } = tools;
  const userId = ctx.userId;
  const copy = ctx.copy || {};

  if (!copy || typeof copy !== 'object' || !copy.headline) {
    log('warn', '[SvgGenerator] Copy indisponível para gerar SVG.');
    return {
      outputs: [{ tipo: 'texto', conteudo: '⚠️ SVG não gerado: copy indisponível no contexto.' }]
    };
  }

  const contentType = slugify(params.formato || ctx.intencao?.task || 'post');
  const outputDir = path.join(process.cwd(), 'storage', 'svg');
  await mkdir(outputDir, { recursive: true });

  const timestamp = Date.now();
  const variants = createCopyVariants(copy);
  const posts = [];
  const selectedExpertId = params.expertId || ctx.expert?.id || copy.expert?.id || null;
  const themedPalettes = expertTheme(selectedExpertId);

  for (const [index, copyVariant] of variants.entries()) {
    const { hook, body, cta } = buildSvgTextLines(copyVariant);
    const svgMarkup = themedPalettes
      ? buildSvgMarkupWithPalette({ hook, body, cta }, themedPalettes[index % themedPalettes.length], index)
      : buildSvgMarkup({ hook, body, cta }, index);
    const fileName = `${timestamp}-${contentType}-v${index + 1}.svg`;
    const filePath = path.join(outputDir, fileName);

    await writeFile(filePath, svgMarkup, 'utf8');

    posts.push({
      copy: copyVariant,
      svg: {
        width: 1080,
        height: 1080,
        mimeType: 'image/svg+xml',
        content: svgMarkup,
        source: {
          hook,
          corpo: body,
          cta,
          expertId: selectedExpertId
        }
      },
      filePath
    });
  }

  const svg = posts[0].svg;

  if (userId) {
    await memoryMCP.salvar('svg', `ultimo_svg_${timestamp}`, { svg, posts }, userId);
  }

  log('info', `[SvgGenerator] ${posts.length} SVGs 1080x1080 gerados e salvos em storage/svg.`);

  return {
    copy: posts[0].copy,
    svg,
    expertId: selectedExpertId,
    posts,
    outputs: [{ tipo: 'texto', conteudo: `🖼️ ${posts.length} SVGs 1080x1080 gerados e salvos em storage/svg.` }]
  };
}

function buildSvgMarkupWithPalette({ hook, body, cta }, palette, variantIndex) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080" role="img" aria-label="${escapeXml(hook)}">
  <defs>
    <linearGradient id="bg-${variantIndex}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.bgStart}"/>
      <stop offset="100%" stop-color="${palette.bgEnd}"/>
    </linearGradient>
  </defs>
  <rect width="1080" height="1080" fill="url(#bg-${variantIndex})"/>
  <rect x="64" y="64" width="952" height="952" rx="36" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.14)"/>
  <text x="96" y="180" fill="${palette.tag}" font-size="34" font-family="Arial, sans-serif" font-weight="700">HOOK</text>
  <text x="96" y="250" fill="#ffffff" font-size="62" font-family="Arial, sans-serif" font-weight="700">
    <tspan x="96" dy="0">${escapeXml(hook)}</tspan>
  </text>
  <text x="96" y="420" fill="#e5e7eb" font-size="34" font-family="Arial, sans-serif">
    <tspan x="96" dy="0">${escapeXml(body[0] || '')}</tspan>
    <tspan x="96" dy="54">${escapeXml(body[1] || '')}</tspan>
  </text>
  <rect x="96" y="844" width="520" height="108" rx="54" fill="${palette.button}"/>
  <text x="132" y="912" fill="${palette.buttonText}" font-size="40" font-family="Arial, sans-serif" font-weight="700">${escapeXml(cta)}</text>
</svg>`;
}
