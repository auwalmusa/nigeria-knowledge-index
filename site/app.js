/* SPDX-License-Identifier: AGPL-3.0-or-later
   Copyright (c) 2026 Auwal Musa. See LICENSE. */
/* Nigeria Knowledge Index: client-side search and views. Pages load only the data files they need
   (see harvest/shards.py, which writes them). */
{
const view = document.getElementById('view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => Number(n || 0).toLocaleString('en-GB');
const niceDate = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}) : ''; };
const state = {q: '', ch: '', since: '', oa: false, sort: 'rel', match: '', scope: 'studies', filters: false};
const SCOPES = [['studies', 'Studies'], ['researchers', 'Researchers'], ['institutions', 'Institutions'], ['funders', 'Funders']];
const HINTS = {studies: 'Search studies, for example solar mini-grid', researchers: 'Find researchers by topic, for example aflatoxin', institutions: 'Find institutions by topic, for example flooding', funders: 'Find funders by topic, for example malaria'};
const roomy = matchMedia('(min-width: 600px)');
const hint = () => roomy.matches ? HINTS[state.scope] : 'Type a topic';
const matchHint = () => roomy.matches ? 'Describe the study you plan, in one sentence' : 'Describe your planned study';
let W = [], T = {insts: [], funders: []}, M = {}, byId = new Map(), CH = new Map();
let postings = new Map(), avgLen = 1, shown = 20;

/* ---------- search engine (BM25 over title, keywords, topic, abstract) ---------- */
const STOP = new Set('a an the of and or in on for to with by from at as is are was were be been this that these those its it into than via among within'.split(' '));
const tokens = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && !STOP.has(w))
  .map(w => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

/* ---------- data files: each is fetched once, when a page first needs it ---------- */
class Updated extends Error {}  // the nightly refresh replaced the files while this page was open
let files = new Map(), perFile = 16;
async function getJSON(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(path + ' ' + res.status);
  return res.json();
}
function once(key, load) {
  if (!files.has(key)) {
    const mine = files;
    mine.set(key, load().catch(e => { mine.delete(key); throw e; }));  // a failed download can be tried again
  }
  return files.get(key);
}
async function part(name) {
  const build = M.build;
  try {
    const data = await getJSON(`data/s/${build}/${name}.json`);
    if (M.build !== build) throw new Updated();
    return data;
  } catch (e) {
    if (e instanceof Updated) throw e;
    const now = await getJSON('data/meta.json', {cache: 'no-cache'}).catch(() => M);
    if (now.build !== build) { if (M.build === build) useMeta(now); throw new Updated(); }
    throw e;
  }
}
function useMeta(meta) {
  M = meta; files = new Map(); W = []; T = {insts: [], funders: []}; byId = new Map(); CH = new Map(); postings = new Map();
  M.challenges.forEach(c => CH.set(c[0], c));
  document.getElementById('nrec').textContent = `${fmt(M.records)} studies`;
  document.getElementById('harv').textContent = (M.refresh === 'nightly' ? 'refreshed every night, last on ' : 'taken on ') + niceDate(M.harvested);
}
let wordFiles = new Set();
const core = () => once('core', async () => {
  const c = await part('core'), oa = new Set(c.oa), tf = new Set(c.tf);
  W = c.id.map((id, i) => ({i, id: 'W' + id, y: c.y[i], d: c.d[i], c: c.c[i], len: c.len[i] / 2, ch: c.ch[i].map(n => M.challenges[n][0]), oa: oa.has(i), tf: tf.has(i)}));
  W.forEach(w => byId.set(w.id, w));
  avgLen = W.reduce((n, w) => n + w.len, 0) / Math.max(1, W.length);
  perFile = c.per; wordFiles = new Set(c.words);
});
const links = () => once('links', async () => {  // institutions, funders and grant numbers of every study
  const [l, t] = await Promise.all([part('links'), part('tables'), core()]);
  T = t;
  const seen = new Map();
  canon = T.insts.map((x, i) => { const k = (x[0] || '').toLowerCase() + '|' + x[2]; if (!seen.has(k)) seen.set(k, i); return seen.get(k); });
  W.forEach((w, i) => { w.in = l.in[i]; w.fd = l.fd[i]; w.aw = l.aw[i]; });
});
const people = () => once('people', async () => {
  const [p] = await Promise.all([part('people'), core()]);
  W.forEach((w, i) => { w.ng = p[i]; });
});
const rows = (kind, arr) => Promise.all([...new Set(arr.map(w => Math.floor(w.i / perFile)))].map(n =>
  once(`${kind}-${n}`, async () => { (await part(`${kind}-${n}`)).forEach((x, j) => Object.assign(W[n * perFile + j], x)); })));
const cards = arr => rows('c', arr);      // title, authors and journal, for a list of studies
const details = arr => rows('d', arr);    // abstract and the rest, for one study's page
const wordFile = t => [t.slice(0, 3), t.slice(0, 2)].find(k => wordFiles.has(k));
async function words(query) {             // the parts of the search index that hold these words
  await core();
  await Promise.all([...new Set(tokens(query).map(wordFile).filter(Boolean))].map(k => once('t-' + k, async () => {
    const group = await part('t-' + k);
    for (const t in group) {
      const p = group[t];
      for (let j = 0, i = 0; j < p.length; j += 2) { i += p[j]; p[j] = i; p[j + 1] /= 2; }
      postings.set(t, p);
    }
  })));
}

function expand(tok) {  // prefix-match the last (possibly incomplete) token
  if (postings.has(tok) || tok.length < 3) return [tok];
  const out = [...postings.keys()].filter(t => t.startsWith(tok)).sort().slice(0, 25);
  return out.length ? out : [tok];
}

function score(query, prefix) {
  const q = tokens(query), N = W.length, s = new Float64Array(N), k1 = 1.2, b = 0.75;
  q.forEach((tok, qi) => {
    const list = prefix && qi === q.length - 1 ? expand(tok) : [tok];
    list.forEach(t => {
      const p = postings.get(t); if (!p) return;
      const df = p.length / 2, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      for (let j = 0; j < p.length; j += 2) {
        const i = p[j], f = p[j + 1];
        s[i] += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * W[i].len / avgLen));
      }
    });
  });
  return s;
}

