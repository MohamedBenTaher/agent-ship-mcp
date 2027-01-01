import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';
import hljs from 'highlight.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const siteDir = here;
const outDir = path.join(siteDir, 'dist');
const repoUrl = 'https://github.com/MohamedBenTaher/agent-ship-mcp';
const version = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;

const GROUPS = [
  {
    title: 'Start here',
    items: [
      { file: 'README.md', slug: 'overview', label: 'Overview', desc: 'Quick start, pipeline, repo map' },
      { file: 'docs/V1_STATUS.md', slug: 'v1-status', label: 'What ships today', desc: 'Implemented surface and live-submit gate' },
      { file: 'docs/SPEC.md', slug: 'spec', label: 'Product spec', desc: 'The contract behind every tool' },
      { file: 'docs/CAPTURES.md', slug: 'captures', label: 'Captures and HTML panels', desc: 'Capture providers, panelHtmlPath, safe areas' },
      { file: 'docs/CUSTOM-RESOURCES.md', slug: 'custom-resources', label: 'Custom assets and copy', desc: 'customAssets, metadata overrides, privacy policy' },
    ],
  },
  {
    title: 'Design and rendering',
    items: [
      { file: 'docs/DESIGN-DIRECTION.md', slug: 'design-direction', label: 'Design direction', desc: 'Category presets, taste rules, art direction' },
      { file: 'docs/DESIGN-INTEGRATIONS.md', slug: 'design-integrations', label: 'Design editor integrations', desc: 'Token bridges, variant boards, Doop/Paper/OpenPencil' },
      { file: 'docs/CATEGORY-REFERENCES.md', slug: 'category-references', label: 'Category references', desc: 'Reference-led previews per category' },
      { file: 'docs/STORE_DIFFERENCES.md', slug: 'store-differences', label: 'Apple vs Google', desc: 'Asset slots, metadata, privacy differences' },
      { file: 'docs/TECHNICAL_RECOMMENDATIONS.md', slug: 'technical-recommendations', label: 'Technical architecture', desc: 'Stack, renderer, data model, milestones' },
    ],
  },
  {
    title: 'Guides and evidence',
    items: [
      { file: 'docs/CORPUS.md', slug: 'corpus', label: 'Corpus', desc: 'Documented rejection causes and false blockers' },
      { file: 'docs/VERIFICATION.md', slug: 'verification', label: 'Verification plan', desc: 'Evidence tiers and beta caveats' },
      { file: 'docs/GAPS.md', slug: 'gaps', label: 'Gaps and known limits', desc: 'What is missing or untested' },
      { file: 'docs/ROADMAP.md', slug: 'roadmap', label: 'Roadmap', desc: 'Milestones and what comes next' },
      { file: 'GLOSSARY.md', slug: 'glossary', label: 'Glossary', desc: 'Vocabulary for packets, review gate, verification' },
      { file: 'DECISIONS.md', slug: 'decisions', label: 'Decisions', desc: 'Decisions that should not be relitigated' },
      { file: 'docs/adr/0001-pre-submit-verification-layer.md', slug: 'adr-0001', label: 'ADR 0001: verification layer', desc: 'Pre-submit verification decision' },
      { file: 'LICENSE', slug: 'license', label: 'License (MIT)', desc: 'MIT license text' },
    ],
  },
  {
    title: 'Launch and release',
    items: [
      { file: 'docs/SHIPPING-PLAN.md', slug: 'shipping-plan', label: 'Shipping plan', desc: '0.6.1 release sequence, status, rollback' },
      { file: 'docs/PUBLISHING.md', slug: 'publishing', label: 'Publishing checklist', desc: 'Reusable 0.x publish checklist' },
      { file: 'docs/LAUNCH-PACK.md', slug: 'launch-pack', label: 'Launch pack', desc: 'HN, X, Reddit, Product Hunt drafts' },
      { file: 'docs/ANNOUNCEMENT.md', slug: 'announcement', label: 'Announcement plan', desc: 'Launch sequencing and positioning' },
      { file: 'docs/HASHNODE-ARTICLE.md', slug: 'hashnode-article', label: 'Hashnode article', desc: 'Renderer switch write-up' },
    ],
  },
];

