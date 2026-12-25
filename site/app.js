/* Nigeria Knowledge Index, version 0.1. Pages use the Nigerian Design System (assets/nds).
   Record: data/works.json, a snapshot from OpenAlex. Link: references, citations,
   related works, institutions and funders joined by their OpenAlex identifiers.
   Use: "Match a problem" ranks studies, institutions and researchers for a problem. */
{
const view = document.getElementById('view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const fmt = n => Number(n || 0).toLocaleString('en-GB');
const niceDate = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString('en-GB', {day: 'numeric', month: 'long', year: 'numeric'}) : ''; };
const state = {q: '', ch: '', since: '', oa: false, sort: 'rel', match: ''};
let W = [], T = {insts: [], funders: []}, M = {}, byId = new Map(), citedBy = new Map(), CH = new Map();
let postings = new Map(), docLen = [], avgLen = 1, vocab = [], shown = 20;

/* ---------- search engine (BM25 over title, keywords, topic, abstract) ---------- */
const STOP = new Set('a an the of and or in on for to with by from at as is are was were be been this that these those its it into than via among within'.split(' '));
const tokens = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 1 && !STOP.has(w))
  .map(w => w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));

function buildIndex() {
  const tmp = new Map();
  W.forEach((w, i) => {
    const tf = new Map();
    const add = (text, wt) => tokens(text).forEach(t => tf.set(t, (tf.get(t) || 0) + wt));
    add(w.t, 3); add((w.kw || []).join(' '), 2); add(w.tp, 1.5); add(w.ab, 1);
    let len = 0;
    tf.forEach((v, t) => { len += v; if (!tmp.has(t)) tmp.set(t, []); tmp.get(t).push(i, v); });
    docLen[i] = len;
  });
  postings = tmp;
  avgLen = docLen.reduce((a, b) => a + b, 0) / Math.max(1, W.length);
  vocab = [...postings.keys()].sort();
}

function expand(tok) {  // the last word typed can be unfinished: match words that start with it
  if (postings.has(tok) || tok.length < 3) return [tok];
  let lo = 0, hi = vocab.length;
  while (lo < hi) { const m = (lo + hi) >> 1; vocab[m] < tok ? lo = m + 1 : hi = m; }
  const out = [];
  for (let i = lo; i < vocab.length && vocab[i].startsWith(tok) && out.length < 25; i++) out.push(vocab[i]);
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
        s[i] += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * docLen[i] / avgLen));
      }
    });
  });
  return s;
}

/* ---------- helpers ---------- */
const inst = i => T.insts[i] || ['', '', '', ''];
const funder = i => T.funders[i] || ['', ''];
let canon = [];  // one entry per institution name: OpenAlex sometimes lists the same institution under two ids
const ngInsts = w => [...new Set((w.au || []).flatMap(a => a[2] || []).filter(i => inst(i)[2] === 'NG').map(i => canon[i] ?? i))];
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