/* ---------- helpers ---------- */
const inst = i => T.insts[i] || ['', '', '', ''];
const funder = i => T.funders[i] || ['', ''];
let canon = [];  // institutions merged by name (OpenAlex can hold duplicate ids)
const ngInsts = w => [...new Set((w.in || []).filter(i => inst(i)[2] === 'NG').map(i => canon[i] ?? i))];
const authorsShort = w => {
  const names = (w.au || []).map(a => a[0]);
  return esc(names.slice(0, 3).join(', ')) + (w.an > 3 ? ` and ${w.an - 3} more` : '');
};
const chName = s => (CH.get(s) || [s, s])[1];
const byCited = (a, b) => b.c - a.c;
const byNew = (a, b) => (b.d || '').localeCompare(a.d || '');
function counts(arr, keyFn) {
  const m = new Map();
  arr.forEach(w => keyFn(w).forEach(k => m.set(k, (m.get(k) || 0) + 1)));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
const instHref = i => '#inst-' + esc((inst(i)[3] || '').toLowerCase());
const funderHref = i => '#funder-' + esc((funder(i)[1] || '').toLowerCase());
const short = (s, n = 8) => { const w = String(s || '').split(/\s+/); return w.length > n ? w.slice(0, n).join(' ') + '…' : String(s || ''); };

/* ---------- NDS components ---------- */
const icon = (name, cls = 'nds-button__icon') => `<svg class="${cls}" aria-hidden="true" focusable="false" width="16" height="16"><use href="#nds-icon-${name}"></use></svg>`;
const badge = (label, variant = 'neutral', withIcon = '') => withIcon
  ? `<span class="nds-badge nds-badge--standard nds-badge--${variant} nds-badge--with-icon">${icon(withIcon, 'nds-badge__icon')}<span class="nds-badge__label">${esc(label)}</span></span>`
  : `<span class="nds-badge nds-badge--standard nds-badge--${variant}"><span class="nds-badge__label">${esc(label)}</span></span>`;
const btnLink = (href, label, variant = 'secondary', ext = false) => `<a class="nds-button nds-button--${variant} nds-button--md" href="${href}">${label}${ext ? icon('external-link') + '<span class="nds-sr-only"> (opens another site)</span>' : ''}</a>`;
const crumbs = (items, current) => `<nav class="nds-breadcrumb" aria-label="Breadcrumb"><ol class="nds-breadcrumb__list">${items.map(([href, text], i) =>
  `<li class="nds-breadcrumb__item${i === items.length - 1 ? ' nds-breadcrumb__item--parent' : ''}"><a class="nds-breadcrumb__link" href="${href}">${esc(text)}</a></li>`).join('')}<li class="nds-breadcrumb__item nds-breadcrumb__item--current" aria-current="page">${esc(current)}</li></ol></nav>`;
function figures(items, source) {
  return `<div class="nki-figures"><div class="nds-key-figures nds-key-figures--align-left"><ul class="nds-key-figures__list">${items.map(([v, l]) =>
    `<li class="nds-key-figures__item"><span class="nds-sr-only">${esc(v)} ${esc(l)}</span><p class="nds-key-figures__value nds-key-figures__value--display" aria-hidden="true">${esc(v)}</p><p class="nds-key-figures__label" aria-hidden="true">${esc(l)}</p></li>`).join('')}</ul>${source ? `<p class="nds-key-figures__source">${source}</p>` : ''}</div></div>`;
}
function table(caption, rows, href, label, first, num = 'Studies') {
  if (!rows.length) return '<p class="nki-empty">None recorded.</p>';
  return `<div class="nds-data-table nki-table"><div class="nds-data-table__scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table class="nds-data-table__table">
  <caption class="nds-sr-only">${esc(caption)}</caption>
  <thead><tr><th scope="col" class="nds-data-table__col--text">${esc(first)}</th><th scope="col" class="nds-data-table__col--numeric nki-num">${esc(num)}</th></tr></thead>
  <tbody>${rows.map(([k, n]) => `<tr><th scope="row"><a href="${href(k)}">${esc(label(k))}</a></th><td class="nds-data-table__cell--numeric">${fmt(n)}</td></tr>`).join('')}</tbody></table></div></div>`;
}
const select = (id, label, options) => `<div class="nds-select"><div class="nds-select__label-row"><label class="nds-select__label" for="${id}">${esc(label)}</label></div>
  <div class="nds-select__control-wrap"><select class="nds-select__control" id="${id}">${options.map(([v, t]) => `<option value="${esc(v)}"${state[id] === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
  <span class="nds-select__icon" aria-hidden="true"><svg class="nds-select__icon-svg" focusable="false"><use href="#nds-icon-caret"></use></svg></span></div></div>`;
const tryButtons = (attr, list) => `<div class="nki-try"><span>Try:</span>${list.map(x => `<button type="button" class="nds-button nds-button--tertiary nds-button--sm" ${attr}="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;

function item(w) {
  const chs = (w.ch || []).map(c => `<a href="#${esc(c)}">${esc(chName(c))}</a>`).join(', ');
  const badges = (w.oa ? badge('Free to read', 'success') : '') + (w.tf ? badge('TETFund-funded', 'info') : '');
  return `<li class="nki-result"><p class="nki-result__title"><a href="#${esc(w.id.toLowerCase())}">${esc(w.t)}</a></p>
  <p class="nki-meta">${authorsShort(w)}${w.y ? ' · ' + esc(w.y) : ''}${w.v ? ' · ' + esc(w.v) : ''} · Cited ${fmt(w.c)} times</p>
  ${chs ? `<p class="nki-meta">Challenge: ${chs}</p>` : ''}${badges ? `<div class="nki-badges">${badges}</div>` : ''}</li>`;
}
const list = arr => arr.length ? `<ul class="nki-results">${arr.map(item).join('')}</ul>` : '<p class="nki-empty">Nothing in this version of the index.</p>';
function bars(rows, max) {
  return `<ul class="nki-bars">${rows.map(([href, name, n]) => `<li><span class="nki-bars__row"><a href="${href}">${esc(name)}</a><span>${fmt(n)}</span></span>
  <span class="nki-bar" aria-hidden="true"><i style="width:${Math.max(2, Math.round(100 * n / max))}%"></i></span></li>`).join('')}</ul>`;
}
const panel = (title, body, hint) => `<section class="nki-panel"><h2 class="nki-h2">${title}</h2>${hint ? `<p class="nki-hint">${hint}</p>` : ''}${body}</section>`;
const setTitle = t => { document.title = (t ? t + ' | ' : '') + 'Nigeria Knowledge Index'; };

/* ---------- views ---------- */
const active = () => tokens(state.q).length > 0 || !!state.ch || !!state.since || state.oa;
const nActive = () => [state.ch, state.since, state.oa].filter(Boolean).length;
const filterLabel = () => state.filters ? 'Hide filters' : (nActive() ? `Filters (${nActive()})` : 'Add filters');
const filterToggle = () => `<button type="button" class="nki-linkbtn" id="ftoggle" aria-expanded="${state.filters}" aria-controls="filters">${filterLabel()}</button>`;
const mark = cls => `<svg class="${cls}" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false"><rect x="2" y="2" width="44" height="44" rx="8" stroke="currentColor" stroke-width="3"/><path d="M16 18L24 32L32 18Z" stroke="currentColor" stroke-width="2"/><circle cx="16" cy="18" r="4.5" fill="currentColor"/><circle cx="32" cy="18" r="4.5" fill="currentColor"/><circle cx="24" cy="32" r="4.5" fill="currentColor"/></svg>`;
const EXAMPLES = ['solar mini-grid', 'aflatoxin maize', 'Lassa fever', 'flooding', 'out-of-school children'];
const STEPS = () => [
  ['Reuse', 'Reads records that already exist: OpenAlex today; NIRIS, NERD and NAPiD, TETFund grants, NOTAP patents and NigeriaRxiv next.', badge('OpenAlex connected', 'success')],
  ['Link', 'Joins each study to its authors, institution, funder, grant and national challenge.', badge('Working', 'success')],
  ['Translate', 'Short summaries in plain language, for readers outside the field.', badge('Planned', 'warning')],
  ['Use', 'Answers for researchers, funders, entrepreneurs and the Ministry.', badge('Working', 'success')]];
const steps = () => `<ol class="nki-steps">${STEPS().map(([t, x, b], i) => `<li class="nki-step"><span class="nki-step__n">Step ${i + 1}</span><h3 class="nki-h3">${t}</h3><p>${x}</p>${b}</li>`).join('')}</ol>`;

function searchBar(big) {
  return `<form class="nki-bigsearch${big ? '' : ' nki-bigsearch--compact'}" role="search" id="sform">
    <div class="nki-bigsearch__scope">
      <label class="nds-sr-only" for="scope">Search for</label>
      <select id="scope">${SCOPES.map(([v, t]) => `<option value="${v}"${state.scope === v ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <svg class="nki-bigsearch__caret" aria-hidden="true" focusable="false"><use href="#nds-icon-caret"></use></svg>
    </div>
    <label class="nds-sr-only" for="q">Search words</label>
    <input class="nki-bigsearch__input" type="search" id="q" autocomplete="off" enterkeyhint="search" placeholder="${esc(hint())}" value="${esc(state.q)}">
    <button type="submit" class="nds-button nds-button--primary nds-button--md nki-bigsearch__go">${icon('search')}<span class="nki-bigsearch__label">Search</span></button>
  </form>`;
}

function filterRow() {
  const chOpts = [['', 'All challenges'], ...M.challenges.map(([s, n]) => [s, n]), ['tf', 'Funded by TETFund']];
  return `<div class="nki-filters" id="filters"${state.filters ? '' : ' hidden'}>
    ${select('ch', 'National challenge', chOpts)}
    ${select('since', 'Published', [['', 'Any year'], ['2020', 'Since 2020'], ['2024', 'Since 2024']])}
    ${select('sort', 'Order', [['rel', 'Best match'], ['cited', 'Most cited'], ['new', 'Newest']])}
    <div class="nds-checkbox"><input class="nds-checkbox__input" type="checkbox" id="oa"${state.oa ? ' checked' : ''}><label class="nds-checkbox__label" for="oa"><span class="nds-checkbox__control" aria-hidden="true"></span><span class="nds-checkbox__text">Free to read only</span></label></div>
  </div>`;
}

function hero() {
  return `<section class="nki-hero" aria-labelledby="hero-h">
    ${mark('nki-hero__mark')}
    <h1 class="nki-hero__title" id="hero-h">Nigeria Knowledge Index</h1>
    <p class="nki-hero__tag">Find Nigerian research, the people behind it and who paid for it.</p>
    <div class="nds-tabs nds-tabs--enhanced nki-modes">
      <div class="nds-tabs__bar"><div class="nds-tabs__list" role="tablist" aria-label="What do you want to do?">
        <button type="button" class="nds-tabs__tab" role="tab" id="t-search" aria-selected="true" aria-controls="p-search" tabindex="0">Search</button>
        <button type="button" class="nds-tabs__tab" role="tab" id="t-match" aria-selected="false" aria-controls="p-match" tabindex="-1">Match a problem</button>
      </div></div>
      <div class="nds-tabs__panel" role="tabpanel" id="p-search" aria-labelledby="t-search">
        ${searchBar(true)}
        <div class="nki-under">${filterToggle()}<span class="nki-under__facts">A sample of ${fmt(M.records)} studies · ${M.challenges.length} national challenges · ${M.refresh === 'nightly' ? 'refreshed every night' : 'snapshot of ' + esc(niceDate(M.harvested))}</span></div>
        ${filterRow()}
        ${tryButtons('data-ex', EXAMPLES)}
      </div>
      <div class="nds-tabs__panel" role="tabpanel" id="p-match" aria-labelledby="t-match" hidden>
        <form class="nki-bigsearch" id="hmform">
          <label class="nds-sr-only" for="hm">Describe the study you plan</label>
          <input class="nki-bigsearch__input" type="search" id="hm" autocomplete="off" enterkeyhint="go" placeholder="${esc(matchHint())}" value="${esc(state.match)}">
          <button type="submit" class="nds-button nds-button--primary nds-button--md nki-bigsearch__go">${icon('search')}<span class="nki-bigsearch__label">Check</span></button>
        </form>
        <p class="nki-under nki-under__facts">Look for earlier Nigerian work: see the closest studies in this index and the people behind them, before you start or fund a study.</p>
      </div>
    </div>
  </section>`;
}

function homeBelow() {
  const tot = M.totals || {};
  const here = M.counts.challenges;
  const tiles = M.challenges.map(([s, n, sdg]) => [s, n, sdg, tot[s] || 0]).sort((a, b) => b[3] - a[3]);
  return `
  <section class="nki-section" aria-labelledby="uses-h">
    <h2 class="nki-h2" id="uses-h">What you can do</h2>
    <div class="nki-uses">
      <a class="nki-use" href="#match"><span class="nki-use__k">Researchers</span><span class="nki-use__t">Look before you start</span><span class="nki-use__x">Describe a planned study and see the closest earlier Nigerian studies in this index, and who did them.</span></a>
      <a class="nki-use" href="#funder-f4320325463"><span class="nki-use__k">Funders</span><span class="nki-use__t">See what TETFund paid for</span><span class="nki-use__x">${fmt(tot.tetfund)} studies in OpenAlex record TETFund funding. ${fmt(M.counts.tetfund)} of them are here to search.</span></a>
      <a class="nki-use" href="#home" data-scope="researchers"><span class="nki-use__k">Entrepreneurs</span><span class="nki-use__t">Find the experts</span><span class="nki-use__x">Search a topic and get the Nigerian researchers and institutions who work on it.</span></a>
    </div>
  </section>
  <section class="nki-section" aria-labelledby="ch-h">
    <h2 class="nki-h2" id="ch-h">Browse by national challenge</h2>
    <p class="nki-hint">You can search the most cited and newest studies for each challenge here. OpenAlex holds many more. A study can sit under more than one challenge, so do not add the numbers up. Counts on ${esc(niceDate(M.harvested))}.</p>
    <ul class="nki-tiles">${tiles.map(([s, n, sdg, c]) => `<li><a class="nki-tile" href="#${esc(s)}"><span class="nki-tile__n">${esc(n)}</span><span class="nki-tile__c">${fmt(here[s])} to search here<br>${fmt(c)} in OpenAlex</span></a></li>`).join('')}</ul>
  </section>
  <section class="nki-section" aria-labelledby="how-h">
    <h2 class="nki-h2" id="how-h">How it works</h2>
    <p class="nki-hint">The index collects nothing new. It reuses records that already exist and links them.</p>
    ${steps()}
    <p class="nki-meta"><a href="#sources">Sources, method and limits</a></p>
  </section>`;
}

function home() {
  const on = active();
  setTitle(on ? (state.q ? short(state.q, 6) : 'Search') : '');
  view.innerHTML = on ? `
    <div class="nki-topbar">
      ${searchBar(false)}
      <div class="nki-under">${filterToggle()}<button type="button" class="nki-linkbtn" id="clear">Clear search</button></div>
      ${filterRow()}
    </div>
    <div class="nki-grid">
      <section aria-labelledby="rh"><h1 class="nki-h2" id="rh">Results</h1><p class="nki-hint" id="rcount" role="status"></p><div id="results"></div></section>
      <aside id="facets"></aside>
    </div>` : hero() + homeBelow();
  const q = document.getElementById('q'), sc = document.getElementById('scope'), ft = document.getElementById('ftoggle');
  const refresh = () => { shown = 20; ft.textContent = filterLabel(); if (on) results(); else if (active()) home(); };
  document.getElementById('sform').addEventListener('submit', e => {
    e.preventDefault(); state.q = q.value; shown = 20;
    if (on) results(); else if (active()) { home(); document.getElementById('q')?.focus(); } else q.focus();
  });
  sc.addEventListener('change', () => { state.scope = sc.value; q.placeholder = hint(); shown = 20; if (on) results(); else q.focus(); });
  if (on) { let timer; q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = q.value; shown = 20; results(); }, 250); }); }
  view.querySelectorAll('input[type=search], select').forEach(x => x.addEventListener('focus', () => { core().catch(() => {}); }, {once: true}));  // get ready while the visitor types
  ft.addEventListener('click', () => { state.filters = !state.filters; document.getElementById('filters').hidden = !state.filters; ft.setAttribute('aria-expanded', String(state.filters)); ft.textContent = filterLabel(); });
  for (const id of ['ch', 'since', 'sort']) document.getElementById(id).addEventListener('change', e => { state[id] = e.target.value; refresh(); });
  document.getElementById('oa').addEventListener('change', e => { state.oa = e.target.checked; refresh(); });
  document.getElementById('clear')?.addEventListener('click', () => { Object.assign(state, {q: '', ch: '', since: '', oa: false, sort: 'rel', filters: false}); home(); document.getElementById('q').focus(); });
  view.querySelectorAll('[data-ex]').forEach(b => b.addEventListener('click', () => { Object.assign(state, {q: b.dataset.ex, sort: 'rel'}); shown = 20; home(); }));
  if (!on) {
    const tabs = [...view.querySelectorAll('.nki-modes [role=tab]')];
    const pick = t => tabs.forEach(x => { const sel = x === t; x.setAttribute('aria-selected', String(sel)); x.tabIndex = sel ? 0 : -1; document.getElementById(x.getAttribute('aria-controls')).hidden = !sel; });
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => { pick(t); document.getElementById(t.id === 't-match' ? 'hm' : 'q').focus(); });
      t.addEventListener('keydown', e => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; pick(n); n.focus(); e.preventDefault();
      });
    });
    document.getElementById('hmform').addEventListener('submit', e => { e.preventDefault(); state.match = document.getElementById('hm').value; location.hash = 'match'; });
    view.querySelector('[data-scope]').addEventListener('click', e => { e.preventDefault(); state.scope = sc.value = 'researchers'; q.placeholder = hint(); scrollTo(0, 0); q.focus(); });
  }
  if (on) results();
}

function topPeople(arr) {
  const m = new Map();
  const local = w => w.ng || (w.au || []).map(a => [a[0], a[1], (a[2] || []).find(i => inst(i)[2] === 'NG')]).filter(a => a[2] !== undefined);
  arr.forEach(w => local(w).forEach(a => {
    const key = a[1] || a[0];
    const p = m.get(key) || {name: a[0], orcid: a[1], inst: a[2], n: 0};
    p.n++; m.set(key, p);
  }));
  return [...m.values()].sort((a, b) => b.n - a.n);
}
const peopleList = ppl => ppl.length ? `<ol class="nki-people">${ppl.map(p => `<li><span>${esc(p.name)}${p.orcid ? `<a class="nki-orcid" href="https://orcid.org/${esc(p.orcid)}" aria-label="ORCID iD of ${esc(p.name)}">iD</a>` : ''}<br><a class="nki-count" href="${instHref(p.inst)}">${esc(inst(p.inst)[0])}</a></span><b>${p.n} ${p.n === 1 ? 'study' : 'studies'}</b></li>`).join('')}</ol>` : '<p class="nki-empty">None found.</p>';

let asked = 0;  // only the newest search may draw its results
function results() {
  const mine = ++asked, count = document.getElementById('rcount');
  if (!count) return;
  const slow = setTimeout(() => { if (mine === asked) count.textContent = 'Searching…'; }, 300);
  return showResults(() => mine === asked && count.isConnected).catch(e => {
    if (mine !== asked || !count.isConnected) return;
    if (e instanceof Updated) return results();
    document.getElementById('rh').textContent = 'Results';
    document.getElementById('facets').innerHTML = '';
    count.textContent = '';
    document.getElementById('results').innerHTML = failed('results-retry');
    document.getElementById('results-retry').addEventListener('click', results);
  }).finally(() => clearTimeout(slow));
}
async function showResults(current) {
  const box = document.getElementById('results'), head = document.getElementById('rh'), count = document.getElementById('rcount'), side = document.getElementById('facets');
  const hasQ = tokens(state.q).length > 0;
  await Promise.all([words(state.q), state.scope === 'studies' ? 0 : links(), state.scope === 'researchers' ? people() : 0]);
  if (!current()) return;
  const s = hasQ ? score(state.q, true) : null;
  const idx = W.map((_, i) => i).filter(i => {
    const w = W[i];
    if (s && s[i] <= 0) return false;
    if (state.ch === 'tf' ? !w.tf : state.ch && !(w.ch || []).includes(state.ch)) return false;
    if (state.since && !(w.y >= +state.since)) return false;
    if (state.oa && !w.oa) return false;
    return true;
  });
  const sort = !hasQ && state.sort === 'rel' ? 'cited' : state.sort;
  idx.sort(sort === 'rel' ? (a, b) => s[b] - s[a] : sort === 'cited' ? (a, b) => W[b].c - W[a].c : (a, b) => byNew(W[a], W[b]));
  const about = hasQ ? ` for “${esc(short(state.q, 8))}”` : '';
  if (state.scope === 'studies') {
    const page = idx.slice(0, shown).map(i => W[i]);
    await cards(page);
    if (!current()) return;
    head.innerHTML = `Studies${about}`;
    count.textContent = idx.length ? `${fmt(idx.length)} ${idx.length === 1 ? 'study' : 'studies'} found` : 'No studies match. Try fewer or simpler words.';
    box.innerHTML = list(page) + (idx.length > shown ? `<button type="button" class="nds-button nds-button--secondary nds-button--md nki-more" id="more">Show 20 more</button>` : '');
    document.getElementById('more')?.addEventListener('click', () => { shown += 20; results(); });
  } else {
    const top = idx.slice(0, 400).map(i => W[i]);
    const basis = `from the ${fmt(top.length)} closest ${top.length === 1 ? 'study' : 'studies'}`;
    if (state.scope === 'researchers') {
      const ppl = topPeople(top);
      head.innerHTML = `Researchers${about}`;
      count.textContent = `${fmt(ppl.length)} Nigerian-based researchers ${basis}, by number of studies.`;
      box.innerHTML = `<div class="nki-panel">${peopleList(ppl.slice(0, 30))}</div>`;
    } else if (state.scope === 'institutions') {
      const rows = counts(top, w => ngInsts(w));
      head.innerHTML = `Institutions${about}`;
      count.textContent = `${fmt(rows.length)} Nigerian institutions ${basis}.`;
      box.innerHTML = table('Institutions', rows.slice(0, 30), instHref, i => inst(i)[0], 'Institution');
    } else {
      const rows = counts(top, w => w.fd || []);
      head.innerHTML = `Funders${about}`;
      count.textContent = rows.length ? `${fmt(rows.length)} funders named ${basis}. Most Nigerian studies name no funder.` : 'None of the closest studies names a funder.';
      box.innerHTML = table('Funders', rows.slice(0, 30), funderHref, i => funder(i)[0], 'Funder');
    }
  }
  const chs = counts(idx.map(i => W[i]), w => w.ch || []);
  const tf = idx.filter(i => W[i].tf).length;
  const facet = (v, label, n) => `<li><button type="button" class="nki-facet${state.ch === v ? ' nki-facet--on' : ''}" data-ch="${esc(v)}" aria-pressed="${state.ch === v}"><span>${esc(label)}</span><span>${fmt(n)}</span></button></li>`;
  side.innerHTML = idx.length ? panel('Narrow by challenge', `<ul class="nki-facets">${chs.map(([c, n]) => facet(c, chName(c), n)).join('')}${tf ? facet('tf', 'Funded by TETFund', tf) : ''}</ul>`, 'Counts in these results. Choose one to narrow; choose it again to undo.') : '';
  side.querySelectorAll('[data-ch]').forEach(b => b.addEventListener('click', () => {
    state.ch = state.ch === b.dataset.ch ? '' : b.dataset.ch;
    const sel = document.getElementById('ch'); if (sel) sel.value = state.ch;
    const ft = document.getElementById('ftoggle'); if (ft) ft.textContent = filterLabel();
    shown = 20; results();
  }));
}

async function challenge(slug, current) {
  await links();
  const [, name, sdg] = CH.get(slug);
  const recs = W.filter(w => (w.ch || []).includes(slug));
  const ng = counts(recs, w => ngInsts(w));
  const fd = counts(recs, w => w.fd || []);
  const top = recs.slice().sort(byCited).slice(0, 10), fresh = recs.slice().sort(byNew).slice(0, 10);
  await cards([...top, ...fresh]);
  if (!current()) return;
  setTitle(name);
  const oaShare = recs.length ? Math.round(100 * recs.filter(w => w.oa).length / recs.length) : 0;
  view.innerHTML = `
  ${crumbs([['#home', 'Search']], name)}
  <p class="nki-overline">National challenge · ${esc(sdg)}</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  ${figures([[fmt(recs.length), 'studies to search here'], [fmt((M.totals || {})[slug]), 'studies about Nigeria in OpenAlex'], [fmt(ng.length), 'Nigerian institutions behind the studies in this index'], [oaShare + '%', 'of the studies in this index are free to read']],
    `Source: OpenAlex, ${esc(niceDate(M.harvested))}. The studies here are mostly the most cited and newest of them.`)}
  <div class="nki-actions">
    <button type="button" class="nds-button nds-button--primary nds-button--md" id="within">Search within this challenge</button>
    ${btnLink('#match', 'Match a problem in this area')}
  </div>
  <div class="nki-two">
    ${panel('Who is working on this', table('Nigerian institutions working on ' + name, ng.slice(0, 12), instHref, i => inst(i)[0], 'Institution'), 'Nigerian institutions, by number of studies in this index.')}
    ${panel('Who funds it', table('Funders of research on ' + name, fd.slice(0, 10), funderHref, i => funder(i)[0], 'Funder'), 'Where the study records its funder. Most Nigerian studies record none.')}
  </div>
  <div class="nki-two">${panel('Most cited', list(top))}${panel('Newest', list(fresh))}</div>`;
  document.getElementById('within').addEventListener('click', () => { Object.assign(state, {ch: slug, q: '', sort: 'cited'}); shown = 20; location.hash = 'home'; });
}

function notFound(back, label, title) {
  setTitle(title);
  view.innerHTML = `${crumbs([[back, label]], title)}<h1 class="nki-h1">${esc(title)}</h1><p class="nki-lead">It is not in this version of the index. Records join the index when OpenAlex next refreshes.</p>`;
}

async function record(id, current) {
  await core();
  const w = byId.get(id.toUpperCase());
  if (w) await Promise.all([links(), cards([w]), details([w])]);
  const study = i => W[i], refs = w ? (w.ref || []).map(study) : [], cby = w ? (w.cby || []).map(study) : [], rel = w ? (w.rel || []).map(study) : [];
  const sameTopic = w ? (w.top || []).map(study) : [], mine = new Set(w ? ngInsts(w) : []);
  const sameInst = mine.size ? W.filter(x => x !== w && ngInsts(x).some(i => mine.has(i))).sort(byCited).slice(0, 5) : [];
  await cards([refs, cby, rel, sameInst, sameTopic].flatMap(x => x.slice(0, 8)));
  if (!current()) return;
  if (!w) return notFound('#home', 'Search', 'Study not found');
  setTitle(short(w.t, 10));
  const insts = w.in;
  const instLine = insts.map(i => inst(i)[2] === 'NG' ? `<a href="${instHref(i)}">${esc(inst(i)[0])}</a>` : esc(inst(i)[0] + (inst(i)[2] ? ` (${inst(i)[2]})` : ''))).join(' · ');
  const authors = (w.au || []).map(a => esc(a[0]) + (a[1] ? `<a class="nki-orcid" href="https://orcid.org/${esc(a[1])}" aria-label="ORCID iD of ${esc(a[0])}">iD</a>` : '')).join(', ') + (w.an > 10 ? ` and ${w.an - 10} more` : '');
  const funders = (w.fd || []).map(i => `<a href="${funderHref(i)}">${esc(funder(i)[0])}</a>`).join(', ');
  const awards = (w.aw || []).map(([f, a]) => `${esc(funder(f)[0])}: ${esc(a)}`).join('; ');
  const sec = (title, arr, note) => `<section class="nki-panel"><h3 class="nki-h3">${title} <span class="nki-count">(${arr.length})</span></h3>${note ? `<p class="nki-hint">${note}</p>` : ''}${list(arr.slice(0, 8))}</section>`;
  const fact = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const firstCh = (w.ch || [])[0];
  const primary = w.oa ? 'oa' : (w.doi ? 'doi' : 'oax');
  view.innerHTML = `
  ${crumbs(firstCh ? [['#home', 'Search'], ['#' + firstCh, chName(firstCh)]] : [['#home', 'Search']], short(w.t))}
  <div class="nki-badges">${badge((w.ty || 'work').replace('-', ' ').replace(/^./, c => c.toUpperCase()))}${w.y ? badge(String(w.y)) : ''}${w.oa ? badge('Free to read', 'success') : ''}${w.tf ? badge('TETFund-funded', 'info') : ''}</div>
  <h1 class="nki-h1${w.t.length > 90 ? ' nki-h1--long' : ''}" style="margin-top:var(--nds-spacing-200)">${esc(w.t)}</h1>
  <p class="nki-authors">${authors || '<span class="nki-count">Authors not listed</span>'}</p>
  <p class="nki-meta">${instLine}</p>
  <div class="nki-actions">
    ${w.oa ? btnLink(esc(w.oa), 'Read it free', 'primary', true) : ''}
    ${w.doi ? btnLink('https://doi.org/' + esc(w.doi), "Publisher's page", primary === 'doi' ? 'primary' : 'secondary', true) : ''}
    ${btnLink('https://openalex.org/' + esc(w.id), 'Full record on OpenAlex', primary === 'oax' ? 'primary' : 'tertiary', true)}
  </div>
  <div class="nki-grid" style="margin-top:0">
    <section><h2 class="nki-h2">Abstract</h2><p class="nki-abstract">${w.ab ? esc(w.ab) : '<span class="nki-count">OpenAlex has no abstract for this study.</span>'}</p></section>
    <aside class="nki-panel"><h2 class="nki-h2">Details</h2><dl class="nki-facts">
      ${w.v ? fact('Published in', esc(w.v)) : ''}${w.d ? fact('Date', esc(niceDate(w.d))) : ''}${w.doi ? fact('DOI', esc(w.doi)) : ''}
      ${fact('Cited', `${fmt(w.c)} times in OpenAlex; ${cby.length} by studies in this index`)}
      ${fact('References', `${fmt(w.refn || 0)}; ${refs.length} in this index`)}
      ${w.tp ? fact('Topic', esc(w.tp)) : ''}${(w.kw || []).length ? fact('Keywords', esc(w.kw.join(', '))) : ''}
      ${fact('Funders', funders || '<span class="nki-count">None recorded</span>')}${awards ? fact('Grant numbers', awards) : ''}
    </dl></aside>
  </div>
  <h2 class="nki-h2 nki-block">Linked records</h2>
  <p class="nki-hint">Joined by OpenAlex identifiers. Only records in this version of the index are listed.</p>
  <div class="nki-two" style="margin-top:var(--nds-spacing-200)">
    ${sec('Cited by', cby)}${sec('Cites', refs)}
    ${sec('Related', rel, 'Chosen by OpenAlex from shared topics.')}${sec('Same Nigerian institution', sameInst)}
    ${sec('Same topic', sameTopic)}
  </div>`;
}

async function institution(oaid, current) {
  await links();
  const ix = T.insts.findIndex(x => (x[3] || '').toLowerCase() === oaid);
  if (ix < 0) return current() && notFound('#home', 'Search', 'Institution not found');
  const [name, ror, cc] = inst(ix);
  const recs = W.filter(w => w.in.some(i => canon[i] === canon[ix]));
  const top = recs.slice().sort(byCited).slice(0, 25);
  await cards(top);
  if (!current()) return;
  setTitle(name);
  const chs = counts(recs, w => w.ch || []);
  const fd = counts(recs, w => w.fd || []);
  view.innerHTML = `
  ${crumbs([['#home', 'Search']], name)}
  <p class="nki-overline">Institution · ${esc(cc === 'NG' ? 'Nigeria' : cc)}</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  <p class="nki-meta">${ror ? `<a href="https://ror.org/${esc(ror)}">ROR ${esc(ror)}</a> · ` : ''}<a href="https://openalex.org/${esc(T.insts[ix][3])}">OpenAlex record</a></p>
  ${figures([[fmt(recs.length), 'studies in this sample'], [fmt(chs.length), 'national challenges in those studies']], `Source: OpenAlex, ${esc(niceDate(M.harvested))}. This is a sample, not the institution’s full output. <a href="https://openalex.org/${esc(T.insts[ix][3])}">See all its work on OpenAlex</a>${cc === 'NG' ? ' or <a href="#reports">ask for a full report</a>' : ''}.`)}
  <div class="nki-two">
    ${panel('Challenges', chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="nki-empty">None tagged.</p>')}
    ${panel('Funders', table('Funders of ' + name, fd.slice(0, 10), funderHref, i => funder(i)[0], 'Funder'))}
  </div>
  <div class="nki-block">${panel('Its studies in this index', list(top))}</div>`;
}

async function funders(current) {
  await links();
  if (!current()) return;
  setTitle('Funders');
  const fd = counts(W, w => w.fd || []);
  view.innerHTML = `
  <h1 class="nki-h1">Who pays for Nigerian research</h1>
  <p class="nki-lead">Funders are listed only where a study records them, so most Nigerian studies show none. This is the gap that grant numbers on every output would close.</p>
  ${figures([[fmt((M.totals || {}).tetfund), 'studies in OpenAlex that record TETFund funding'], [fmt(W.filter(w => w.tf).length), 'of those are in this index'], [fmt(W.filter(w => (w.fd || []).length).length), 'studies in this index name any funder']], `Source: OpenAlex, ${esc(niceDate(M.harvested))}.`)}
  <div class="nki-actions">${btnLink('#funder-f4320325463', "Open TETFund's page", 'primary')}${btnLink('#scan', 'See the duplication scan')}</div>
  ${panel('Funders named most often in this index', table('Funders named most often', fd.slice(0, 30), funderHref, i => funder(i)[0], 'Funder'))}`;
}

async function funderView(fid, current) {
  await links();
  const ix = T.funders.findIndex(x => (x[1] || '').toLowerCase() === fid);
  if (ix < 0) return current() && notFound('#funders', 'Funders', 'Funder not found');
  const [name, oid] = funder(ix);
  const recs = W.filter(w => (w.fd || []).includes(ix) || (oid === 'F4320325463' && w.tf));
  const chs = counts(recs, w => w.ch || []);
  const ng = counts(recs, w => ngInsts(w));
  const top = recs.slice().sort(byCited).slice(0, 10), fresh = recs.slice().sort(byNew).slice(0, 10);
  await cards([...top, ...fresh]);
  if (!current()) return;
  setTitle(name);
  const awards = new Set(recs.flatMap(w => (w.aw || []).filter(a => a[0] === ix).map(a => a[1])));
  const figs = [[fmt(recs.length), 'studies in this index'], [fmt(awards.size), 'grant numbers recorded'], [fmt(ng.length), 'Nigerian institutions funded']];
  view.innerHTML = `
  ${crumbs([['#funders', 'Funders']], name)}
  <p class="nki-overline">Funder</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  <p class="nki-meta"><a href="https://openalex.org/${esc(oid)}">This funder on OpenAlex</a>${oid === 'F4320325463' ? ' · <a href="#scan">Duplication scan of its studies</a>' : ''}</p>
  ${figures(figs, oid === 'F4320325463' ? `Source: OpenAlex, ${esc(niceDate(M.harvested))}. OpenAlex holds ${fmt((M.totals || {}).tetfund)} studies recording this funder.` : `Source: OpenAlex, ${esc(niceDate(M.harvested))}.`)}
  <div class="nki-two">
    ${panel('Challenges it funds', chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="nki-empty">None of its studies here are tagged to a challenge.</p>')}
    ${panel('Institutions it funds', table('Institutions funded by ' + name, ng.slice(0, 12), instHref, i => inst(i)[0], 'Institution'))}
  </div>
  <div class="nki-two">${panel('Most cited', list(top))}${panel('Newest', list(fresh))}</div>`;
}

function match() {
  setTitle('Match a problem');
  view.innerHTML = `
  <p class="nki-overline">Match a problem</p>
  <h1 class="nki-h1">Find the closest earlier studies</h1>
  <p class="nki-lead">Describe the study you plan, or the problem you want solved, in plain words. The index finds the closest Nigerian studies and the institutions and researchers behind them, so you can build on the work or team up instead of repeating it.</p>
  <form id="mform" class="nki-match">
    <div class="nds-textarea">
      <div class="nds-textarea__label-row"><label class="nds-textarea__label" for="mq">Describe the study or problem</label></div>
      <textarea class="nds-textarea__control" id="mq" rows="4" aria-describedby="mq-hint">${esc(state.match)}</textarea>
      <p class="nds-textarea__hint" id="mq-hint">One or two sentences. For example: cut tomato losses between farm and market.</p>
    </div>
    <div class="nki-actions" style="margin-bottom:0"><button class="nds-button nds-button--primary nds-button--md" type="submit">Check</button></div>
    <p class="nki-hint">It searches the ${fmt(M.records)} records in this index, a sample of the ${fmt(M.openalexNigeria)} Nigerian works in OpenAlex. It matches words, not meaning. No match does not mean the study has not been done. Theses from NERD and NAPiD, TETFund grants and NOTAP patents join once their owners connect them.</p>
  </form>
  ${tryButtons('data-mx', ['Cut tomato losses between farm and market', 'Keep rural health centres powered at night', 'A cheap test for aflatoxin in stored maize'])}
  <div id="mres" aria-live="polite"></div>`;
  const ta = document.getElementById('mq');
  document.getElementById('mform').addEventListener('submit', e => { e.preventDefault(); state.match = ta.value; matches(); });
  ta.addEventListener('input', () => { state.match = ta.value; });
  view.querySelectorAll('[data-mx]').forEach(b => b.addEventListener('click', () => { ta.value = state.match = b.dataset.mx; matches(); }));
  if (state.match) matches();
}

function matches() {
  const mine = ++asked, box = document.getElementById('mres');
  if (!tokens(state.match).length) { box.innerHTML = ''; return; }
  const slow = setTimeout(() => { if (mine === asked) box.innerHTML = '<p class="nki-hint">Searching…</p>'; }, 300);
  return showMatches(box, () => mine === asked && box.isConnected).catch(e => {
    if (mine !== asked || !box.isConnected) return;
    if (e instanceof Updated) return matches();
    box.innerHTML = failed('match-retry');
    document.getElementById('match-retry').addEventListener('click', matches);
  }).finally(() => clearTimeout(slow));
}
async function showMatches(box, current) {
  await Promise.all([words(state.match), links()]);
  if (!current()) return;
  const s = score(state.match, false);
  const top = W.map((_, i) => i).filter(i => s[i] > 0).sort((a, b) => s[b] - s[a]).slice(0, 40).map(i => W[i]);
  await cards(top);
  if (!current()) return;
  const scholar = `<a href="${esc('https://scholar.google.com/scholar?q=' + encodeURIComponent(state.match + ' Nigeria'))}">Google Scholar<span class="nds-sr-only"> (opens another site)</span></a>`;
  if (!top.length) { box.innerHTML = `<p class="nki-empty">None of the ${fmt(M.records)} studies in this index share those words. That does not show Nigeria has not studied it. Try simpler words, or search ${scholar}.</p>`; return; }
  const share = M.openalexNigeria ? (100 * M.records / M.openalexNigeria).toFixed(2) : '';
  const ng = counts(top, w => ngInsts(w));
  const ppl = topPeople(top).slice(0, 10);
  box.innerHTML = `
  <p class="nki-hint nki-coverage">Searched ${fmt(M.records)} of ${fmt(M.openalexNigeria)} Nigerian works in OpenAlex${share ? ` (${share}%)` : ''}. Before you decide a study is new, also search ${scholar} for these words.</p>
  <div class="nki-grid">
    ${panel('Closest Nigerian studies', list(top.slice(0, 12)), 'Read these first: if one already answers your question, build on it.')}
    <div class="nki-stack">
      ${panel('Institutions working on it', table('Institutions working on this problem', ng.slice(0, 10), instHref, i => inst(i)[0], 'Institution'), 'From the 40 closest studies.')}
      ${panel('Researchers who have worked on it', peopleList(ppl), 'Nigerian-based authors who appear most often in the 40 closest studies: possible partners.')}
    </div>
  </div>`;
}

/* ---------- duplication scan (data/scan.json) ---------- */
let S = null, scanAll = false;
function study(x) {
  const local = byId.has(x.id);
  const href = local ? '#' + x.id.toLowerCase() : x.url;
  return `<div class="nki-pair__study"><p class="nki-pair__title"><a href="${esc(href)}">${esc(x.t)}</a>${local ? '' : '<span class="nds-sr-only"> (opens another site)</span>'}</p>
  <p class="nki-meta">${esc(x.y || '')}${(x.inst || []).length ? ' · ' + esc(x.inst.join(', ')) : ''}</p>
  ${(x.f || []).length ? `<p class="nki-meta">Funders credited: ${esc(x.f.join(', '))}</p>` : ''}</div>`;
}
const pairItem = p => `<li class="nki-pair"><div class="nki-pair__head">${p.very ? badge('Very similar', 'warning') : badge('Closely related')}${p.cross ? badge('Different funders', 'info') : ''}<span class="nki-meta">Score ${p.s.toFixed(2)}</span></div>
  <div class="nki-pair__studies">${study(p.a)}${study(p.b)}</div></li>`;
async function scanView(current = () => true) {
  if (!S) {
    try { [S] = await Promise.all([getJSON('data/scan.json'), core()]); } catch (e) {
      if (e instanceof Updated) throw e;
      if (!current()) return;
      setTitle('Duplication scan');
      view.innerHTML = `${crumbs([['#funders', 'Funders']], 'Duplication scan')}<div class="nds-alert nds-alert--info nds-alert--default" role="status"><div class="nds-alert__inner"><p class="nds-alert__title">The scan is not available right now</p><p class="nds-alert__message">It is rebuilt every night. Try again later.</p></div></div>`;
      return;
    }
  }
  await core();
  if (!current()) return;
  setTitle('Duplication scan');
  const very = S.pairs.filter(p => p.very), rel = S.pairs.filter(p => !p.very);
  const relShown = scanAll ? rel : rel.slice(0, 10);
  const funders = S.funders || [], cross = (S.counts.crossVery || 0) + (S.counts.crossRelated || 0);
  const funderTable = `<div class="nds-data-table nki-table"><div class="nds-data-table__scroll" role="region" aria-label="Funders in the scan" tabindex="0"><table class="nds-data-table__table">
    <caption class="nds-sr-only">Funders in the scan</caption>
    <thead><tr><th scope="col" class="nds-data-table__col--text">Funder</th><th scope="col" class="nds-data-table__col--numeric nki-num">Studies compared</th></tr></thead>
    <tbody>${funders.map(f => `<tr><th scope="row">${esc(f.name)}</th><td class="nds-data-table__cell--numeric">${fmt(f.n)}</td></tr>`).join('')}</tbody></table></div></div>`;
  view.innerHTML = `
  ${crumbs([['#funders', 'Funders']], 'Duplication scan')}
  <p class="nki-overline">Duplication scan · version 0.3</p>
  <h1 class="nki-h1">Similar funded studies by different teams</h1>
  <p class="nki-lead">This scan compares the titles and abstracts of studies that record funding from a Nigerian funder, such as TETFund, PTDF or a university’s own research grant, and lists pairs by different teams that use very similar words. Similar is not the same: repeating a study in another place can be good science. Each pair is a prompt for experts to look, not a finding of wrongdoing.</p>
  ${figures([[fmt(S.scanned), 'studies credited to Nigerian funders compared'], [fmt(S.counts.very), 'pairs from different institutions are very similar'], [fmt(S.counts.related), 'more pairs are closely related'], [fmt(cross), 'of these pairs have no Nigerian funder in common']], `Source: OpenAlex, ${esc(niceDate(S.run))}. Automatic scan, not yet checked by subject experts.`)}
  <p class="nki-hint">Are you an author of a study listed here? Email <a href="mailto:auwal@auwalmusa.com">auwal@auwalmusa.com</a> to add context or ask for a correction.</p>
  ${panel('Very similar, different teams', very.length ? `<ul class="nki-pairs">${very.map(pairItem).join('')}</ul>` : '<p class="nki-empty">No pairs at this level tonight.</p>', `Score ${S.cutoffs.very.toFixed(2)} or above. “Different funders” means the two studies share no Nigerian funder.`)}
  <div class="nki-block">${panel('Closely related, different teams', rel.length ? `<ul class="nki-pairs">${relShown.map(pairItem).join('')}</ul>${rel.length > 10 ? `<button type="button" class="nds-button nds-button--secondary nds-button--md" id="scan-more">${scanAll ? 'Show fewer' : `Show all ${fmt(rel.length)}`}</button>` : ''}` : '<p class="nki-empty">No pairs at this level tonight.</p>', `Score ${S.cutoffs.related.toFixed(2)} to ${S.cutoffs.very.toFixed(2)}: related topics or methods, worth a look.`)}</div>
  <div class="nki-two">
    ${panel('How the scan works', `<ol class="nki-list">
      <li>It takes every study in OpenAlex that records funding from one of the funders OpenAlex places in Nigeria and has a Nigerian institution (${fmt(S.credited)}).</li>
      <li>It keeps research outputs with an English abstract of at least 50 words (${fmt(S.scanned)}).</li>
      <li>It weights the words in each title and abstract (TF-IDF) and scores every pair from 0 (nothing in common) to 1 (identical) by cosine similarity.</li>
      <li>It leaves out pairs that share an author or an institution, or where one institution is part of the other, such as a university and its teaching hospital. These are usually one team’s follow-up work, or versions of one paper.</li>
      <li>It marks a pair “Different funders” when the two studies share no Nigerian funder.</li>
      <li>The cut-offs were set by reading the pairs in each band.</li></ol>
      <p class="nki-hint">The method follows Garner and colleagues, who used text comparison to find overlapping awards among about half a million US grant summaries (<a href="https://doi.org/10.1038/493599a">Nature, 2013</a>). TF-IDF weighting comes from <a href="https://doi.org/10.1016/0306-4573(88)90021-0">Salton and Buckley, 1988</a>.</p>`)}
    ${panel('Limits of version 0.3', `<ul class="nki-list">
      <li>It sees only studies that record a Nigerian funder in OpenAlex. Much funded work does not, so the true overlap is likely higher.</li>
      <li>It compares words, not meaning. Studies that describe the same work in different words are missed.</li>
      <li>Similar is not the same. Each pair needs a subject expert to judge it.</li>
      <li>It looks at published papers. The check that saves money comes before funding: new proposals against funders’ past awards and NERD’s theses (planned for the pilot).</li>
      <li>Author and institution records in OpenAlex are sometimes split, so a few pairs may still be one team.</li>
      <li>It runs again every night, so the numbers can change slightly.</li></ul>`)}
  </div>
  <div class="nki-block">${panel('Funders in the scan', funderTable, `${fmt(funders.length)} funders based in Nigeria have at least one study in the scan. A study can name more than one funder.`)}</div>`;
  document.getElementById('scan-more')?.addEventListener('click', () => { scanAll = !scanAll; scanView(); });
}

function sources() {
  setTitle('How it works');
  const rows = [
    ['OpenAlex', `Research worldwide; ${fmt(M.openalexNigeria)} works with a Nigerian institution`, badge('Connected', 'success', 'success'), `${fmt(M.records)} records, ${M.refresh === 'nightly' ? 'refreshed every night, last on' : 'taken on'} ${esc(niceDate(M.harvested))}`],
    ['NigeriaRxiv', 'Nigerian preprints, with DOIs', badge('Ready to connect', 'info', 'info'), 'Through its OAI-PMH feed; no records until the pilot opens'],
    ['NIRIS (NgREN)', 'University repositories: theses, papers, datasets', badge('Not connected'), 'Needs agreement with NgREN'],
    ['NERD and NAPiD', 'Student works, theses and indexed journals', badge('Not connected'), 'Needs agreement with the owners'],
    ['TETFund', 'Research grant awards', badge('Not connected'), 'Needs TETFund’s list of awards with grant numbers'],
    ['NOTAP', 'Patents and technology transfer', badge('Not connected'), 'Needs NOTAP’s list of university inventions'],
  ];
  view.innerHTML = `
  <p class="nki-overline">How it works</p>
  <h1 class="nki-h1">Records become results in four steps</h1>
  <p class="nki-lead">The index collects nothing new. It reuses records that already exist, links each study to the people, places and money behind it, and turns that into answers for researchers, funders, entrepreneurs and the Ministry. Every record links back to its source.</p>
  ${steps()}
  <div class="nki-two">
    ${panel('What it is for', `<ul class="nki-list">
      <li><b>Researchers and supervisors:</b> see the closest earlier Nigerian studies before a study starts, and find partners in other universities.</li>
      <li><b>Funders such as TETFund:</b> see the studies that credit them and spot <a href="#scan">similar funded studies</a>; once award lists are connected, see what each grant produced and which projects are ready for their next stage on the TRL 1 to 9 scale (planned).</li>
      <li><b>Entrepreneurs and industry:</b> find the research, experts and institutions behind an idea, then an introduction through a technology transfer office.</li>
      <li><b>Policy makers:</b> see who works on each national challenge, and where the gaps are.</li></ul>`)}
    ${panel('How it fits with national systems', `<ul class="nki-list">
      <li>NERD holds Nigeria’s academic records, and NAPiD indexes its journals.</li>
      <li>RICC, the Ministry’s research commercialisation committee, is designing how research reaches the market.</li>
      <li>The index is designed to link these records, not to replace or copy them. It reads metadata and abstracts only.</li>
      <li>No public body has endorsed this index. Connections need each owner’s agreement.</li></ul>`)}
  </div>
  <h2 class="nki-h2 nki-block">Where the records come from</h2>
  <div class="nds-data-table nki-table nki-sources">
    <div class="nds-data-table__scroll" role="region" aria-label="Where the records come from" tabindex="0"><table class="nds-data-table__table">
    <caption class="nds-sr-only">Where the records come from</caption>
    <thead><tr><th scope="col" class="nds-data-table__col--text nds-data-table__col--lead">Source</th><th scope="col" class="nds-data-table__col--text">What it holds</th><th scope="col" class="nds-data-table__col--text">Status</th><th scope="col" class="nds-data-table__col--text">In this version</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody></table></div>
  </div>
  <div class="nki-two">
    ${panel('How records were chosen', `<ul class="nki-list">
      <li>Each study has at least one author at a Nigerian institution and fewer than 40 authors. Studies in the ten challenges also mention Nigeria in their title or abstract; studies that record TETFund funding are included without that rule.</li>
      <li>A study joins a challenge through OpenAlex’s Sustainable Development Goal tags (energy, food, water, climate, education, jobs) or through keywords (diseases, maternal health, oil pollution, security).</li>
      <li>For each challenge: up to 400 of the most-cited studies since 2010 and the 200 newest. Plus 600 studies that record TETFund funding.</li></ul>`)}
    ${panel('Limits of version 0.3', `<ul class="nki-list">
      <li>Tagging is automatic, so some studies sit under the wrong challenge. Moderators would correct this.</li>
      <li>${M.refresh === 'nightly' ? 'It refreshes from OpenAlex every night, so new studies appear the next day.' : 'This copy is a snapshot. The live site refreshes every night.'}</li>
      <li>Matching uses words, not meaning, and funders appear only where studies record them.</li>
      <li>Technology readiness levels and plain-language summaries need funders and editors, so they come later.</li></ul>`)}
  </div>`;
}

/* ---------- masthead: phone layout, menu, header search, notice ---------- */
const masthead = document.getElementById('masthead'), lockup = document.getElementById('lockup');
const menuBtn = document.getElementById('menu-btn'), menu = document.getElementById('mnav'), menuLabel = document.getElementById('menu-label');
function setMenu(open, focusBack) {
  menu.hidden = !open; menuBtn.setAttribute('aria-expanded', String(open)); menuLabel.textContent = open ? 'Close' : 'Menu';
  if (!open && focusBack) menuBtn.focus();
}
const wide = matchMedia('(min-width: 768px)');
function layout() {
  const d = wide.matches;
  masthead.classList.toggle('nds-header--desktop', d); masthead.classList.toggle('nds-header--mobile', !d);
  lockup.classList.toggle('nds-lockup--desktop', d); lockup.classList.toggle('nds-lockup--mobile', !d);
  if (d) setMenu(false);
}
layout();
wide.addEventListener('change', layout);
menuBtn.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) setMenu(false, true); });
document.getElementById('hsearch').addEventListener('submit', e => {
  e.preventDefault();
  const hq = document.getElementById('hq');
  Object.assign(state, {q: hq.value, ch: '', since: '', oa: false, sort: 'rel'}); shown = 20; hq.value = '';
  if (location.hash === '#home' || !location.hash) home(); else location.hash = 'home';
});
try { if (sessionStorage.getItem('nki-notice') === 'closed') document.getElementById('notice').hidden = true; } catch (e) {}
document.getElementById('notice-close').addEventListener('click', () => {
  document.getElementById('notice').hidden = true;
  try { sessionStorage.setItem('nki-notice', 'closed'); } catch (e) {}
  document.getElementById('main').focus();
});

const MAIL = '<a href="mailto:auwal@auwalmusa.com">auwal@auwalmusa.com</a>';

function reports() {
  setTitle('Research reports');
  view.innerHTML = `
  <h1 class="nki-h1">Research reports for universities</h1>
  <p class="nki-lead">Search is free for everyone. Universities can also ask for a report on their own research, prepared for them and checked by a person.</p>
  <div class="nki-actions">${btnLink('mailto:auwal@auwalmusa.com?subject=Research%20report', 'Email to ask for a report', 'primary')}</div>
  <p class="nki-hint">Or write to ${MAIL}. Tell us your university and what you need the report for.</p>
  <div class="nki-two">
    ${panel('What a report covers', `<ul class="nki-list">
      <li>Research output, growth and citations, compared with Nigeria as a whole.</li>
      <li>Strongest fields, partners and funders.</li>
      <li>Work on ten national challenges.</li>
      <li>Records that look wrong: works credited to the wrong university or funder, and works with no DOI.</li>
      <li>The research measures used in the national university ranking, and what to put right first.</li></ul>`)}
    ${panel('What to expect', `<ul class="nki-list">
      <li>Reports draw on a university’s wider record in OpenAlex, not only the ${fmt(M.records)} studies you can search here.</li>
      <li>Every report states its sources, its date and its limits.</li>
      <li>A report can help a university prepare its evidence. It cannot promise a higher rank.</li>
      <li>Payment never changes search results, the duplication scan or how a university appears on this site.</li>
      <li>This service is independent. It is not linked to NiTERAC, NUC, TETFund or the Ministry of Education.</li></ul>`)}
  </div>`;
}

function about() {
  setTitle('About and contact');
  view.innerHTML = `
  <h1 class="nki-h1">About and contact</h1>
  <p class="nki-lead">The Nigeria Knowledge Index helps people find Nigerian research, the people behind it and who paid for it, before new money is spent.</p>
  <div class="nki-two">
    ${panel('Who runs it', `<p>Auwal Musa created the index and maintains it. It is an independent project. It is not a government service, and no public body has endorsed it.</p>
      <p>The <a href="https://github.com/auwalmusa/nigeria-knowledge-index">source code</a> is open, so anyone can check how it works. To cite the index, use its <a href="https://doi.org/10.5281/zenodo.25665293">DOI on Zenodo</a>.</p>`)}
    ${panel('Contact', `<p>Email ${MAIL} to:</p><ul class="nki-list">
      <li>correct a record or add context to a pair in the <a href="#scan">duplication scan</a>;</li>
      <li>ask for a <a href="#reports">research report</a>;</li>
      <li>suggest a source of records or a partnership.</li></ul>
      <p>If the mistake is in OpenAlex itself, we can show you what to ask them to correct.</p>`)}
  </div>
  <div class="nki-block">${panel('What you can and cannot find here', `<p>Search holds ${fmt(M.records)} studies: the most cited and newest for each of ten national challenges, and a set that records TETFund funding. OpenAlex lists ${fmt(M.openalexNigeria)} works with a Nigerian institution. If a study is not here, it may still exist. <a href="#sources">How records were chosen</a></p>`)}</div>`;
}

function privacy() {
  setTitle('Privacy');
  view.innerHTML = `
  <h1 class="nki-h1">Privacy</h1>
  <p class="nki-lead">You can use this site without an account. It sets no cookies and uses no advertising or visitor tracking.</p>
  <div class="nki-two">
    ${panel('When you visit', `<ul class="nki-list">
      <li>Your searches run in your own browser. We do not receive or store them.</li>
      <li>To search, your browser downloads small files from GitHub. Some are named after the first two or three letters of your words, so GitHub can see those letters.</li>
      <li>If you close the notice at the top, your browser remembers that until you close the tab.</li>
      <li>GitHub hosts the site and records visitors’ IP addresses for security. See the <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub privacy statement</a>.</li>
      <li>Links to other sites, such as OpenAlex and journals, follow those sites’ own rules.</li>
      <li>If you email us, we use your message only to reply and to deal with your request.</li></ul>`)}
    ${panel('If you are a researcher listed here', `<ul class="nki-list">
      <li>The site shows names, institutions, ORCID iDs and publications that are already public in OpenAlex.</li>
      <li>We use them to help people find research and the people behind it.</li>
      <li>To correct or remove something about you, email ${MAIL}. Say which record, and we will look into it. OpenAlex may also need to correct its own copy.</li></ul>`)}
  </div>
  <p class="nki-meta">Last changed on 29 December 2026.</p>`;
}

/* ---------- routing and start-up ---------- */
let routed = false, visit = 0;
const LOADING = '<p class="nki-loading" role="status"><svg aria-hidden="true" focusable="false"><use href="#nds-icon-spinner"></use></svg><span>Loading…</span></p>';
const failed = id => `<div class="nds-alert nds-alert--error nds-alert--default" role="alert"><div class="nds-alert__inner"><p class="nds-alert__title">This could not load</p><p class="nds-alert__message">Check your connection, then try again.</p></div></div>
  <div class="nki-actions"><button type="button" class="nds-button nds-button--secondary nds-button--md" id="${id}">Try again</button></div>`;
async function route() {
  const h = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  const nav = ['match', 'funders', 'sources', 'reports', 'about'].includes(h) ? h : (!h || h === 'home' ? 'home' : '');
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === nav;
    a.toggleAttribute('aria-current', false); if (on) a.setAttribute('aria-current', 'page');
    a.classList.toggle('nds-primary-nav__link--current', on && a.classList.contains('nds-primary-nav__link'));
    a.parentElement.classList.toggle('nds-primary-nav__mobile-row--current', on && a.classList.contains('nds-primary-nav__mobile-link'));
  });
  document.body.classList.toggle('nki-on-home', nav === 'home');
  const mine = ++visit, current = () => mine === visit;
  asked++;  // a search still running belongs to the page being left
  const page = CH.has(h) ? () => challenge(h, current)
    : /^w\d+$/.test(h) ? () => record(h, current)
    : /^inst-i\d+$/.test(h) ? () => institution(h.slice(5), current)
    : /^funder-f\d+$/.test(h) ? () => funderView(h.slice(7), current)
    : h === 'funders' ? () => funders(current)
    : h === 'scan' ? () => scanView(current)
    : {match, sources, reports, about, privacy}[h] || home;
  const slow = setTimeout(() => { if (current()) view.innerHTML = LOADING; }, 300);
  try {
    try { await page(); } catch (e) {
      if (!(e instanceof Updated) || !current()) throw e;
      await page();
    }
  } catch (e) {
    if (!current()) return;
    view.innerHTML = failed('page-retry');
    document.getElementById('page-retry').addEventListener('click', route);
  } finally { clearTimeout(slow); }
  if (!current()) return;
  if (routed) { scrollTo(0, 0); document.getElementById('main').focus({preventScroll: true}); }
  routed = true;
}

async function start() {
  try { useMeta(await getJSON('data/meta.json')); } catch (e) {
    view.innerHTML = failed('start-retry');
    document.getElementById('start-retry').addEventListener('click', start);
    return;
  }
  addEventListener('hashchange', route);
  route();
}

start();
}