const allDocs = GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, group: group.title })));
const docByFile = new Map(allDocs.map((item) => [item.file, item]));

function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, '')
    .replace(/[^p{L}p{N}\s_-]/gu, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function stripInline(text) {
  return text
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveTarget(raw, sourceRel, kind) {
  if (!raw) return raw;
  if (/^(https?:|mailto:|tel:|data:|#)/i.test(raw)) return raw;
  const [rawPath, ...hashParts] = raw.split('#');
  const hash = hashParts.length ? '#' + hashParts.join('#') : '';
  let decoded = rawPath;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    decoded = rawPath;
  }
  const sourceDir = path.posix.dirname(sourceRel);
  const candidates = [];
  if (decoded.startsWith('/')) {
    candidates.push(path.posix.normalize(decoded.slice(1)));
  } else {
    candidates.push(path.posix.normalize(path.posix.join(sourceDir, decoded)));
    candidates.push(path.posix.normalize(decoded));
  }
  const repoRel = candidates.find((candidate) => !candidate.startsWith('..') && existsSync(path.join(root, candidate))) ?? candidates[0];
  if (!repoRel) return raw;

  if (repoRel.startsWith('docs/assets/')) {
    return '../assets/' + repoRel.slice('docs/assets/'.length) + hash;
  }
  const mapped = docByFile.get(repoRel);
  if (mapped) {
    return mapped.slug + '.html' + hash;
  }
  const absolute = path.join(root, repoRel);
  if (existsSync(absolute)) {
    const isDir = existsSync(absolute) && !path.extname(absolute);
    const base = isDir ? repoUrl + '/tree/main/' : repoUrl + '/blob/main/';
    return base + repoRel.split(path.sep).join('/') + hash;
  }
  if (kind === 'image') {
    return repoUrl + '/raw/main/' + repoRel;
  }
  return repoUrl + '/blob/main/' + repoRel + hash;
}

function makeRenderer() {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    highlight(code, lang) {
      let highlighted;
      if (lang && hljs.getLanguage(lang)) {
        try {
          highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
        } catch {
          highlighted = undefined;
        }
      }
      return highlighted ?? md.utils.escapeHtml(code);
    },
  });

  md.core.ruler.push('agentship_urls_and_headings', (state) => {
    const env = state.env;
    env.toc = [];
    env.sections = [];
    env.pageTitle = '';
    const sourceRel = env.sourceRel;
    const usedIds = new Map();

    for (let i = 0; i < state.tokens.length; i += 1) {
      const token = state.tokens[i];
      if (token.type === 'inline' && Array.isArray(token.children)) {
        for (const child of token.children) {
          if (child.type === 'link_open') {
            const href = child.attrGet('href');
            if (href) {
              const next = resolveTarget(href, sourceRel, 'link');
              child.attrSet('href', next);
              if (/^https?:/i.test(next)) {
                child.attrSet('target', '_blank');
                child.attrSet('rel', 'noopener noreferrer');
              }
            }
          }
          if (child.type === 'image') {
            const src = child.attrGet('src');
            if (src) child.attrSet('src', resolveTarget(src, sourceRel, 'image'));
            child.attrSet('loading', 'lazy');
            child.attrSet('decoding', 'async');
          }
        }
      }
      if (token.type === 'heading_open') {
        const inline = state.tokens[i + 1];
        const rawText = inline && inline.type === 'inline' ? inline.children.map((child) => child.content ?? '').join('') : '';
        const text = stripInline(rawText);
        if (token.tag === 'h1') {
          env.pageTitle = text;
        }
        if (['h2', 'h3', 'h4'].includes(token.tag)) {
          let id = slugifyHeading(text) || 'section';
          const count = usedIds.get(id) ?? 0;
          usedIds.set(id, count + 1);
          if (count > 0) id = id + '-' + count;
          token.attrSet('id', id);
          if (token.tag === 'h2' || token.tag === 'h3') {
            env.toc.push({ id, text, level: Number(token.tag.slice(1)) });
          }
          if (token.tag === 'h2' || token.tag === 'h3') {
            env.sections.push({ section: text, id, textParts: [] });
          }
        }
      }
      if (token.type === 'inline' && env.sections.length > 0) {
        const previous = state.tokens[i - 1];
        if (!previous || previous.type !== 'heading_open') {
          env.sections.at(-1).textParts.push(token.content);
        }
      }
    }
  });

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
    const lang = (info.split(/\s+/g)[0] || 'text').toLowerCase();
    const codeHtml = md.options.highlight ? md.options.highlight(token.content, lang) : md.utils.escapeHtml(token.content);
    const displayLang = lang === 'text' ? 'text' : lang;
    return (
      '<div class="code-block" data-lang="' + escapeHtml(displayLang) + '">' +
      '<div class="code-bar"><span class="code-lang">' + escapeHtml(displayLang) + '</span>' +
      '<button class="copy-code" type="button">Copy</button></div>' +
      '<pre><code class="hljs language-' + escapeHtml(displayLang) + '">' + codeHtml + '</code></pre>' +
      '</div>\n'
    );
  };

  return md;
}