/* ---------- NDS building blocks (markup from the Nigerian Design System templates) ---------- */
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
function home() {
  setTitle('');
  const tot = M.totals || {};
  const rows = M.challenges.map(([s, n]) => [`#${s}`, n, tot[s] || 0]).sort((a, b) => b[2] - a[2]);
  const chOpts = [['', 'All challenges'], ...M.challenges.map(([s, n]) => [s, n]), ['tf', 'Funded by TETFund']];
  view.innerHTML = `
  <h1 class="nki-h1">Nigerian research, organised by the problems it addresses</h1>
  <p class="nki-lead">Search ${fmt(W.length)} studies about Nigeria's national challenges, see who is working on each one, and follow the links between studies, institutions and funders.</p>
  <div class="nki-search">
    <form class="nds-text-input nds-text-input--search" role="search" id="sform">
      <label class="nds-text-input__label" for="q">Search studies</label>
      <div class="nds-text-input__control-wrap">
        <input class="nds-text-input__control" type="search" id="q" autocomplete="off" placeholder="Solar mini-grid, aflatoxin, Lassa fever" value="${esc(state.q)}">
        <button type="submit" class="nds-text-input__search-action" aria-label="Search"><svg class="nds-text-input__search-icon" aria-hidden="true" focusable="false"><use href="#nds-icon-search"></use></svg></button>
      </div>
    </form>
    <div class="nki-filters">
      ${select('ch', 'Challenge', chOpts)}
      ${select('since', 'Published', [['', 'Any year'], ['2020', 'Since 2020'], ['2024', 'Since 2024']])}
      ${select('sort', 'Order', [['rel', 'Best match'], ['cited', 'Most cited'], ['new', 'Newest']])}
      <div class="nds-checkbox"><input class="nds-checkbox__input" type="checkbox" id="oa"${state.oa ? ' checked' : ''}><label class="nds-checkbox__label" for="oa"><span class="nds-checkbox__control" aria-hidden="true"></span><span class="nds-checkbox__text">Free to read only</span></label></div>
    </div>
  </div>
  ${tryButtons('data-ex', ['solar mini-grid', 'aflatoxin maize', 'Lassa fever', 'flooding', 'out-of-school children', 'oil spill remediation'])}
  <div class="nki-grid">
    <section aria-labelledby="rh"><h2 class="nki-h2" id="rh">Results</h2><p class="nki-hint" id="rcount" role="status"></p><div id="results"></div></section>
    <aside>${panel('Studies about Nigeria, by challenge', bars(rows, rows[0][2]), 'Every study in OpenAlex with a Nigerian institution that mentions Nigeria, tagged to a challenge automatically.')}</aside>
  </div>`;
  const q = document.getElementById('q');
  let timer;
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { state.q = q.value; shown = 20; results(); }, 120); });
  document.getElementById('sform').addEventListener('submit', e => { e.preventDefault(); state.q = q.value; results(); });
  for (const id of ['ch', 'since', 'sort']) document.getElementById(id).addEventListener('change', e => { state[id] = e.target.value; shown = 20; results(); });
  document.getElementById('oa').addEventListener('change', e => { state.oa = e.target.checked; shown = 20; results(); });
  view.querySelectorAll('[data-ex]').forEach(b => b.addEventListener('click', () => { q.value = state.q = b.dataset.ex; state.sort = 'rel'; document.getElementById('sort').value = 'rel'; shown = 20; results(); }));
  results();
}

function results() {
  const box = document.getElementById('results'), head = document.getElementById('rh'), count = document.getElementById('rcount');
  if (!box) return;
  const hasQ = tokens(state.q).length > 0;
  const s = hasQ ? score(state.q, true) : null;
  let idx = W.map((_, i) => i).filter(i => {
    const w = W[i];
    if (s && s[i] <= 0) return false;
    if (state.ch === 'tf' ? !w.tf : state.ch && !(w.ch || []).includes(state.ch)) return false;
    if (state.since && !(w.y >= +state.since)) return false;
    if (state.oa && !w.oa) return false;
    return true;
  });
  const sort = !hasQ && state.sort === 'rel' ? 'cited' : state.sort;
  idx.sort(sort === 'rel' ? (a, b) => s[b] - s[a] : sort === 'cited' ? (a, b) => W[b].c - W[a].c : (a, b) => byNew(W[a], W[b]));
  const filtered = hasQ || state.ch || state.since || state.oa;
  head.textContent = filtered ? 'Results' : 'Most-cited studies in this index';
  count.textContent = filtered ? `${fmt(idx.length)} ${idx.length === 1 ? 'study' : 'studies'} found` : `Showing the most cited first. Search or filter to narrow the list.`;
  box.innerHTML = list(idx.slice(0, shown).map(i => W[i])) + (idx.length > shown ? `<button type="button" class="nds-button nds-button--secondary nds-button--md nki-more" id="more">Show 20 more</button>` : '');
  document.getElementById('more')?.addEventListener('click', () => { shown += 20; results(); });
}

