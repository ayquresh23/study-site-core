/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   MatSciEng Study Site — shared related.js
   Loaded automatically by engine.js. Links each module site to the
   others through the concepts they share.

   Data: /related.json on the hub (ayquresh23.github.io), rebuilt
   every night from all the module repos by the hub's GitHub Action
   (the same converter that builds the Obsidian vault). Shape:
     { modules: { slug: {code, name} },
       concepts: [ { n: name, a: [aliases],
                     w: [ {m: slug, t: topicId|'glossary', l: topic label,
                           h: h2 id|null, p: page number|0, d: 1 if defined there} ] } ] }

   Three places use it, all quiet by default:
     1. A collapsed "Related in other modules" box at the end of each topic.
     2. "Also in" links under shared terms in the glossary.
     3. An "Also in" line on term preview cards (terms.js asks for it).
   Set SITE_CONFIG.related = false to turn it off for a site, or
   SITE_CONFIG.relatedUrl to load the data from somewhere else.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

(function () {
  const CFG = window.SITE_CONFIG || {};
  if (CFG.related === false || window.__relatedLoaded) return;
  window.__relatedLoaded = true;

  const SLUG = CFG.slug;
  const SHOW = 8;   // concepts listed before "show all"
  const norm = s => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let DATA = null;
  const byName = new Map();   // normalised name or alias -> concept

  function hrefOf(w) {
    const hash = w.t === 'glossary' ? 'glossary' : w.h ? w.h : w.p > 1 ? `${w.t}/${w.p}` : w.t;
    return `/${w.m}/#${hash}`;
  }

  // one link per other module: where it is defined there, else its first mention
  function elsewhere(c) {
    const out = new Map();
    for (const w of c.w) {
      if (w.m === SLUG) continue;
      const cur = out.get(w.m);
      if (!cur || (w.d && !cur.d)) out.set(w.m, w);
    }
    return [...out.values()];
  }

  function linkHTML(w, cls) {
    const mod = DATA.modules[w.m] || { code: w.m.toUpperCase() };
    return `<a class="${cls}" href="${esc(hrefOf(w))}" title="${esc(mod.name || '')}"><b>${esc(mod.code)}</b> ${esc(w.l)}</a>`;
  }

  // ── 1. TOPIC PANELS ───────────────────────────
  function buildPanels() {
    (CFG.topicIds || []).forEach(tid => {
      const section = document.getElementById(tid);
      if (!section || section.querySelector('.related-panel')) return;
      const rows = DATA.concepts
        .map(c => ({ c, here: c.w.find(w => w.m === SLUG && w.t === tid), other: elsewhere(c) }))
        .filter(r => r.here && r.other.length)
        .sort((a, b) => (b.here.d - a.here.d) || (b.other.length - a.other.length) || a.c.n.localeCompare(b.c.n));
      if (!rows.length) return;

      const li = (r, i) => `<li class="related-row${i >= SHOW ? ' related-extra' : ''}">
          <span class="related-term">${esc(r.c.n)}</span>
          <span class="related-links">${r.other.map(w => linkHTML(w, 'related-link')).join('')}</span>
        </li>`;
      const panel = document.createElement('details');
      panel.className = 'related-panel';
      panel.innerHTML = `<summary>Related in other modules <span class="related-count">${rows.length}</span></summary>
        <p class="related-intro">Concepts in this topic that other modules also cover. Each link opens where that module explains it.</p>
        <ul class="related-list">${rows.map(li).join('')}</ul>
        ${rows.length > SHOW ? `<button type="button" class="related-more">Show all ${rows.length}</button>` : ''}`;
      panel.querySelector('.related-more')?.addEventListener('click', ev => {
        panel.classList.add('show-all'); ev.currentTarget.remove();
      });

      // last page of a split topic, before the prev/next buttons
      const container = section.querySelector('.container') || section.querySelector('.container-wide') || section;
      const pages = container.querySelectorAll(':scope > .subpage');
      const host = pages.length ? pages[pages.length - 1] : container;
      const before = host.querySelector(':scope > .topic-nav');
      host.insertBefore(panel, before);
    });
  }

  // ── 2. GLOSSARY ───────────────────────────────
  function buildGlossaryLinks() {
    document.querySelectorAll('#glossary .term-item').forEach(item => {
      if (item.querySelector('.related-also')) return;
      const c = conceptFor(item.dataset.name || '');
      const other = c && elsewhere(c);
      if (!other || !other.length) return;
      const div = document.createElement('div');
      div.className = 'related-also';
      div.innerHTML = `<span>Also in</span>${other.map(w => linkHTML(w, 'related-link')).join('')}`;
      // a link click should open the other site, not expand the glossary entry
      div.addEventListener('click', ev => { if (ev.target.closest('a')) ev.stopPropagation(); });
      item.appendChild(div);
    });
  }

  // ── 3. TERM CARDS (called by terms.js) ────────
  function conceptFor(name) {
    if (!DATA) return null;
    let k = norm(name);
    if (byName.has(k)) return byName.get(k);
    k = norm(String(name).replace(/\s*\([^)]*\)\s*/g, ' ').split(/\s+\/\s+|\s+—\s+/)[0]);
    return byName.get(k) || null;
  }

  window.__related = {
    conceptFor,
    cardHTML(name) {
      const c = conceptFor(name);
      const other = c && elsewhere(c);
      if (!other || !other.length) return '';
      return `<div class="tp-related"><span>Also in</span>${other.map(w => linkHTML(w, 'related-link')).join('')}</div>`;
    },
  };

  // ── INIT ─────────────────────────────────────
  function init() {
    // engine.js builds the pages on DOMContentLoaded; run after it
    const go = () => { buildPanels(); buildGlossaryLinks(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(go, 0));
    else setTimeout(go, 0);
  }

  const url = CFG.relatedUrl || '/related.json';
  fetch(url, { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : Promise.reject(r.status)))
    .then(d => {
      DATA = d;
      for (const c of d.concepts) [c.n, ...(c.a || [])].forEach(n => { const k = norm(n); if (k && !byName.has(k)) byName.set(k, c); });
      init();
    })
    .catch(err => console.info('related.js: no shared-concept data', err));
})();