const md = makeRenderer();

function renderMarkdown(source, sourceRel) {
  const env = { sourceRel };
  const html = md.render(source, env);
  return { html, title: env.pageTitle, toc: env.toc, sections: env.sections };
}

function logoSvg(size = 32) {
  return (
    '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
    '<defs><linearGradient id="as-head-grad" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#ff7a3d"/><stop offset="1" stop-color="#e8431a"/>' +
    '</linearGradient></defs>' +
    '<rect width="64" height="64" rx="16" fill="url(#as-head-grad)"/>' +
    '<path d="M33 12 L33 41 L16 41 Z" fill="#fff"/>' +
    '<path d="M36 18 L49 41 L36 41 Z" fill="#fff" fill-opacity="0.72"/>' +
    '<path d="M12 45 H52 L46 52 H18 Z" fill="#1b1410"/>' +
    '<circle cx="50" cy="14" r="3" fill="#fff"/>' +
    '<circle cx="42" cy="9" r="2" fill="#fff" fill-opacity="0.7"/>' +
    '</svg>'
  );
}

function navForPage(activeSlug, prefix = '') {
  const groups = GROUPS.map((group) => {
    const links = group.items
      .map((item) => {
        const active = item.slug === activeSlug ? ' aria-current="page"' : '';
        return '<li><a href="' + prefix + item.slug + '.html"' + active + '>' + escapeHtml(item.label) + '</a></li>';
      })
      .join('');
    return '<section class="nav-group"><h2 class="nav-title">' + escapeHtml(group.title) + '</h2><ul class="nav-list">' + links + '</ul></section>';
  }).join('');
  return groups;
}

function headerHtml({ prefix, docs = false, active = '' }) {
  const docsActive = docs && active === 'docs' ? ' class="is-active"' : '';
  return (
    '<header class="site-header">' +
    '<div class="header-inner">' +
    '<a class="brand" href="' + prefix + 'index.html" aria-label="AgentShip MCP home">' +
    logoSvg(34) +
    '<span class="brand-name">AgentShip</span>' +
    '<span class="brand-tag">MCP</span>' +
    '</a>' +
    '<nav class="site-nav" aria-label="Main">' +
    '<a href="' + prefix + 'index.html#pipeline">How it works</a>' +
    '<a href="' + prefix + 'index.html#renderer">Renderer</a>' +
    '<a href="' + prefix + 'docs/index.html"' + docsActive + '>Docs</a>' +
    '</nav>' +
    '<div class="header-actions">' +
    (docs
      ? '<button class="search-trigger" type="button" command="show-modal" commandfor="search-dialog" aria-label="Search documentation">' +
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<span>Search</span><kbd>⌘K</kbd></button>'
      : '') +
    '<a class="header-link" href="' + repoUrl + '" target="_blank" rel="noopener noreferrer">GitHub <span aria-hidden="true">↗</span></a>' +
    '<a class="header-npm" href="https://www.npmjs.com/package/agentship-mcp" target="_blank" rel="noopener noreferrer">npm <span class="mono">v' + version + '</span></a>' +
    '</div>' +
    '<details class="mobile-menu">' +
    '<summary aria-label="Open menu">Menu</summary>' +
    '<div class="mobile-menu-panel">' +
    '<a href="' + prefix + 'index.html#pipeline">How it works</a>' +
    '<a href="' + prefix + 'index.html#renderer">Renderer</a>' +
    '<a href="' + prefix + 'docs/index.html">Docs</a>' +
    '<a href="' + repoUrl + '" target="_blank" rel="noopener noreferrer">GitHub ↗</a>' +
    '<a href="https://www.npmjs.com/package/agentship-mcp" target="_blank" rel="noopener noreferrer">npm v' + version + '</a>' +
    '</div>' +
    '</details>' +
    '</div>' +
    '</header>'
  );
}