function challenge(slug) {
  const [, name, sdg] = CH.get(slug);
  setTitle(name);
  const recs = W.filter(w => (w.ch || []).includes(slug));
  const ng = counts(recs, w => ngInsts(w));
  const fd = counts(recs, w => w.fd || []);
  const oaShare = recs.length ? Math.round(100 * recs.filter(w => w.oa).length / recs.length) : 0;
  view.innerHTML = `
  ${crumbs([['#home', 'Search']], name)}
  <p class="nki-overline">National challenge · ${esc(sdg)}</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  ${figures([[fmt((M.totals || {})[slug]), 'studies about Nigeria in OpenAlex'], [fmt(ng.length), 'Nigerian institutions behind the studies in this index'], [oaShare + '%', 'of the studies in this index are free to read']],
    `Source: OpenAlex, ${esc(niceDate(M.harvested))}. This index holds the ${fmt(recs.length)} most cited and newest of them.`)}
  <div class="nki-actions">
    <button type="button" class="nds-button nds-button--primary nds-button--md" id="within">Search within this challenge</button>
    ${btnLink('#match', 'Match a problem in this area')}
  </div>
  <div class="nki-two">
    ${panel('Who is working on this', table('Nigerian institutions working on ' + name, ng.slice(0, 12), instHref, i => inst(i)[0], 'Institution'), 'Nigerian institutions, by number of studies in this index.')}
    ${panel('Who funds it', table('Funders of research on ' + name, fd.slice(0, 10), funderHref, i => funder(i)[0], 'Funder'), 'Where the study records its funder. Most Nigerian studies record none.')}
  </div>
  <div class="nki-two">${panel('Most cited', list(recs.slice().sort(byCited).slice(0, 10)))}${panel('Newest', list(recs.slice().sort(byNew).slice(0, 10)))}</div>`;
  document.getElementById('within').addEventListener('click', () => { Object.assign(state, {ch: slug, q: '', sort: 'cited'}); shown = 20; location.hash = 'home'; });
}

function notFound(back, label, title) {
  setTitle(title);
  view.innerHTML = `${crumbs([[back, label]], title)}<h1 class="nki-h1">${esc(title)}</h1><p class="nki-lead">It is not in this version of the index. Records join the index when OpenAlex next refreshes.</p>`;
}

