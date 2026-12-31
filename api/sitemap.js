// Sitemap dinâmico da DividePass (função serverless da Vercel).
//
// Servido em /sitemap.xml pelo rewrite do vercel.json — por isso NÃO existe
// public/sitemap.xml: arquivo estático em public/ tem precedência sobre
// rewrite na Vercel e voltaria a servir a lista velha/congelada.
//
// Só URL pública, lida como visitante (chave publishable/anon, sujeita ao
// RLS — a mesma que o navegador usa):
//   - páginas fixas públicas: /, /sobre, /faq
//   - plataformas ativas: /<slug>            (streaming_services.status=active)
//   - grupos públicos vendáveis: /grupo/<slug>
//     (status open/forming + approval_status=approved + visibility=public,
//      sem a tag "Esgotado")
// Nada de login/register/checkout/dashboard/admin/pesquisa.
//
// Se o banco não responder (ou as variáveis não existirem no ambiente),
// devolve só as páginas fixas: sitemap válido e curto é melhor que 500 ou
// lista velha apontando para slug que não existe mais.
//
// Variáveis (já existem na Vercel para o build do Vite; a função lê as
// mesmas): VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. SUPABASE_URL /
// SUPABASE_ANON_KEY, se definidas, têm prioridade.

const SITE = 'https://dividepass.com';

const PAGINAS_FIXAS = [
  { path: '/', changefreq: 'weekly', priority: '1.0' },
  { path: '/sobre', changefreq: 'monthly', priority: '0.8' },
  { path: '/faq', changefreq: 'monthly', priority: '0.8' },
];

// Slugs de plataforma que colidiriam com rota fixa do app (src/App.jsx) ou
// com arquivo público: /<slug> nunca chegaria na PlatformPage.
const SLUGS_RESERVADOS = new Set([
  'admin', 'dashboard', 'login', 'register', 'forgot-password',
  'reset-password', 'payment', 'checkout', 'checkout-link', 'grupo',
  'pesquisa', 'onboarding', 'acesso', 'sobre', 'faq', 'v2', 'api',
  'robots.txt', 'sitemap.xml', 'llms.txt', 'logo.png', 'favicon.svg',
  'icons.svg', 'manifest.webmanifest', 'sw.js', 'avatars',
]);

const SLUG_VALIDO = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function escapeXml(texto) {
  return String(texto)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function lastmodValido(valor) {
  if (!valor) return null;
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return null;
  if (data.getTime() > Date.now()) return null; // data futura não é lastmod
  return data.toISOString().slice(0, 10);
}

function grupoEsgotado(tags) {
  return Array.isArray(tags)
    && tags.some((t) => String(t || '').trim().toLowerCase() === 'esgotado');
}

/** Monta o XML a partir das linhas já filtradas. Exportado para teste. */
export function buildSitemapXml({ plataformas = [], grupos = [] } = {}) {
  const urls = new Map(); // path -> { lastmod, changefreq, priority }
  const add = (path, opcoes) => {
    if (!urls.has(path)) urls.set(path, opcoes);
  };

  for (const pagina of PAGINAS_FIXAS) {
    add(pagina.path, { changefreq: pagina.changefreq, priority: pagina.priority });
  }

  for (const plataforma of plataformas) {
    const slug = String(plataforma?.slug || '').trim();
    if (!SLUG_VALIDO.test(slug) || SLUGS_RESERVADOS.has(slug.toLowerCase())) continue;
    add(`/${slug}`, {
      lastmod: lastmodValido(plataforma.updated_at),
      changefreq: 'weekly',
      priority: '0.7',
    });
  }

  for (const grupo of grupos) {
    const slug = String(grupo?.slug || '').trim();
    if (!SLUG_VALIDO.test(slug) || grupoEsgotado(grupo.tags)) continue;
    add(`/grupo/${slug}`, {
      lastmod: lastmodValido(grupo.updated_at),
      changefreq: 'daily',
      priority: '0.6',
    });
  }

  const linhas = [...urls.entries()].map(([path, opcoes]) => [
    '  <url>',
    `    <loc>${escapeXml(SITE + path)}</loc>`,
    opcoes.lastmod ? `    <lastmod>${opcoes.lastmod}</lastmod>` : null,
    `    <changefreq>${opcoes.changefreq}</changefreq>`,
    `    <priority>${opcoes.priority}</priority>`,
    '  </url>',
  ].filter(Boolean).join('\n'));

  return `<?xml version="1.0" encoding="UTF-8"?>\n`
    + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`
    + `${linhas.join('\n')}\n</urlset>\n`;
}

async function buscarLinhas(baseUrl, chave, caminho) {
  const resposta = await fetch(`${baseUrl}/rest/v1/${caminho}`, {
    headers: { apikey: chave, Authorization: `Bearer ${chave}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!resposta.ok) throw new Error(`PostgREST ${resposta.status}`);
  const dados = await resposta.json();
  return Array.isArray(dados) ? dados : [];
}

export default async function handler(req, res) {
  const baseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .replace(/\/+$/, '');
  const chave = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

  let plataformas = [];
  let grupos = [];
  let fonte = 'fallback';

  if (baseUrl && chave) {
    const [plat, grup] = await Promise.allSettled([
      buscarLinhas(baseUrl, chave,
        'streaming_services?select=slug,updated_at&status=eq.active&order=slug.asc&limit=1000'),
      buscarLinhas(baseUrl, chave,
        'groups?select=slug,updated_at,tags&status=in.(open,forming)'
        + '&approval_status=eq.approved&visibility=eq.public&order=slug.asc&limit=5000'),
    ]);
    if (plat.status === 'fulfilled') plataformas = plat.value;
    if (grup.status === 'fulfilled') grupos = grup.value;
    if (plat.status === 'fulfilled' || grup.status === 'fulfilled') fonte = 'dinamico';
  }

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.setHeader('X-Sitemap-Source', fonte);
  res.status(200).send(buildSitemapXml({ plataformas, grupos }));
}
