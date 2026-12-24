// Converts the MatSciEng study-site repos into an Obsidian vault.
const fs = require('fs'), vm = require('vm'), path = require('path');
const TurndownService = require('turndown');
const { gfm } = require('turndown-plugin-gfm');

const SRC = process.env.SRC || '/tmp/site-src';
const OUT = process.env.OUT || '/home/claude/vault/MatSciEng';
const SITE = 'https://ayquresh23.github.io';
const SPLIT_AT = 2500;

const MODULES = [
  { slug: 'eg182', code: 'EG182', name: 'Manufacturing Technology 1', year: 1, color: '#e05c00' },
  { slug: 'eg184', code: 'EG184', name: 'Mechanical Properties of Materials', year: 1, color: '#3b82e8' },
  { slug: 'ega110', code: 'EGA110', name: 'Analytical and Instrumental Chemistry', year: 1, color: '#2fa15c' },
  { slug: 'eg2004', code: 'EG2004', name: 'AI, Machine Learning and Data Analysis', year: 2, color: '#d89800' },
  { slug: 'eg2036', code: 'EG2036', name: 'Order in Materials', year: 2, color: '#8855f5' },
  { slug: 'eg2038', code: 'EG2038', name: 'Microstructure Evolution and Control in Metallic Materials', year: 2, color: '#e03f78' },
];

// ---------- helpers ----------
const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', emDelimiter: '*', codeBlockStyle: 'fenced' });
td.use(gfm);
td.remove(['script', 'style', 'button', 'iframe']);
td.addRule('svg', { filter: n => n.nodeName === 'SVG', replacement: () => '' });
td.addRule('sub', { filter: 'sub', replacement: c => '<sub>' + c + '</sub>' });
td.addRule('sup', { filter: 'sup', replacement: c => '<sup>' + c + '</sup>' });
td.addRule('tagspan', {
  filter: n => n.nodeName === 'SPAN' && /\btag\b/.test(n.getAttribute('class') || ''),
  replacement: c => ' `' + c.trim() + '` ',
});
td.addRule('varsym', {
  filter: n => n.nodeName === 'SPAN' && /formula-var-symbol/.test(n.getAttribute('class') || ''),
  replacement: c => '; **' + c.trim() + '** ',
});
const md = html => (html ? td.turndown(String(html)).replace(/\n{3,}/g, '\n\n').trim() : '');
const inline = html => md(html).replace(/\n+/g, ' ').trim();
const safe = s => s.replace(/[\\/:*?"<>|#^\[\]]/g, ' ').replace(/\s*\/\s*/g, ' or ').replace(/\s+/g, ' ').trim();
const callout = (kind, title, body, fold = '') => {
  const lines = [`> [!${kind}]${fold} ${title}`.trimEnd()];
  for (const l of (body || '').split('\n')) lines.push(l ? '> ' + l : '>');
  return lines.join('\n');
};
// ---------- polish: house style and readability ----------
const KNOWN_TAGS = new Set(['sub', 'sup', 'br']);
function splitLong(par, max = 110) {
  const words = par.split(/\s+/);
  if (words.length <= max || /^\s*([-*>|#]|\d+\.|!\[\[|\$\$)/.test(par)) return par;
  const sents = par.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) || [par];
  if (sents.length < 2) return par;
  const half = words.length / 2; let acc = 0, cut = 1;
  for (let i = 0; i < sents.length; i++) { acc += sents[i].split(/\s+/).filter(Boolean).length; if (acc >= half) { cut = Math.max(1, i + 1); break; } }
  if (cut >= sents.length) cut = sents.length - 1;
  return splitLong(sents.slice(0, cut).join('').trim(), max) + '\n\n' + splitLong(sents.slice(cut).join('').trim(), max);
}
function polish(text) {
  const prot = [];
  const P = x => { prot.push(x); return `\u0001${prot.length - 1}\u0001`; };
  // inline maths written as \( ... \) on the site (escaped by the converter) -> $...$
  text = text.replace(/\\\\\(([\s\S]*?)\\\\\)/g, (m, inner) => '$' + inner.replace(/\\([\[\]_*#`|<>()!.-])/g, '$1').replace(/\\\\/g, '\\').trim() + '$');
  text = text.replace(/\$[^$\n]+\$/g, x => `\u0002${x}\u0002`);
  let t = text.replace(/\u0002(\$[^$\n]+\$)\u0002/g, (m, x) => P(x)).replace(/\$\$[\s\S]*?\$\$/g, P).replace(/```[\s\S]*?```/g, P).replace(/!?\[\[[^\]]*\]\]/g, P).replace(/\]\([^)]*\)/g, P);
  // em dashes: labels and headings get a colon, the rest commas
  t = t.replace(/^(#{1,6} .*|> \[![^\n]*)$/gm, l => l.replace(/\s*—\s*/g, ': '));
  t = t.replace(/(\*\*[^*\n]+\*\*)\s*—\s*/g, '$1: ');
  t = t.replace(/(^|\n)([^\n—]{1,40}?)\s+—\s+(?=[A-Z])/g, (m, a, b) => /[.!?]$/.test(b) ? m : `${a}${b}: `);
  t = t.replace(/\s*—\s*/g, ', ').replace(/,\s*,/g, ',').replace(/:\s*,/g, ':');
  // stray escapes from conversion
  t = t.replace(/([\p{L}\p{N})])\\_/gu, '$1_').replace(/\\_(?=[\p{L}\p{N}])/gu, '_');
  // literal <uvw>-style notation that is not HTML
  t = t.replace(/<(\/?)([A-Za-z][A-Za-z0-9]*)([^>\n]*)>/g, (m, sl, tag, rest) => KNOWN_TAGS.has(tag.toLowerCase()) ? m : `\\<${sl}${tag}${rest}\\>`);
  // long paragraphs (plain text and inside callouts)
  t = t.split(/\n{2,}/).map(par => {
    if (/^> /.test(par)) {
      const lines = par.split('\n'); const head = /^> \[!/.test(lines[0]) ? lines.shift() : null;
      const inner = lines.map(l => l.replace(/^> ?/, '')).join('\n');
      const body = inner.split(/\n{2,}/).map(x => splitLong(x)).join('\n\n');
      return [head, ...body.split('\n').map(l => l ? '> ' + l : '>')].filter(x => x !== null).join('\n');
    }
    return splitLong(par);
  }).join('\n\n');
  for (let i = 0; i < 2; i++) t = t.replace(/\u0001(\d+)\u0001/g, (_, k) => prot[+k]);
  return t;
}
const write = (rel, text) => {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (p.endsWith('.md')) { const m = text.match(/^---\n[\s\S]*?\n---\n/); const fm = m ? m[0] : ''; text = fm + polish(text.slice(fm.length)); }
  fs.writeFileSync(p, text.replace(/\n{3,}/g, '\n\n').trim() + '\n');
};
const yamlStr = s => JSON.stringify(s);
const frontmatter = obj => {
  const out = ['---'];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v) && !v.length) continue;
    if (Array.isArray(v)) { out.push(`${k}:`); v.forEach(x => out.push(`  - ${yamlStr(x)}`)); }
    else out.push(`${k}: ${typeof v === 'string' ? yamlStr(v) : v}`);
  }
  out.push('---', '');
  return out.join('\n');
};

// SVG styling, so diagrams render standalone
const diagramCss = fs.readFileSync(`${SRC}/eg2036/css/diagrams.css`, 'utf8');
const rootVars = ':root,svg{--accent:#e05c00;--border:#2c2c36;--muted:#5e5e6c;--radius:10px;--surface:#1a1a20;--surface-2:#22222a;--text:#f0f0f5;--text-2:#90909c}';
// resolve CSS variables to literal values (some renderers ignore var())
const varMap = {};
for (const m of (rootVars + diagramCss).matchAll(/--([a-z0-9-]+)\s*:\s*([^;}]+)/g)) varMap[m[1]] = m[2].trim();
const resolveVars = css => { let prev; do { prev = css; css = css.replace(/var\(--([a-z0-9-]+)(?:,[^)]*)?\)/g, (x, k) => varMap[k] || x); } while (css !== prev); return css; };
const svgCss = resolveVars(diagramCss);
let svgCount = 0;

const stats = { modules: 0, topics: 0, svgs: 0, sims: 0, concepts: 0, links: 0, examples: 0, traps: 0 };

// ---------- blocks -> markdown ----------
function renderRaw(html, ctx) {
  const out = [];
  const h = String(html);
  // analogy boxes
  if (/class="analogy"/.test(h) && !/<section/.test(h)) {
    const text = (h.match(/class="analogy-text">([\s\S]*)<\/div>\s*<\/div>\s*$/) || h.match(/class="analogy-text">([\s\S]*?)<\/div>/) || [])[1] || h;
    const icon = ((h.match(/class="analogy-icon">([\s\S]*?)<\/(?:div|span)>/) || [])[1] || '').trim();
    return callout('tip', `${icon} Analogy`.trim(), md(text));
  }
  // diagrams: extract SVGs as attachments
  if (/<svg[\s>]/.test(h)) {
    const svgs = h.match(/<svg[\s\S]*?<\/svg>/g) || [];
    const caption = inline((h.match(/class="diagram-caption"[^>]*>([\s\S]*?)<\/(div|p|figcaption)>/) || [])[1] || '');
    for (const s of svgs) {
      svgCount++; stats.svgs++;
      const label = (s.match(/aria-label="([^"]+)"/) || [])[1] || `Diagram ${svgCount}`;
      const file = `${ctx.mod.code} ${safe(label).slice(0, 60)} ${svgCount}.svg`;
      let svg = s.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"').replace(/(<svg[^>]*?)\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"([^>]*?xmlns="http:\/\/www\.w3\.org\/2000\/svg")/, '$1$2');
      svg = resolveVars(svg).replace(/(<svg[^>]*>)/, `$1<style>${svgCss}</style>`);
      fs.mkdirSync(path.join(OUT, 'Attachments'), { recursive: true });
      fs.writeFileSync(path.join(OUT, 'Attachments', file), svg);
      out.push(`![[${file}]]`);
    }
    if (caption) out.push(`*${caption}*`);
    const rest = md(h.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<div class="diagram-caption"[\s\S]*?<\/div>/, ''));
    if (rest) out.push(rest);
    return out.join('\n\n');
  }
  // simulations: link to live widget
  if (/sim-embed/.test(h)) {
    stats.sims++;
    const src = (h.match(/data-src="([^"]+)"/) || [])[1];
    const title = (h.match(/title="([^"]+)"/) || [])[1] || 'Interactive simulation';
    const credit = inline((h.match(/class="sim-credit">([\s\S]*?)<\/div>/) || [])[1] || '');
    const guide = md(h.replace(/<div class="sim-embed">[\s\S]*?<\/iframe>[\s\S]*?<\/div>/, ''));
    const url = src ? `${SITE}/${ctx.mod.slug}/${src}` : `${SITE}/${ctx.mod.slug}/`;
    return callout('abstract', `Interactive: ${title}`, `[Open the simulation on the MatSciEng site](${url})${credit ? '\n\n' + credit : ''}${guide ? '\n\n' + guide : ''}`, '-');
  }
  // revision example sections etc.
  return md(h.replace(/<div class="example-label">([\s\S]*?)<\/div>/g, '<h4>$1</h4>'));
}

