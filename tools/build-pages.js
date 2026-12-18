#!/usr/bin/env node
/*
 * Generates the static pages that give every route a real, crawlable file on static hosting
 * (GitHub Pages has no URL rewrites):
 *
 *   newspapers/index.html, newspapers/<slug>/index.html
 *   services/index.html,   services/<id>/index.html
 *   about/index.html, contact/index.html, 404.html, sitemap.xml, robots.txt
 *
 * Each page is index.html with its own <title>, description, canonical URL, Open Graph tags
 * and a no-JavaScript content block. Run it again after ANY change to index.html:
 *
 *   node tools/build-pages.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SITE_ORIGIN = 'https://www.dhruvadvertising.com';
const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/\r\n/g, '\n');

function grab(startToken, endToken) {
  const i = src.indexOf(startToken);
  if (i < 0) throw new Error(`Cannot find "${startToken}" in index.html`);
  const j = src.indexOf(endToken, i);
  if (j < 0) throw new Error(`Cannot find the end of "${startToken}"`);
  return src.slice(i, j + endToken.length);
}

// Pull the site's own data and metadata rules out of index.html so there is one source of truth.
const code = [
  grab('const NEWSPAPERS = [', '\n    ];'),
  grab('const PUBLICATION_IDENTITIES = {', '\n    };'),
  grab('const SERVICES = [', '\n    ];'),
  grab('const NEWSPAPER_SLUGS = {', '};'),
  grab('/*ROUTE_META_START*/', '/*ROUTE_META_END*/'),
  'return { NEWSPAPERS, SERVICES, NEWSPAPER_SLUGS, getRouteMeta };'
].join('\n');
const { NEWSPAPERS, SERVICES, NEWSPAPER_SLUGS, getRouteMeta } = new Function(code)();

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugOf = (np) => NEWSPAPER_SLUGS[np.id] || np.id;
const urlOf = (route) => `${SITE_ORIGIN}/${route ? `${route}/` : ''}`;

const routes = [
  '',
  'newspapers',
  ...NEWSPAPERS.map((np) => `newspapers/${slugOf(np)}`),
  'services',
  ...SERVICES.map((s) => `services/${s.id}`),
  'about',
  'contact'
];

function staticBlock(route) {
  const meta = getRouteMeta(route);
  const [section, slug] = route.split('/');
  const links = (items) => `<ul>${items.map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`).join('')}</ul>`;
  const parts = [`<h1>${esc(meta.heading)}</h1>`];
  if (meta.image) parts.push(`<p><img src="${esc(meta.image)}" alt="${esc(meta.imageAlt || '')}" style="max-width:320px;height:auto"></p>`);
  (meta.body || []).filter(Boolean).forEach((p) => parts.push(`<p>${esc(p)}</p>`));
  if (section === 'newspapers' && slug) {
    const np = NEWSPAPERS.find((n) => slugOf(n) === slug);
    parts.push(`<p>Advertisement types: ${esc(np.categories.join(', '))}. Editions: ${esc(np.editions.join('; '))}.</p>`);
  }
  if (!slug) {
    parts.push('<h2>Newspapers</h2>', links(NEWSPAPERS.map((np) => [`/newspapers/${slugOf(np)}/`, `${np.title} — ${np.subtitle}`])));
    parts.push('<h2>Advertising services</h2>', links(SERVICES.map((s) => [`/services/${s.id}/`, s.title])));
  }
  parts.push(
    '<h2>Enquiries</h2>',
    '<p>Call or WhatsApp <a href="tel:+919911099392">+91 99110 99392</a> · <a href="https://wa.me/919911099392">WhatsApp</a> · <a href="mailto:dhruvadvertising78@gmail.com">dhruvadvertising78@gmail.com</a></p>',
    '<p>Dhruv Advertising, 264-A/12, New Railway Road, Jawahar Nagar, Sector 12, Gurugram, Haryana 122001, India.</p>',
    '<p>Rates are quoted on enquiry. An enquiry is not a confirmed booking.</p>',
    `<p><a href="/">Home</a> · <a href="/newspapers/">Newspapers</a> · <a href="/services/">Services</a> · <a href="/about/">About</a> · <a href="/contact/">Contact</a></p>`
  );
  return `<!--STATIC_FALLBACK_START-->\n  <noscript>\n    <div style="max-width:720px;margin:0 auto;padding:24px;font-family:Georgia,serif;line-height:1.5;position:relative;z-index:99;background:#FFF9EF;color:#3A3550">\n      ${parts.join('\n      ')}\n    </div>\n  </noscript>\n  <!--STATIC_FALLBACK_END-->`;
}

function render(route, { notFound = false, withBase = true } = {}) {
  const meta = getRouteMeta(route);
  const url = urlOf(route);
  let html = src;
  const swap = (re, value) => {
    if (!re.test(html)) throw new Error(`index.html is missing a tag matched by ${re}`);
    html = html.replace(re, value);
  };
  swap(/<title>[\s\S]*?<\/title>/, `<title>${esc(meta.title)}</title>`);
  swap(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(meta.description)}" />`);
  swap(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`);
  swap(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(meta.title)}" />`);
  swap(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(meta.description)}" />`);
  swap(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`);
  swap(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(meta.title)}" />`);
  swap(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(meta.description)}" />`);
  swap(/<!--STATIC_FALLBACK_START-->[\s\S]*?<!--STATIC_FALLBACK_END-->/, staticBlock(route));
  if (withBase) {
    swap(/<meta charset="UTF-8" \/>/, `<meta charset="UTF-8" />\n  <base href="/" />${notFound ? '\n  <meta name="robots" content="noindex" />' : ''}`);
  }
  return html;
}

function write(rel, content) {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// The home page keeps its own file; only its no-JavaScript block is refreshed.
fs.writeFileSync(path.join(ROOT, 'index.html'), render('', { withBase: false }));

routes.filter(Boolean).forEach((route) => write(`${route}/index.html`, render(route)));
write('404.html', render('', { notFound: true }));

const today = new Date().toISOString().slice(0, 10);
write('sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  routes.map((r) => `  <url><loc>${urlOf(r)}</loc><lastmod>${today}</lastmod></url>`).join('\n') +
  `\n</urlset>\n`);
write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);

console.log(`Built ${routes.length - 1} pages, 404.html, sitemap.xml and robots.txt from index.html`);