function record(id) {
  const w = byId.get(id.toUpperCase());
  if (!w) return notFound('#home', 'Search', 'Study not found');
  setTitle(short(w.t, 10));
  const insts = [...new Set((w.au || []).flatMap(a => a[2] || []))];
  const instLine = insts.map(i => inst(i)[2] === 'NG' ? `<a href="${instHref(i)}">${esc(inst(i)[0])}</a>` : esc(inst(i)[0] + (inst(i)[2] ? ` (${inst(i)[2]})` : ''))).join(' · ');
  const authors = (w.au || []).map(a => esc(a[0]) + (a[1] ? `<a class="nki-orcid" href="https://orcid.org/${esc(a[1])}" aria-label="ORCID iD of ${esc(a[0])}">iD</a>` : '')).join(', ') + (w.an > 10 ? ` and ${w.an - 10} more` : '');
  const refs = (w.ref || []).map(x => byId.get(x)).filter(Boolean);
  const cby = (citedBy.get(w.id) || []).map(x => byId.get(x)).filter(Boolean).sort(byCited);
  const rel = (w.rel || []).map(x => byId.get(x)).filter(Boolean);
  const mine = new Set(ngInsts(w));
  const sameInst = mine.size ? W.filter(x => x !== w && ngInsts(x).some(i => mine.has(i))).sort(byCited).slice(0, 5) : [];
  const sameTopic = w.tp ? W.filter(x => x !== w && x.tp === w.tp).sort(byCited).slice(0, 5) : [];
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

function institution(oaid) {
  const ix = T.insts.findIndex(x => (x[3] || '').toLowerCase() === oaid);
  if (ix < 0) return notFound('#home', 'Search', 'Institution not found');
  const [name, ror, cc] = inst(ix);
  setTitle(name);
  const recs = W.filter(w => (w.au || []).some(a => (a[2] || []).some(i => (canon[i] ?? i) === (canon[ix] ?? ix))));
  const chs = counts(recs, w => w.ch || []);
  const fd = counts(recs, w => w.fd || []);
  view.innerHTML = `
  ${crumbs([['#home', 'Search']], name)}
  <p class="nki-overline">Institution · ${esc(cc === 'NG' ? 'Nigeria' : cc)}</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  <p class="nki-meta">${ror ? `<a href="https://ror.org/${esc(ror)}">ROR ${esc(ror)}</a> · ` : ''}<a href="https://openalex.org/${esc(T.insts[ix][3])}">All its work on OpenAlex</a></p>
  ${figures([[fmt(recs.length), 'studies in this index'], [fmt(chs.length), 'national challenges it works on']], `Source: OpenAlex, ${esc(niceDate(M.harvested))}.`)}
  <div class="nki-two">
    ${panel('Challenges', chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="nki-empty">None tagged.</p>')}
    ${panel('Funders', table('Funders of ' + name, fd.slice(0, 10), funderHref, i => funder(i)[0], 'Funder'))}
  </div>
  <div class="nki-block">${panel('Its studies in this index', list(recs.sort(byCited).slice(0, 25)))}</div>`;
}

function funders() {
  setTitle('Funders');
  const fd = counts(W, w => w.fd || []);
  view.innerHTML = `
  <h1 class="nki-h1">Who pays for Nigerian research</h1>
  <p class="nki-lead">Funders are listed only where a study records them, so most Nigerian studies show none. This is the gap that grant numbers on every output would close.</p>
  ${figures([[fmt((M.totals || {}).tetfund), 'studies in OpenAlex that record TETFund funding'], [fmt(W.filter(w => w.tf).length), 'of those are in this index'], [fmt(W.filter(w => (w.fd || []).length).length), 'studies in this index name any funder']], `Source: OpenAlex, ${esc(niceDate(M.harvested))}.`)}
  <div class="nki-actions">${btnLink('#funder-f4320325463', "Open TETFund's page", 'primary')}</div>
  ${panel('Funders named most often in this index', table('Funders named most often', fd.slice(0, 30), funderHref, i => funder(i)[0], 'Funder'))}`;
}

function funderView(fid) {
  const ix = T.funders.findIndex(x => (x[1] || '').toLowerCase() === fid);
  if (ix < 0) return notFound('#funders', 'Funders', 'Funder not found');
  const [name, oid] = funder(ix);
  setTitle(name);
  const recs = W.filter(w => (w.fd || []).includes(ix) || (oid === 'F4320325463' && w.tf));
  const chs = counts(recs, w => w.ch || []);
  const ng = counts(recs, w => ngInsts(w));
  const awards = new Set(recs.flatMap(w => (w.aw || []).filter(a => a[0] === ix).map(a => a[1])));
  const figs = [[fmt(recs.length), 'studies in this index'], [fmt(awards.size), 'grant numbers recorded'], [fmt(ng.length), 'Nigerian institutions funded']];
  view.innerHTML = `
  ${crumbs([['#funders', 'Funders']], name)}
  <p class="nki-overline">Funder</p>
  <h1 class="nki-h1">${esc(name)}</h1>
  <p class="nki-meta"><a href="https://openalex.org/${esc(oid)}">This funder on OpenAlex</a></p>
  ${figures(figs, oid === 'F4320325463' ? `Source: OpenAlex, ${esc(niceDate(M.harvested))}. OpenAlex holds ${fmt((M.totals || {}).tetfund)} studies recording this funder.` : `Source: OpenAlex, ${esc(niceDate(M.harvested))}.`)}
  <div class="nki-two">
    ${panel('Challenges it funds', chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="nki-empty">None of its studies here are tagged to a challenge.</p>')}
    ${panel('Institutions it funds', table('Institutions funded by ' + name, ng.slice(0, 12), instHref, i => inst(i)[0], 'Institution'))}
  </div>
  <div class="nki-two">${panel('Most cited', list(recs.slice().sort(byCited).slice(0, 10)))}${panel('Newest', list(recs.slice().sort(byNew).slice(0, 10)))}</div>`;
}

function match() {
  setTitle('Match a problem');
  view.innerHTML = `
  <h1 class="nki-h1">Match a problem to Nigerian research</h1>
  <p class="nki-lead">Describe a problem in plain words. The index finds the studies that share its words, then ranks the Nigerian institutions and researchers behind them. This version matches words; a later one will match by meaning.</p>
  <form id="mform" class="nki-match">
    <div class="nds-textarea">
      <div class="nds-textarea__label-row"><label class="nds-textarea__label" for="mq">Describe your problem</label></div>
      <textarea class="nds-textarea__control" id="mq" rows="4" aria-describedby="mq-hint">${esc(state.match)}</textarea>
      <p class="nds-textarea__hint" id="mq-hint">One or two sentences. For example: cut tomato losses between farm and market.</p>
    </div>
    <div class="nki-actions" style="margin-bottom:0"><button class="nds-button nds-button--primary nds-button--md" type="submit">Find matches</button></div>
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
  const box = document.getElementById('mres');
  if (!tokens(state.match).length) { box.innerHTML = ''; return; }
  const s = score(state.match, false);
  const top = W.map((_, i) => i).filter(i => s[i] > 0).sort((a, b) => s[b] - s[a]).slice(0, 40).map(i => W[i]);
  if (!top.length) { box.innerHTML = '<p class="nki-empty">No studies in this version share those words. Try simpler words.</p>'; return; }
  const ng = counts(top, w => ngInsts(w));
  const people = new Map();
  top.forEach(w => (w.au || []).forEach(a => {
    const nig = (a[2] || []).find(i => inst(i)[2] === 'NG');
    if (nig === undefined) return;
    const key = a[1] || a[0];
    const p = people.get(key) || {name: a[0], orcid: a[1], inst: nig, n: 0};
    p.n++; people.set(key, p);
  }));
  const ppl = [...people.values()].sort((a, b) => b.n - a.n).slice(0, 10);
  box.innerHTML = `
  <div class="nki-grid">
    ${panel('Most related studies', list(top.slice(0, 12)))}
    <div class="nki-stack">
      ${panel('Institutions working on it', table('Institutions working on this problem', ng.slice(0, 10), instHref, i => inst(i)[0], 'Institution'), 'From the 40 closest studies.')}
      ${panel('Researchers to contact', `<ol class="nki-people">${ppl.map(p => `<li><span>${esc(p.name)}${p.orcid ? `<a class="nki-orcid" href="https://orcid.org/${esc(p.orcid)}" aria-label="ORCID iD of ${esc(p.name)}">iD</a>` : ''}<br><span class="nki-count">${esc(inst(p.inst)[0])}</span></span><b>${p.n}</b></li>`).join('')}</ol>`, 'Nigerian-based authors who appear most often in the 40 closest studies.')}
    </div>
  </div>`;
}

function sources() {
  setTitle('Sources and method');
  const rows = [
    ['OpenAlex', `Research worldwide; ${fmt(M.openalexNigeria)} works with a Nigerian institution`, badge('Connected', 'success', 'success'), `${fmt(W.length)} records, ${M.refresh === 'nightly' ? 'refreshed every night, last on' : 'taken on'} ${esc(niceDate(M.harvested))}`],
    ['NigeriaRxiv', 'Nigerian preprints, with DOIs', badge('Ready to connect', 'info', 'info'), 'Through its OAI-PMH feed; no records until the pilot opens'],
    ['NIRIS (NgREN)', 'University repositories: theses, papers, datasets', badge('Not connected'), 'Needs agreement with NgREN'],
    ['NERD and NAPiD', 'Student works, theses and indexed journals', badge('Not connected'), 'Needs agreement with the owners'],
    ['NOTAP', 'Patents and technology transfer', badge('Not connected'), 'No public dataset yet'],
  ];
  view.innerHTML = `
  <h1 class="nki-h1">Sources and method</h1>
  <p class="nki-lead">The index copies records, not full texts, and links every record back to its source.</p>
  <div class="nds-data-table nki-table nki-sources">
    <p class="nds-data-table__caption" id="src-cap">Where the records come from</p>
    <div class="nds-data-table__scroll" role="region" aria-labelledby="src-cap" tabindex="0"><table class="nds-data-table__table">
    <caption class="nds-sr-only">Where the records come from</caption>
    <thead><tr><th scope="col" class="nds-data-table__col--text nds-data-table__col--lead">Source</th><th scope="col" class="nds-data-table__col--text">What it holds</th><th scope="col" class="nds-data-table__col--text">Status</th><th scope="col" class="nds-data-table__col--text">In this version</th></tr></thead>
    <tbody>${rows.map(r => `<tr><th scope="row">${r[0]}</th><td>${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td></tr>`).join('')}</tbody></table></div>
  </div>
  <div class="nki-two">
    ${panel('How records were chosen', `<ul class="nki-list">
      <li>Each study has at least one author at a Nigerian institution, mentions Nigeria in its title or abstract, and has fewer than 40 authors.</li>
      <li>A study joins a challenge through OpenAlex's Sustainable Development Goal tags (energy, food, water, climate, education, jobs) or through keywords (diseases, maternal health, oil pollution, security).</li>
      <li>For each challenge: up to 400 of the most-cited studies since 2010 and the 200 newest. Plus 600 studies that record TETFund funding.</li></ul>`)}
    ${panel('Limits of version 0.1', `<ul class="nki-list">
      <li>Tagging is automatic, so some studies sit under the wrong challenge. Moderators would correct this.</li>
      <li>${M.refresh === 'nightly' ? 'It refreshes from OpenAlex every night, so new studies appear the next day.' : 'It is a snapshot, not live. The GitHub version refreshes every night.'}</li>
      <li>Abstracts are shortened. Funders appear only where studies record them.</li>
      <li>Plain-language summaries, translations and the shared problem registry need people to write and moderate them, so they come later.</li></ul>`)}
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

/* ---------- routing and start-up ---------- */
let routed = false;
function route() {
  const h = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  const nav = h === 'match' || h === 'funders' || h === 'sources' ? h : (!h || h === 'home' ? 'home' : '');
  document.querySelectorAll('[data-nav]').forEach(a => {
    const on = a.dataset.nav === nav;
    a.toggleAttribute('aria-current', false); if (on) a.setAttribute('aria-current', 'page');
    a.classList.toggle('nds-primary-nav__link--current', on && a.classList.contains('nds-primary-nav__link'));
    a.parentElement.classList.toggle('nds-primary-nav__mobile-row--current', on && a.classList.contains('nds-primary-nav__mobile-link'));
  });
  document.body.classList.toggle('nki-on-home', nav === 'home');
  if (CH.has(h)) challenge(h);
  else if (/^w\d+$/.test(h)) record(h);
  else if (/^inst-i\d+$/.test(h)) institution(h.slice(5));
  else if (/^funder-f\d+$/.test(h)) funderView(h.slice(7));
  else if (h === 'match') match();
  else if (h === 'funders') funders();
  else if (h === 'sources') sources();
  else home();
  if (routed) { scrollTo(0, 0); document.getElementById('main').focus({preventScroll: true}); }
  routed = true;
}

async function getJSON(path, onBytes) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(path + ' ' + res.status);
  if (!onBytes || !res.body) return res.json();
  const reader = res.body.getReader(), parts = [];
  let got = 0;
  for (;;) { const {done, value} = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes(got); }
  const all = new Uint8Array(got); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(all));
}