function footerHtml({ prefix = '' } = {}) {
  return (
    '<footer class="site-footer">' +
    '<div class="footer-inner">' +
    '<div class="footer-brand">' +
    '<a class="brand" href="' + prefix + 'index.html">' + logoSvg(28) + '<span class="brand-name">AgentShip</span><span class="brand-tag">MCP</span></a>' +
    '<p>Store submission prep for React Native and Flutter apps. Runs locally. Free, MIT.</p>' +
    '</div>' +
    '<div class="footer-cols">' +
    '<div><h2>Product</h2><ul>' +
    '<li><a href="' + prefix + 'index.html#pipeline">How it works</a></li>' +
    '<li><a href="' + prefix + 'index.html#renderer">Renderer</a></li>' +
    '<li><a href="' + prefix + 'index.html#tools">Tool ledger</a></li>' +
    '<li><a href="' + prefix + 'docs/index.html">Documentation</a></li>' +
    '</ul></div>' +
    '<div><h2>Project</h2><ul>' +
    '<li><a href="' + repoUrl + '" target="_blank" rel="noopener noreferrer">GitHub</a></li>' +
    '<li><a href="https://www.npmjs.com/package/agentship-mcp" target="_blank" rel="noopener noreferrer">npm package</a></li>' +
    '<li><a href="' + repoUrl + '/releases/tag/v' + version + '" target="_blank" rel="noopener noreferrer">Release v' + version + '</a></li>' +
    '<li><a href="' + repoUrl + '/issues" target="_blank" rel="noopener noreferrer">Issues</a></li>' +
    '</ul></div>' +
    '<div><h2>Docs</h2><ul>' +
    '<li><a href="' + prefix + 'docs/overview.html">Overview</a></li>' +
    '<li><a href="' + prefix + 'docs/spec.html">Product spec</a></li>' +
    '<li><a href="' + prefix + 'docs/captures.html">Captures and panels</a></li>' +
    '<li><a href="' + prefix + 'docs/verification.html">Verification plan</a></li>' +
    '</ul></div>' +
    '</div>' +
    '</div>' +
    '<div class="footer-bottom">' +
    '<span>AgentShip MCP ' + version + '</span>' +
    '<span>MIT license</span>' +
    '<span>No account, no hosted queue.</span>' +
    '</div>' +
    '</footer>'
  );
}

function headHtml({ title, description, prefix, image, type = 'website' }) {
  return (
    '<!doctype html>\n<html lang="en">\n<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + escapeHtml(title) + '</title>\n' +
    '<meta name="description" content="' + escapeHtml(description) + '">\n' +
    '<meta name="theme-color" content="#f3efe2">\n' +
    '<meta property="og:type" content="' + type + '">\n' +
    '<meta property="og:title" content="' + escapeHtml(title) + '">\n' +
    '<meta property="og:description" content="' + escapeHtml(description) + '">\n' +
    '<meta property="og:image" content="' + image + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<link rel="icon" href="' + prefix + 'assets/favicon.svg" type="image/svg+xml">\n' +
    '<link rel="stylesheet" href="' + prefix + 'assets/css/site.css">\n' +
    '</head>\n'
  );
}

function searchDialogHtml() {
  return (
    '<dialog id="search-dialog" class="search-dialog" closedby="any" aria-labelledby="search-title">' +
    '<div class="search-inner">' +
    '<div class="search-head"><h1 id="search-title">Search docs</h1>' +
    '<form method="dialog"><button class="search-close" type="submit">Close</button></form></div>' +
    '<label class="sr-only" for="search-input">Search documentation</label>' +
    '<input id="search-input" class="search-input" type="search" placeholder="Search the docs" autocomplete="off" autofocus>' +
    '<p class="search-hint"><kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close</p>' +
    '<ul class="search-results" id="search-results" aria-live="polite"></ul>' +
    '</div>' +
    '</dialog>'
  );
}