function renderBlock(b, ctx) {
  switch (b.type) {
    case 'toc': return '';
    case 'h2': return `## ${inline(b.text)}`;
    case 'h3': return `### ${inline(b.text)}`;
    case 'p': return md(b.text);
    case 'list': return b.items.map(i => `- ${inline(i)}`).join('\n');
    case 'conceptbox': {
      const kind = { note: 'note', warn: 'warning', warning: 'warning', key: 'important', tip: 'tip', danger: 'danger', exam: 'warning' }[b.variant] || 'info';
      return callout(kind, inline(b.title || ''), md(b.html));
    }
    case 'formulablock': {
      const parts = [];
      if (b.name) parts.push(`**${inline(b.name)}**`);
      for (const e of b.eqs || []) parts.push(`$$${e}$$`);
      if (b.vars && b.vars.length) parts.push(b.vars.map(v => `- **${inline(v.symbol)}**: ${inline(v.desc)}`).join('\n'));
      if (b.note) parts.push(md(b.note));
      return callout('formula', inline(b.name || 'Formula'), parts.slice(1).join('\n\n'));
    }
    case 'cardgrid': return (b.cards || []).map(c => `- **${inline(c.title)}**: ${inline(c.text)}`).join('\n');
    case 'example': {
      stats.examples++;
      const body = [];
      if (b.q) body.push(md(b.q));
      if (b.steps && b.steps.length) body.push(b.steps.map((s, i) => `${i + 1}. ${inline(s)}`).join('\n'));
      if (b.answer) body.push(`**Answer:** ${md(b.answer)}`);
      return callout('example', inline(b.label || 'Worked example'), body.join('\n\n'), '-');
    }
    case 'raw': return renderRaw(b.html, ctx);
    default: return b.html ? md(b.html) : (b.text ? md(b.text) : '');
  }
}
const renderBlocks = (blocks, ctx) => (blocks || []).map(b => renderBlock(b, ctx)).filter(Boolean).join('\n\n');