async function start(saved) {
  for (const k of Object.keys(state)) if (saved && k in saved) state[k] = saved[k];
  window.claude?.hot?.snapshot?.(() => ({...state}));
  const msg = document.getElementById('loading-text');
  try {
    [M, T] = await Promise.all([getJSON('data/meta.json'), getJSON('data/tables.json')]);
    W = await getJSON('data/works.json', n => { if (msg) msg.textContent = `Loading the index… ${(n / 1048576).toFixed(1)} MB`; });
  } catch (e) {
    view.innerHTML = '<div class="nds-alert nds-alert--error nds-alert--default" role="alert"><div class="nds-alert__inner"><p class="nds-alert__title">The index could not load</p><p class="nds-alert__message">Check your connection and reload the page.</p></div></div>';
    return;
  }
  const seen = new Map();
  canon = T.insts.map((x, i) => { const k = (x[0] || '').toLowerCase() + '|' + x[2]; if (!seen.has(k)) seen.set(k, i); return seen.get(k); });
  M.challenges.forEach(c => CH.set(c[0], c));
  W.forEach(w => byId.set(w.id, w));
  W.forEach(w => (w.ref || []).forEach(r => { if (!citedBy.has(r)) citedBy.set(r, []); citedBy.get(r).push(w.id); }));
  buildIndex();
  document.getElementById('nrec').textContent = `${fmt(W.length)} real records`;
  document.getElementById('harv').textContent = (M.refresh === 'nightly' ? 'refreshed every night, last on ' : 'taken on ') + niceDate(M.harvested);
  addEventListener('hashchange', route);
  route();
}

const hot = window.claude?.hot;
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