function docsPage({ doc, html, title, toc, prev, next, isHome = false, body = null, sourceFile = null }) {
  const pageTitle = title || doc.label || 'Docs';
  const description = doc.desc || 'AgentShip MCP documentation.';
  const tocItems = (toc || [])
    .map((item) => '<li class="toc-level-' + item.level + '"><a href="#' + item.id + '">' + escapeHtml(item.text) + '</a></li>')
    .join('');
  const tocHtml = toc && toc.length > 0 ? '<aside class="docs-toc" aria-label="On this page"><h2 class="toc-title">On this page</h2><ul>' + tocItems + '</ul></aside>' : '';
  const pager = prev || next
    ? '<nav class="docs-pager" aria-label="Previous and next docs">' +
      (prev ? '<a class="pager-prev" href="' + prev.slug + '.html"><span>Previous</span><strong>' + escapeHtml(prev.label) + '</strong></a>' : '<span></span>') +
      (next ? '<a class="pager-next" href="' + next.slug + '.html"><span>Next</span><strong>' + escapeHtml(next.label) + '</strong></a>' : '') +
      '</nav>'
    : '';
  const mobileNav = '<details class="mobile-docs-nav"><summary>Browse docs</summary><nav aria-label="Documentation sections">' + navForPage(isHome ? 'docs' : doc.slug) + '</nav></details>';
  const editLink = sourceFile
    ? '<a class="edit-link" href="' + repoUrl + '/blob/main/' + sourceFile + '" target="_blank" rel="noopener noreferrer">Edit this page on GitHub ↗</a>'
    : '';
  const bodyHtml = body ?? '<article class="prose">' + html + '</article><div class="docs-after">' + editLink + pager + '</div>';
  return (
    headHtml({ title: pageTitle + ' · AgentShip MCP docs', description, prefix: '../', image: 'https://raw.githubusercontent.com/MohamedBenTaher/agent-ship-mcp/main/docs/assets/social-preview-1200x630.png' }) +
    '<body class="docs-page" data-page="docs">' +
    '<a class="skip-link" href="#content">Skip to content</a>' +
    headerHtml({ prefix: '../', docs: true, active: isHome ? 'docs' : doc.slug }) +
    '<div class="docs-shell">' +
    '<aside class="docs-sidebar" aria-label="Documentation">' +
    '<a class="sidebar-home' + (isHome ? ' is-active' : '') + '" href="index.html">Docs home</a>' +
    navForPage(isHome ? 'docs' : doc.slug) +
    '</aside>' +
    '<main id="content" class="docs-content">' +
    mobileNav +
    '<div class="docs-grid' + (tocItems ? ' has-toc' : '') + '">' +
    '<div class="docs-article">' +
    bodyHtml +
    '</div>' +
    tocHtml +
    '</div>' +
    '</main>' +
    '</div>' +
    searchDialogHtml() +
    '<script src="../assets/search-index.js"></script>' +
    '<script src="../assets/js/site.js" defer></script>' +
    footerHtml({ prefix: '../' }) +
    '</body>\n</html>\n'
  );
}

function docsHomePage() {
  const cards = GROUPS.map((group) => {
    const items = group.items
      .map((item) => '<li><a href="' + item.slug + '.html"><span class="doc-card-title">' + escapeHtml(item.label) + '</span><span class="doc-card-desc">' + escapeHtml(item.desc) + '</span></a></li>')
      .join('');
    return '<section class="docs-home-group"><h2>' + escapeHtml(group.title) + '</h2><ul>' + items + '</ul></section>';
  }).join('');
  const body =
    '<div class="docs-home">' +
    '<p class="eyebrow">Documentation · v' + version + '</p>' +
    '<h1>The whole contract, in one place.</h1>' +
    '<p class="lead">AgentShip MCP is a local stdio server for React Native and Flutter store submission. These pages are the same Markdown files that live in the repo: spec, capture and panel contract, renderer notes, verification, and release plans.</p>' +
    '<div class="docs-home-actions">' +
    '<a class="button button-primary" href="overview.html">Start with the overview</a>' +
    '<a class="button button-quiet" href="captures.html">Read the panel contract</a>' +
    '</div>' +
    '<div class="code-block docs-home-code" data-lang="bash"><div class="code-bar"><span class="code-lang">bash</span><button class="copy-code" type="button">Copy</button></div><pre><code class="hljs language-bash">npm i -g agentship-mcp\nclaude mcp add agentship -- npx -y agentship-mcp</code></pre></div>' +
    '<div class="docs-home-groups">' + cards + '</div>' +
    '</div>';
  return docsPage({
    doc: { slug: 'docs', label: 'Docs' },
    body,
    isHome: true,
    toc: [],
    title: 'Documentation',
    description: 'AgentShip MCP documentation: quick start, spec, capture and HTML panel contract, renderer, verification and release plans.',
  });
}