// ---------- load data ----------
function load(mod) {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(`${SRC}/${mod.slug}/js/content-data.js`, 'utf8'), ctx);
  const g = fs.readFileSync(`${SRC}/${mod.slug}/js/glossary-data.js`, 'utf8').replace(/^\s*const\s+(\w+)\s*=/m, 'window.$1=');
  vm.runInContext(g, ctx);
  return { C: ctx.window.SITE_CONTENT, cfg: ctx.window.SITE_CONFIG, G: ctx.window.glossaryData || {} };
}

// ---------- concepts (glossary) ----------
const STOP = new Set(['work','heat','system','component','event','parallel','parameter','pattern','blank','insert','core','gate','flash','charge','drag','chill','surrounding','strength','frequency','population','pole','matrix','cavity','facing','sizing','intercept','statistic','laser','mixing','shaping','slug','emission','absorption','indicator','filament','fibre','growth','composition','solvent','recovery','ordering','embryo','median', 'mean', 'mode', 'range', 'sample', 'error', 'phase', 'grain', 'stress', 'strain', 'load', 'die', 'mould', 'mold', 'tool', 'feed', 'speed', 'order', 'test', 'model', 'data', 'value', 'plane', 'cell']);
const SYN = Object.fromEntries(Object.entries({
  'Aging': 'Ageing', 'Strain hardening': 'Work hardening', 'Cold working': 'Cold work', 'Hall-Petch equation': 'Hall-Petch relationship',
  'Lamellar microstructure': 'Lamellar structure', 'Sample standard deviation': 'Standard deviation',
  'Power Law': "Norton's Law", 'Cubic close-packed': 'Face-centred cubic', 'Interstitial hole': 'Interstitial site',
  'FCC': 'Face-centred cubic', 'BCC': 'Body-centred cubic', 'HCP': 'Hexagonal close-packed', 'RSS': 'Ribbed smoked sheet',
}).map(([k, v]) => [k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(), v]));
const concepts = new Map(); // key -> {name, aliases:Set, entries:[{mod, topicNote, topicLabel, def}]}
const normKey = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function addConcept(rawName, def, mod, topicNote, topicLabel) {
  let name = rawName.trim(), aliases = [];
  if (/\s\/\s/.test(name)) { const parts = name.split(/\s\/\s/); name = parts[0]; aliases.push(...parts.slice(1)); }
  const m = name.match(/^(.*?)\s*\(([^)]*)\)\s*(.*)$/);
  if (m && m[1]) { name = (m[1] + ' ' + m[3]).trim(); aliases.push(m[2].trim()); }
  name = safe(name.replace(/\s+—.*$/, ''));
  if (!name || name.length < 2) return;
  if (SYN[normKey(name)]) { aliases.push(name); name = SYN[normKey(name)]; }
  const key = normKey(name);
  if (!concepts.has(key)) concepts.set(key, { name, aliases: new Set(), entries: [] });
  const c = concepts.get(key);
  aliases.forEach(a => a && a !== name && c.aliases.add(a));
  c.entries.push({ mod, topicNote, topicLabel, def: inline(def) });
}

// ---------- auto-link concept names in a note body ----------
// acronyms that mean different things in different modules: only link them inside the module that defines them
const LOCAL_ACRONYMS = new Set(['RSS']);
function buildMatchers() {
  const list = [];
  for (const c of concepts.values()) {
    const terms = [c.name, ...[...c.aliases].filter(a => /^[A-Z][A-Za-z0-9]{1,6}$/.test(a) && a.length >= 2)];
    for (const t of terms) {
      if (t.length < 4 && !/^[A-Z]{2,}$/.test(t)) continue;
      if (STOP.has(t.toLowerCase())) continue;
      const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = /^[A-Z]{2,}$/.test(t) ? new RegExp(`(?<![\\w\\[|])${esc}(?![\\w\\]])`) : new RegExp(`(?<![\\w\\[|])${esc}(?![\\w\\]])`, 'i');
      list.push({ c, t, re, local: LOCAL_ACRONYMS.has(t) || (!/\s/.test(t) && !/^[A-Z]{2,}/.test(t)) });
    }
  }
  return list.sort((a, b) => b.t.length - a.t.length);
}
function autolink(text, matchers, selfName, modCode) {
  // protect math, links, embeds, headings, callout titles, code
  const prot = [];
  const P = s => { prot.push(s); return `\u0000${prot.length - 1}\u0000`; };
  let t = text
    .replace(/\\\\\([\s\S]*?\\\\\)/g, P)
    .replace(/\$\$[\s\S]*?\$\$/g, P)
    .replace(/!?\[\[[^\]]*\]\]/g, P)
    .replace(/\[[^\]]*\]\([^)]*\)/g, P)
    .replace(/`[^`]*`/g, P)
    .replace(/^(#{1,6} .*|> \[![^\n]*)$/gm, P)
    .replace(/<[^>]+>/g, P);
  const used = new Set();
  for (const m of matchers) {
    if (used.has(m.c) || m.c.name === selfName) continue;
    if (m.local && !m.c.entries.some(e => e.mod.code === modCode)) continue;
    const r = t.match(m.re);
    if (!r) continue;
    used.add(m.c);
    const txt = r[0];
    const link = txt === m.c.name ? `[[${m.c.name}]]` : `[[${m.c.name}|${txt}]]`;
    t = t.slice(0, r.index) + P(link) + t.slice(r.index + txt.length);
    stats.links++;
  }
  return { text: t.replace(/\u0000(\d+)\u0000/g, (_, i) => prot[+i]).replace(/\u0000(\d+)\u0000/g, (_, i) => prot[+i]), used };
}

// ---------- pass 1: load everything, register concepts ----------
const data = [];
for (const mod of MODULES) {
  const { C, cfg, G } = load(mod);
  mod.folder = `Modules/${mod.code} ${safe(mod.name)}`;
  mod.mapNote = `${mod.code} Map`;
  mod.topics = C.topics.map((t, i) => {
    const id = t.id || `t${i + 1}`;
    const note = `${mod.code} T${i + 1} ${safe(t.title)}`;
    return { id, idx: i + 1, title: t.title, note, raw: t };
  });
  const byId = Object.fromEntries(mod.topics.map(t => [t.id, t]));
  for (const [key, grp] of Object.entries(G)) {
    let topic = byId[key];
    if (!topic) { const n = parseInt(String(key).replace(/\D/g, ''), 10); topic = mod.topics[n - 1]; }
    for (const [term, def] of grp.terms || []) addConcept(term, def, mod, topic ? topic.note : mod.mapNote, topic ? topic.title : grp.name);
  }
  data.push({ mod, C, cfg });
}
// drop bad aliases: single lowercase words, and aliases that are another concept's name
for (const c of concepts.values()) for (const a of [...c.aliases]) {
  const k = normKey(a);
  if ((/^[a-z][a-z-]*$/.test(a) && !/\s/.test(a) && a.length > 3 && !['hkl', 'uvw'].includes(a)) || (concepts.has(k) && concepts.get(k) !== c) || /^(AM|2D|combined)$/.test(a)) c.aliases.delete(a);
}
const matchers = buildMatchers();
const topicConcepts = new Map(); // topicNote -> Set(concept)

// ---------- pass 2: write module notes ----------
for (const { mod, C } of data) {
  stats.modules++;
  const ctx = { mod };
  const tagMod = `module/${mod.slug}`;
  for (const t of mod.topics) {
    stats.topics++;
    const body = renderBlocks(t.raw.sections, ctx);
    const prev = mod.topics[t.idx - 2], next = mod.topics[t.idx];
    const nav = `[[${mod.mapNote}|↑ ${mod.code} map]]${prev ? ` · [[${prev.note}|← ${prev.title}]]` : ''}${next ? ` · [[${next.note}|${next.title} →]]` : ''}`;
    const fmBase = { module: mod.code, topic: t.idx, title: t.title, source: `${SITE}/${mod.slug}/` };
    const subtitle = t.raw.subtitle ? '> ' + inline(t.raw.subtitle) + '\n\n' : '';
    const words = (body.match(/\w+/g) || []).length;
    if (words <= SPLIT_AT) {
      const { text, used } = autolink(body, matchers, null, mod.code);
      topicConcepts.set(t.note, used);
      write(`${mod.folder}/Topics/${t.note}.md`, frontmatter({ ...fmBase, tags: [tagMod, 'type/topic'] }) + `# ${t.title}\n\n${nav}\n\n${subtitle}${text}\n\n---\n${nav}\n`);
      continue;
    }
    // split by H2 into section notes of a readable size
    stats.splitTopics = (stats.splitTopics || 0) + 1;
    const chunks = body.split(/\n(?=## )/);
    let intro = chunks[0].startsWith('## ') ? '' : chunks.shift();
    const parts = [];
    for (const c of chunks) {
      const w = (c.match(/\w+/g) || []).length;
      const last = parts[parts.length - 1];
      if (last && (last.words < 500 || w < 250) && last.words + w < 1800) { last.text += '\n' + c; last.words += w; }
      else parts.push({ title: c.match(/^## (.*)/)[1], text: c, words: w });
    }
    const all = new Set();
    parts.forEach((pt, i) => {
      pt.note = `${mod.code} T${t.idx}.${i + 1} ${safe(pt.title.replace(/[?:]/g, '')).slice(0, 70)}`;
    });
    parts.forEach((pt, i) => {
      const { text, used } = autolink(pt.text.replace(/^## .*\n/, ''), matchers, null, mod.code);
      used.forEach(c => all.add(c));
      topicConcepts.set(pt.note, used);
      const pv = parts[i - 1], nx = parts[i + 1];
      const pnav = `[[${t.note}|↑ ${t.title}]]${pv ? ` · [[${pv.note}|← ${pv.title}]]` : ''}${nx ? ` · [[${nx.note}|${nx.title} →]]` : (next ? ` · [[${next.note}|Next topic: ${next.title} →]]` : '')}`;
      write(`${mod.folder}/Topics/${t.title.length ? safe(`${mod.code} T${t.idx} ${t.title}`) : t.note} sections/${pt.note}.md`,
        frontmatter({ ...fmBase, section: i + 1, tags: [tagMod, 'type/topic-section'] }) + `# ${pt.title}\n\n${pnav}\n\n${text}\n\n---\n${pnav}\n`);
    });
    topicConcepts.set(t.note, all);
    const introLinked = intro ? autolink(intro, matchers, null, mod.code).text + '\n\n' : '';
    const list = parts.map((pt, i) => `${i + 1}. [[${pt.note}|${pt.title}]]`).join('\n');
    write(`${mod.folder}/Topics/${t.note}.md`, frontmatter({ ...fmBase, tags: [tagMod, 'type/topic'] }) +
      `# ${t.title}\n\n${nav}\n\n${subtitle}${introLinked}This topic is long, so it is split into ${parts.length} sections. Work through them in order.\n\n## Sections\n\n${list}\n\n---\n${nav}\n`);
  }

  // formulas
  if (C.formulaSheet && C.formulaSheet.length) {
    const fsec = C.formulaSheet.map(s => `## ${inline(s.heading)}\n\n${renderBlocks(s.blocks, ctx)}`).join('\n\n');
    write(`${mod.folder}/${mod.code} Formulas.md`, frontmatter({ module: mod.code, tags: [tagMod, 'type/formulas'] }) +
      `# ${mod.code} Formula Sheet\n\n[[${mod.mapNote}|↑ ${mod.code} map]]\n\n${C.formulaSheetSubtitle ? '> ' + inline(C.formulaSheetSubtitle) + '\n\n' : ''}${fsec}`);
  }
  // traps as a self-test
  if (C.traps && C.traps.length) {
    const tsec = C.traps.map(s => `## ${inline(s.heading)}\n\n` + (s.items || []).map(it => { stats.traps++; return callout('question', inline(it.claim), md(it.truth), '-'); }).join('\n\n')).join('\n\n');
    write(`${mod.folder}/${mod.code} Exam Traps.md`, frontmatter({ module: mod.code, tags: [tagMod, 'type/self-test'] }) +
      `# ${mod.code} Exam Traps\n\n[[${mod.mapNote}|↑ ${mod.code} map]]\n\nEach box is a plausible-sounding claim. Decide true or false, then click to reveal.\n\n${tsec}`);
  }
  // extras (revision examples, cheat sheets)
  let extraNote = null;
  if (C.extraSections && C.extraSections.length) {
    const body = renderBlocks(C.extraSections, ctx).replace(/^# (.*)$/gm, '## $1');
    if (body.length > 200) {
      extraNote = `${mod.code} Revision and Extras`;
      write(`${mod.folder}/${extraNote}.md`, frontmatter({ module: mod.code, tags: [tagMod, 'type/revision'] }) +
        `# ${mod.code} Revision and Extras\n\n[[${mod.mapNote}|↑ ${mod.code} map]]\n\n${autolink(body, matchers, null, mod.code).text}`);
    }
  }
  mod.extraNote = extraNote;
  // module map (MOC)
  const topicList = mod.topics.map(t => `${t.idx}. [[${t.note}|${t.title}]]`).join('\n');
  write(`${mod.folder}/${mod.mapNote}.md`, frontmatter({ module: mod.code, year: mod.year, tags: [tagMod, 'type/map'] }) +
    `# ${mod.code} ${mod.name}\n\n[[Home|↑ Home]] · [Live site](${SITE}/${mod.slug}/)\n\n` +
    `> ${inline(C.home && C.home.subtitle || '')}\n\n## Topics\n\n${topicList}\n\n## Revision\n\n` +
    [`- [[${mod.code} Topic Map.canvas|Topic map (Canvas): how the topics build on each other]]`,
     C.formulaSheet && C.formulaSheet.length ? `- [[${mod.code} Formulas|Formula sheet]]` : null,
     C.traps && C.traps.length ? `- [[${mod.code} Exam Traps|Exam traps self-test]]` : null,
     extraNote ? `- [[${extraNote}|Revision examples and extras]]` : null].filter(Boolean).join('\n') +
    `\n\n## Key concepts\n\n> [!abstract]- Show every ${mod.code} concept\n> \`\`\`dataview\n> LIST FROM "Concepts" WHERE contains(modules, "${mod.code}") SORT file.name\n> \`\`\`\n`);
}

// ---------- how concepts connect ----------
// For each pair of concepts, the sentences in the topic notes and glossary definitions that name both.
// The best one becomes the one-line reason for the link on the concept note.
const plainText = v => String(v).replace(/<\/(td|th|li|p|div|h\d)>/gi, '. ').replace(/<br\s*\/?>/gi, '. ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').replace(/\s+([.,;:)])/g, '$1').trim();
const stringsOf = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(x => stringsOf(x, out)); return out; };
const sentencesOf = txt => plainText(txt).split(/(?<=[.!?])\s+(?=[A-Z(])/);
const EXPLAINS = /\b(is|are|was|were|means|causes?|caused|increases?|reduces?|raises?|lowers?|leads?|gives?|depends?|occurs?|forms?|makes?|allows?|becomes?|acts?|controls?|needs?|happens?|prevents?|drives?|determines?|affects?|results?|produces?|requires?|can|will|because|so)\b/i;
const cleanDef = x => x.length >= 25 && x.length <= 240 && !/[\\{}$]|\[\[|https?:/.test(x) && (x.match(/\d/g) || []).length <= 6;
const cleanSentence = x => x.length >= 35 && x.length <= 240 && !/[\\{}$]|\[\[|https?:/.test(x) && /[a-z]/.test(x)
  && EXPLAINS.test(x)                                   // says something, not a table row or label
  && (x.match(/\d/g) || []).length <= 6                 // not a worked example full of numbers
  && !/^(It|This|These|They|That|Those|Here|So|But|And)\b/.test(x)   // makes sense on its own
  && !/\.\s*\./.test(x);
const lowerTerms = matchers.map(m => m.t.toLowerCase());
function conceptsInSentence(sent, modCode) {
  const low = sent.toLowerCase(), found = new Set();
  matchers.forEach((m, i) => {
    if (found.has(m.c) || !low.includes(lowerTerms[i])) return;
    if (m.local && !m.c.entries.some(e => e.mod.code === modCode)) return;
    if (m.re.test(sent)) found.add(m.c);
  });
  return [...found];
}
const reOfConcept = new Map();
for (const m of matchers) { if (!reOfConcept.has(m.c)) reOfConcept.set(m.c, []); reOfConcept.get(m.c).push(m.re); }
const pairInfo = new Map(); // concept -> Map(concept -> { n, best: {text, src, label, score} })
function notePair(a, b, text, src, label, weight) {
  if (!pairInfo.has(a)) pairInfo.set(a, new Map());
  const m = pairInfo.get(a);
  const cur = m.get(b) || { n: 0, cands: [] };
  cur.n += weight;
  // a sentence from a topic usually explains the link better than a glossary line
  const score = (weight === 1 ? 2 : 1) - Math.abs(text.length - 120) / 60;
  if (!cur.cands.some(x => x.text === text)) cur.cands.push({ text, src, label, score });
  m.set(b, cur);
}
for (const mod of MODULES) for (const t of mod.topics) {
  const label = `${mod.code} T${t.idx}`;
  for (const str of stringsOf(t.raw.sections || [])) for (const sent of sentencesOf(str)) {
    if (!cleanSentence(sent)) continue;
    const cs = conceptsInSentence(sent, mod.code);
    if (cs.length < 2 || cs.length > 6) continue;   // sentences naming many terms are lists, not explanations
    for (const x of cs) for (const y of cs) if (x !== y) notePair(x, y, sent, t.note, label, 1);
  }
}
for (const c of concepts.values()) for (const e of c.entries) {   // a definition that names another concept is a strong link
  const sents = sentencesOf(e.def);
  for (const d of conceptsInSentence(plainText(e.def), e.mod.code)) if (d !== c) {
    // quote the shortest stretch of the definition that names the linked concept
    const re = (reOfConcept.get(d) || []);
    const whole = plainText(e.def);
    const pick = cleanDef(whole) ? whole : sents.find(x => re.some(r => r.test(x)) && cleanDef(x));
    const text = pick && re.some(r => r.test(pick)) ? `${c.name}: ${pick}` : null;
    if (text) { notePair(c, d, text, e.topicNote, `${e.mod.code} glossary`, 3); notePair(d, c, text, e.topicNote, `${e.mod.code} glossary`, 3); }
  }
}
const linkSafe = x => x.replace(/[\[\]|]/g, '');

// ---------- concept notes ----------
// One clear answer first (a plain definition), then how it connects, with the detail folded away.
for (const c of concepts.values()) {
  stats.concepts++;
  const mods = [...new Set(c.entries.map(e => e.mod.code))];
  const tags = ['type/concept', ...[...new Set(c.entries.map(e => `module/${e.mod.slug}`))]];
  if (mods.length > 1) tags.push('cross-module');
  // the clearest definition: a plain sentence of moderate length, not shorthand with arrows and fragments
  const clarity = d => -((d.match(/[↑↓→←≈;]/g) || []).length * 3) - Math.max(0, (d.match(/,/g) || []).length - 2)
    - Math.abs(d.length - 130) / 50 + (/\b(because|when|where|which|so that|is|are|means)\b/i.test(d) ? 2 : 0);
  const main = [...c.entries].sort((x, y) => clarity(y.def) - clarity(x.def))[0];
  const mainDef = autolink(main.def, matchers, c.name, main.mod.code).text;
  const aliases = [...c.aliases].filter(a => a.length > 1);
  const shownAliases = aliases.filter((a, i) => a.toLowerCase() !== c.name.toLowerCase() && aliases.findIndex(b => b.toLowerCase() === a.toLowerCase()) === i);
  // strongest links first; each gets its own sentence, never one already used on this note
  const usedText = new Set();
  const rel = [];
  for (const [d, v] of [...(pairInfo.get(c) || new Map()).entries()].sort((x, y) => y[1].n - x[1].n || x[0].name.localeCompare(y[0].name))) {
    if (rel.length >= 6 || d.name === c.name) continue;
    const best = v.cands.filter(x => !usedText.has(x.text)).sort((x, y) => y.score - x.score)[0];
    if (!best) continue;
    usedText.add(best.text);
    rel.push([d, { best }]);
  }
  stats.conceptLinks = (stats.conceptLinks || 0) + rel.length;
  const connects = rel.length
    ? '## How it connects\n\n' + rel.map(([d, v]) => `- **[[${d.name}]]**: ${linkSafe(v.best.text)} *([[${v.best.src}|${v.best.label}]])*`).join('\n') + '\n\n'
    : '';
  const others = c.entries.filter(e => e !== main);
  const perModule = others.length
    ? `> [!note]- Also defined in ${others.map(e => e.mod.code).filter((x, i, a) => a.indexOf(x) === i).join(', ')}\n` +
      others.map(e => `> **${e.mod.code} · ${e.topicLabel}**: ${e.def}\n> From: [[${e.topicNote}]]`).join('\n>\n') + '\n\n'
    : '';
  const appears = [...topicConcepts.entries()].filter(([, set]) => set.has(c)).map(([n]) => n);
  const where = appears.length ? `> [!abstract]- Comes up in ${appears.length} note${appears.length === 1 ? '' : 's'}\n` + appears.map(n => `> - [[${n}]]`).join('\n') + '\n\n' : '';
  write(`Concepts/${c.name}.md`, frontmatter({ aliases, modules: mods, tags }) +
    `# ${c.name}\n\n${mainDef}\n\n*${main.mod.code} · [[${main.topicNote}|${main.topicLabel}]]${shownAliases.length ? ' · also called ' + shownAliases.join(', ') : ''}*\n\n` +
    connects + perModule + where + `## My notes\n\n`);
}

// canvases are written exactly as Obsidian saves them (tabs, one node per line), so opening one is not a change
const canvasJSON = ({ nodes, edges }) => {
  const list = a => a.length ? '\n' + a.map(x => '\t\t' + JSON.stringify(x)).join(',\n') + '\n\t' : '';
  return `{\n\t"nodes":[${list(nodes)}],\n\t"edges":[${list(edges)}]\n}`;
};
// ---------- per-module topic maps (canvas) ----------
const defTopic = new Map(); // concept -> Set(topicNote) where it is defined
for (const c of concepts.values()) defTopic.set(c, new Set(c.entries.map(e => e.topicNote)));
const topicInfo = new Map();
MODULES.forEach(m => m.topics.forEach(t => topicInfo.set(t.note, { m, t })));
const shortLabel = names => names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '');
stats.moduleCanvases = 0; stats.buildsOn = 0;
for (const m of MODULES) {
  // clean grid of topic cards in lecture order; links inside the cards instead of lines between them
  const nodes = [];
  const COLS = 3, W = 400, GX = 40, GY = 30;
  const deps = new Map(), ext = new Map();
  for (const t of m.topics) {
    const earlier = new Map(), other = new Map();
    for (const c of topicConcepts.get(t.note) || []) for (const dn of defTopic.get(c) || []) {
      const d = topicInfo.get(dn);
      if (!d) continue;
      const bag = d.m === m ? (d.t.idx < t.idx ? earlier : null) : other;
      if (bag) bag.set(dn, (bag.get(dn) || 0) + 1);
    }
    deps.set(t, [...earlier.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([dn]) => topicInfo.get(dn).t).sort((a, b) => a.idx - b.idx));
    ext.set(t, [...other.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([dn]) => topicInfo.get(dn)));
    stats.buildsOn += ext.get(t).length;
  }
  const cards = m.topics.map(t => {
    const lines = [`**[[${t.note}|T${t.idx} ${t.title.replace(/[\[\]|]/g, '')}]]**`];
    if (deps.get(t).length) lines.push(`Builds on ${deps.get(t).map(d => `[[${d.note}|T${d.idx}]]`).join(', ')}`);
    if (ext.get(t).length) lines.push(`Uses ${ext.get(t).map(d => `[[${d.t.note}|${d.m.code} T${d.t.idx}]]`).join(', ')}`);
    const h = 30 + lines.length * 28 + (t.title.length > 38 ? 26 : 0);
    return { t, text: lines.join('\n'), h };
  });
  const rows = [];
  for (let i = 0; i < cards.length; i += COLS) rows.push(cards.slice(i, i + COLS));
  let y = 0;
  rows.forEach(r => {
    const rh = Math.max(...r.map(c => c.h));
    r.forEach((c, j) => nodes.push({ id: `t${c.t.idx}`, type: 'text', text: c.text, x: j * (W + GX), y, width: W, height: rh }));
    y += rh + GY;
  });
  const gw = COLS * W + (COLS - 1) * GX;
  nodes.push({ id: 'g-topics', type: 'group', label: `${m.code} topics, in lecture order`, x: -30, y: -60, width: gw + 60, height: y + 50, color: m.color });
  const rev = [`[[${m.mapNote}|Module map]]`, `[[${m.code} Formulas|Formula sheet]]`, `[[${m.code} Exam Traps|Exam traps]]`, m.extraNote ? `[[${m.extraNote}|Revision extras]]` : null]
    .filter(l => l && fs.existsSync(path.join(OUT, m.folder, l.slice(2, l.indexOf('|')) + '.md')));
  nodes.push({ id: 'rev', type: 'text', text: `**Revision**\n${rev.map(l => '- ' + l).join('\n')}\n\n[[MatSciEng Map.canvas|All modules]]`, x: gw + 80, y: 0, width: 260, height: 110 + rev.length * 32 + 40, color: '6' });
  nodes.push({ id: 'key', type: 'text', text: '"Builds on" names the earlier topics whose ideas this one uses. "Uses" names topics in other modules it relies on.', x: 0, y: y + 30, width: gw, height: 80 });
  fs.writeFileSync(path.join(OUT, m.folder, `${m.code} Topic Map.canvas`), canvasJSON({ nodes, edges: [] }));
  stats.moduleCanvases++;
}

// ---------- home ----------
const cross = [...concepts.values()].filter(c => new Set(c.entries.map(e => e.mod.code)).size > 1).sort((a, b) => a.name.localeCompare(b.name));
const byYear = y => MODULES.filter(m => m.year === y).map(m => `- [[${m.mapNote}|${m.code} ${m.name}]]`).join('\n');
write('Home.md', frontmatter({ tags: ['type/home'] }) +
  `# MatSciEng Brain\n\nMy Materials Science and Engineering notes, built from the [MatSciEng site](${SITE}).\n\n` +
  `Big picture: [[MatSciEng Map.canvas|MatSciEng Map (Canvas)]]\n\n## Year 1\n\n${byYear(1)}\n\n## Year 2\n\n${byYear(2)}\n\n` +
  `## Concepts shared across modules\n\nThese concepts connect the modules together.\n\n> [!abstract]- Show all ${cross.length} shared concepts\n${cross.map(c => `> - [[${c.name}]] (${[...new Set(c.entries.map(e => e.mod.code))].join(', ')})`).join('\n')}\n\n` +
  `## How to use it\n\n- **Look something up:** press Cmd+O and type a concept, such as Work hardening. Every concept note starts with what it is, then how it connects to other concepts, with the sentence from your notes that explains each link.\n- **Ask about it:** with a note open, press Cmd+P and run **Explain this concept** (Copilot). Or open the Copilot chat and ask in your own words.\n- **See the links:** right-click any note and choose **Show in focus graph**. Click a connection to follow it, Esc to step back.\n- **Your own thoughts** go under \"My notes\" at the bottom of a concept note. Everything else is rebuilt from the study site every morning.\n``);

// ---------- canvas overview ----------
// One clean column per module, one small card per topic. No lines across the page:
// each card names the topics in other modules it shares the most with, as links.
const topicIndex = new Map();
MODULES.forEach(m => m.topics.forEach(t => topicIndex.set(t.note, { m, t })));
const conceptsIn = t => {
  const s = new Set(topicConcepts.get(t.note) || []);
  for (const c of concepts.values()) if (c.entries.some(e => e.topicNote === t.note)) s.add(c);
  return s;
};
const tset = new Map(); MODULES.forEach(m => m.topics.forEach(t => tset.set(t.note, conceptsIn(t))));
const df = new Map(); for (const set of tset.values()) for (const c of set) df.set(c, (df.get(c) || 0) + 1);
const sharesOf = (m, t) => {
  const mine = tset.get(t.note), out = [];
  for (const o of MODULES) if (o !== m) for (const u of o.topics) {
    // rarer shared concepts count for more, so topics that mention everything don't win every time
    let n = 0, w = 0; for (const c of tset.get(u.note)) if (mine.has(c)) { n++; w += 1 / df.get(c); }
    if (n >= 2) out.push({ o, u, n, w });
  }
  return out.sort((x, y) => y.w - x.w).slice(0, 2);
};
const nodes = [], edges = [];
const W = 380, GAPX = 50, GAPY = 16, YEAR_GAP = 140;
const cardH = lines => 26 + lines * 28;
// rough wrap: visible characters per line at the canvas's default text size
const linesOf = txt => txt.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.replace(/\[\[[^|\]]*\|/g, '').replace(/[\[\]*]/g, '').length / 34)), 0);
let gx = 0, prevYear = MODULES[0].year, ei = 0;
const colTop = 140;
nodes.push({ id: 'title', type: 'text', x: 0, y: -150, width: 900, height: 130,
  text: `# MatSciEng Map\nEvery module, topic by topic. Click a title to open it. Topics that share ideas with another module say so underneath. [[Home]]` });
MODULES.forEach(m => {
  if (m.year !== prevYear) { gx += YEAR_GAP; prevYear = m.year; }
  const x = gx;
  let y = colTop + 20;
  const kids = [];
  const links = [`[[${m.mapNote}|Module map]]`, `[[${m.code} Topic Map.canvas|Topic map]]`,
    fs.existsSync(path.join(OUT, m.folder, `${m.code} Formulas.md`)) ? `[[${m.code} Formulas|Formulas]]` : null,
    fs.existsSync(path.join(OUT, m.folder, `${m.code} Exam Traps.md`)) ? `[[${m.code} Exam Traps|Traps]]` : null].filter(Boolean);
  const head = `**${m.name}**\n${links.join(' · ')}`;
  const hh = cardH(linesOf(head));
  kids.push({ id: `map-${m.slug}`, type: 'text', text: head, x, y, width: W, height: hh });
  y += hh + GAPY * 2;
  for (const t of m.topics) {
    const sh = sharesOf(m, t);
    const title = `**[[${t.note}|T${t.idx} ${t.title.replace(/[\[\]|]/g, '')}]]**`;
    const extra = sh.length ? `\nShares with ${sh.map(x => `[[${x.u.note}|${x.o.code} T${x.u.idx}]]`).join(', ')}` : '';
    const h = cardH(linesOf(title + extra));
    kids.push({ id: `t-${m.slug}-${t.idx}`, type: 'text', text: title + extra, x, y, width: W, height: Math.round(h) });
    if (sh.length) ei++;
    y += Math.round(h) + GAPY;
  }
  nodes.push({ id: `g-${m.slug}`, type: 'group', label: `${m.code} · Year ${m.year}`, x: x - 20, y: colTop - 30, width: W + 40, height: y - colTop + 40, color: m.color });
  nodes.push(...kids);
  gx += W + 40 + GAPX;
});
fs.writeFileSync(path.join(OUT, 'MatSciEng Map.canvas'), canvasJSON({ nodes, edges }));
stats.crossLinks = ei;
stats.crossConcepts = cross.length;
console.log(stats);


// ---------- flashcards (Spaced Repetition plugin) ----------
const FC = process.env.FC_OUT;
const polishCards = t => t.replace(/^(#{1,6} .*)$/gm, l => l.replace(/\s*—\s*/g, ': ')).replace(/\s*—\s*/g, ', ').replace(/([\p{L}\p{N})])\\_/gu, '$1_');
if (FC) {
  const one = s => s.replace(/\s*\n+\s*/g, ' ').replace(/::/g, ': :').trim();
  let nT = 0, nG = 0;
  for (const { mod, C } of data) {
    const G = load(mod).G;
    const head = (deck, title, blurb) => `---\ntags:\n  - "type/flashcards"\n---\n#flashcards/${mod.code}/${deck}\n\n# ${title}\n\n[[${mod.mapNote}|↑ ${mod.code} map]]\n\n${blurb}\n\n`;
    if (C.traps && C.traps.length) {
      let out = head('traps', `${mod.code} Exam Traps Flashcards`, 'True or false? Each card is a claim the exam likes to use. Review with Cmd+P, "Spaced Repetition: Review flashcards".');
      for (const s of C.traps) for (const it of s.items || []) {
        out += `True or false? ${one(inline(it.claim))}\n?\n${one(md(it.truth))}\n\n`; nT++;
      }
      fs.mkdirSync(FC, { recursive: true }); fs.writeFileSync(path.join(FC, `${mod.code} Exam Traps Flashcards.md`), polishCards(out));
    }
    let out = head('glossary', `${mod.code} Glossary Flashcards`, 'Define the term, then flip.');
    for (const [k, grp] of Object.entries(G)) {
      out += `## ${inline(grp.name || k)}\n\n`;
      for (const [term, def] of grp.terms || []) { out += `**${one(inline(term))}**::${one(inline(def))}\n\n`; nG++; }
    }
    fs.writeFileSync(path.join(FC, `${mod.code} Glossary Flashcards.md`), polishCards(out));
  }
  console.log('flashcards', { traps: nT, glossary: nG });
}


// ---------- related.json: shared concepts for the study sites ----------
// Lists every concept that two or more modules cover, and where each module covers it
// (topic id plus the id of the h2 it first appears under), for study-site-core's related.js.
const REL = process.env.RELATED_OUT;
if (REL) {
  // shared names that mean different things in different modules, or are too basic to be worth a link
  const SKIP = new Set(['Mode I', 'Transition temperature', 'Degrees of freedom', 'Speed of light', "Avogadro's number", 'Compressive load']);
  const strip = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ');
  const strings = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(x => strings(x, out)); return out; };
  // per topic: chunks of text under each h2 (id may be null)
  const chunksOf = t => {
    const chunks = [{ h: null, n: 0, text: strip(t.raw.subtitle || '') }];
    let n = 0, lead = false;
    for (const b of t.raw.sections || []) {
      if (n === 0 && b.type !== 'h2') lead = true;
      if (b.type === 'h2') { n++; chunks.push({ h: b.id || null, n, text: strip(b.text || '') }); continue; }
      chunks[chunks.length - 1].text += ' ' + strip(strings(b).join(' '));
    }
    // engine.js pages: an "Overview" page only if content comes before the first h2; no pager below 2 pages
    const pages = n + (lead ? 1 : 0);
    chunks.forEach(ch => { ch.p = pages < 2 ? 0 : (lead ? ch.n + 1 : Math.max(ch.n, 1)); });
    return chunks;
  };
  const reOf = new Map();
  for (const m of matchers) { if (!reOf.has(m.c)) reOf.set(m.c, []); reOf.get(m.c).push(m.re); }
  const chunkCache = new Map();
  const where = new Map(); // concept -> [{m,t,h,p,d}]
  for (const mod of MODULES) for (const t of mod.topics) {
    const present = new Set(topicConcepts.get(t.note) || []);
    for (const c of concepts.values()) if (c.entries.some(e => e.topicNote === t.note)) present.add(c);
    for (const c of present) {
      if (!chunkCache.has(t)) chunkCache.set(t, chunksOf(t));
      const res = reOf.get(c) || [new RegExp(c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')];
      const hit = chunkCache.get(t).find(ch => res.some(r => r.test(ch.text)));
      if (!where.has(c)) where.set(c, []);
      where.get(c).push({ m: mod.slug, t: t.id, h: hit ? hit.h : null, p: hit ? hit.p : 0,
        l: inline(t.title), d: c.entries.some(e => e.topicNote === t.note) ? 1 : 0 });
    }
  }
  // glossary-only definitions (no matching topic)
  for (const c of concepts.values()) for (const e of c.entries) {
    if (e.topicNote !== e.mod.mapNote) continue;
    if (!where.has(c)) where.set(c, []);
    if (!where.get(c).some(w => w.m === e.mod.slug)) where.get(c).push({ m: e.mod.slug, t: 'glossary', h: null, p: 0, l: 'Glossary', d: 1 });
  }
  const shared = [...where.entries()].filter(([c]) => !SKIP.has(c.name)).filter(([, w]) => new Set(w.map(x => x.m)).size > 1)
    .sort((a, b) => a[0].name.localeCompare(b[0].name));
  const out = {
    modules: Object.fromEntries(MODULES.map(m => [m.slug, { code: m.code, name: m.name, color: m.color }])),
    concepts: shared.map(([c, w]) => ({ n: c.name, a: [...c.aliases].filter(a => a.length > 1), w })),
  };
  fs.mkdirSync(path.dirname(REL), { recursive: true });
  fs.writeFileSync(REL, JSON.stringify(out));
  const byDef = shared.filter(([, w]) => new Set(w.filter(x => x.d).map(x => x.m)).size > 1).length;
  console.log('related', { shared: shared.length, definedInTwoOrMore: byDef, bytes: fs.statSync(REL).size });
}