function copyStatic() {
  const index = readFileSync(path.join(siteDir, 'index.html'), 'utf8');
  writeFileSync(path.join(outDir, 'index.html'), index);
  cpSync(path.join(siteDir, 'assets'), path.join(outDir, 'assets'), { recursive: true });
  const docsAssets = path.join(root, 'docs', 'assets');
  cpSync(docsAssets, path.join(outDir, 'assets'), { recursive: true });
}

function write404() {
  const html =
    headHtml({ title: 'Page not found · AgentShip MCP', description: 'That page is not here.', prefix: '', image: 'https://raw.githubusercontent.com/MohamedBenTaher/agent-ship-mcp/main/docs/assets/social-preview-1200x630.png' }) +
    '<body class="not-found-page">' +
    '<a class="skip-link" href="#content">Skip to content</a>' +
    headerHtml({ prefix: '' }) +
    '<main id="content" class="not-found"><p class="eyebrow">404 · missing page</p><h1>This page did not make the packet.</h1><p class="lead">The link may be old, or the page moved. Start from the landing page or the docs index.</p><div class="hero-actions"><a class="button button-primary" href="index.html">Home</a><a class="button button-quiet" href="docs/index.html">Docs</a></div></main>' +
    footerHtml({ prefix: '' }) +
    '</body>\n</html>\n';
  writeFileSync(path.join(outDir, '404.html'), html);
}

function main() {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  copyStatic();
  mkdirSync(path.join(outDir, 'docs'), { recursive: true });

  const searchIndex = [];
  allDocs.forEach((doc, index) => {
    const source = readFileSync(path.join(root, doc.file), 'utf8');
    const prev = allDocs[index - 1];
    const next = allDocs[index + 1];
    if (doc.slug === 'license') {
      const html = '<pre class="license-text">' + escapeHtml(source) + '</pre>';
      const page = docsPage({
        doc,
        html,
        title: 'License',
        toc: [],
        prev,
        next,
        sourceFile: doc.file,
      });
      writeFileSync(path.join(outDir, 'docs', doc.slug + '.html'), page);
      searchIndex.push({ title: 'License', url: 'license.html', section: 'MIT license', text: stripInline(source).slice(0, 1000) });
      return;
    }
    const rendered = renderMarkdown(source, doc.file);
    const page = docsPage({
      doc,
      html: rendered.html,
      title: rendered.title || doc.label,
      toc: rendered.toc,
      prev,
      next,
      sourceFile: doc.file,
    });
    writeFileSync(path.join(outDir, 'docs', doc.slug + '.html'), page);
    const pageTitle = rendered.title || doc.label;
    for (const section of rendered.sections) {
      const text = stripInline(section.textParts.join(' ')).slice(0, 1800);
      if (!text && section.section.toLowerCase() !== '') continue;
      searchIndex.push({
        title: pageTitle,
        section: section.section,
        url: doc.slug + '.html#' + section.id,
        text,
      });
    }
    if (rendered.sections.length === 0) {
      searchIndex.push({ title: pageTitle, url: doc.slug + '.html', section: '', text: stripInline(source).slice(0, 1200) });
    }
  });

  writeFileSync(path.join(outDir, 'docs', 'index.html'), docsHomePage());
  writeFileSync(path.join(outDir, 'assets', 'search-index.js'), 'window.AGENTSHIP_SEARCH=' + JSON.stringify(searchIndex) + ';\n');
  write404();

  const pages = allDocs.length + 1;
  console.log('Built site: ' + pages + ' docs pages + landing, ' + searchIndex.length + ' search sections');
}

main();
