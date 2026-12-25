/* Nigeria Knowledge Index, version 0.1.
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
function item(w) {
  const tags = (w.ch || []).map(c => `<a class="tag" href="#${esc(c)}">${esc(chName(c))}</a>`).join('') +
    (w.tf ? '<a class="tag" href="#funder-f4320325463">TETFund-funded</a>' : '');
  return `<li class="item"><a class="t" href="#${esc(w.id.toLowerCase())}">${esc(w.t)}</a>
  <div class="meta">${authorsShort(w)}${w.y ? ' · ' + esc(w.y) : ''}${w.v ? ' · ' + esc(w.v) : ''} · cited ${fmt(w.c)} times ${w.oa ? '· <span class="oa">Free to read</span>' : ''}</div>
  ${tags ? `<div class="tags">${tags}</div>` : ''}</li>`;
}
const list = arr => arr.length ? `<ul class="list">${arr.map(item).join('')}</ul>` : '<p class="empty">Nothing in this version of the index.</p>';
const byCited = (a, b) => b.c - a.c;
const byNew = (a, b) => (b.d || '').localeCompare(a.d || '');
function counts(arr, keyFn) {
  const m = new Map();
  arr.forEach(w => keyFn(w).forEach(k => m.set(k, (m.get(k) || 0) + 1)));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
const rank = (rows, href, label) => rows.length ? `<ol class="rank">${rows.map(([k, n]) => `<li><a href="${href(k)}">${esc(label(k))}</a><b>${fmt(n)}</b></li>`).join('')}</ol>` : '<p class="empty">None recorded.</p>';
const instHref = i => '#inst-' + esc((inst(i)[3] || '').toLowerCase());
const funderHref = i => '#funder-' + esc((funder(i)[1] || '').toLowerCase());
function bars(rows, max) {
  return `<ul class="bars">${rows.map(([href, name, n, sub]) => `<li><a href="${href}"><span class="lab"><b>${esc(name)}</b><span>${fmt(n)}</span></span>
  <span class="bar" aria-hidden="true"><i style="width:${Math.max(2, Math.round(100 * n / max))}%"></i></span>${sub ? `<span class="small muted">${esc(sub)}</span>` : ''}</a></li>`).join('')}</ul>`;
}

/* ---------- views ---------- */
function home() {
  const tot = M.totals || {};
  const rows = M.challenges.map(([s, n]) => [`#${s}`, n, tot[s] || 0]).sort((a, b) => b[2] - a[2]);
  const opts = M.challenges.map(([s, n]) => `<option value="${esc(s)}"${state.ch === s ? ' selected' : ''}>${esc(n)}</option>`).join('');
  view.innerHTML = `
  <section class="hero">
    <h1>Nigerian research, organised by the problems it addresses</h1>
    <p>Search ${fmt(W.length)} studies about Nigeria's national challenges, see who is working on each one, and follow the links between studies, institutions and funders.</p>
    <form class="searchbar" id="sform" role="search">
      <div class="field" style="flex:999 1 320px"><label for="q">Search studies</label><input id="q" type="search" autocomplete="off" placeholder="Try: solar mini-grid, aflatoxin, Lassa fever" value="${esc(state.q)}"></div>
      <div class="field" style="flex:1 1 200px"><label for="ch">Challenge</label><select id="ch"><option value="">All challenges</option>${opts}<option value="tf"${state.ch === 'tf' ? ' selected' : ''}>Funded by TETFund</option></select></div>
      <div class="field" style="flex:1 1 130px"><label for="since">Published</label><select id="since"><option value="">Any year</option><option value="2020"${state.since === '2020' ? ' selected' : ''}>Since 2020</option><option value="2024"${state.since === '2024' ? ' selected' : ''}>Since 2024</option></select></div>
      <div class="field" style="flex:1 1 140px"><label for="sort">Order</label><select id="sort"><option value="rel">Best match</option><option value="cited"${state.sort === 'cited' ? ' selected' : ''}>Most cited</option><option value="new"${state.sort === 'new' ? ' selected' : ''}>Newest</option></select></div>
      <label style="display:flex;align-items:center;gap:8px;min-height:44px"><input id="oa" type="checkbox"${state.oa ? ' checked' : ''} style="width:20px;height:20px;accent-color:#007345"> Free to read</label>
    </form>
    <div class="chips" aria-label="Example searches">${['solar mini-grid', 'aflatoxin maize', 'Lassa fever', 'flooding', 'out-of-school children', 'oil spill remediation'].map(x => `<button type="button" class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div>
  </section>
  <div class="cols">
    <section class="panel" aria-live="polite"><h2 id="rh">Results</h2><div id="results"></div></section>
    <aside class="panel">
      <h2>Studies about Nigeria, by challenge</h2>
      <p class="small muted">All the studies in OpenAlex with a Nigerian institution that mention Nigeria, tagged to a challenge automatically. Select one to open it.</p>
      ${bars(rows, rows[0][2])}
    </aside>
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
  const box = document.getElementById('results'), head = document.getElementById('rh');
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
  head.textContent = hasQ ? `${fmt(idx.length)} results` : (state.ch || state.since || state.oa ? `${fmt(idx.length)} studies` : 'Most-cited studies in this index');
  box.innerHTML = list(idx.slice(0, shown).map(i => W[i])) + (idx.length > shown ? `<button type="button" class="btn ghost more" id="more">Show more</button>` : '');
  document.getElementById('more')?.addEventListener('click', () => { shown += 20; results(); });
}

function challenge(slug) {
  const [, name, sdg] = CH.get(slug);
  const recs = W.filter(w => (w.ch || []).includes(slug));
  const ng = counts(recs, w => ngInsts(w));
  const fd = counts(recs, w => w.fd || []);
  const oaShare = recs.length ? Math.round(100 * recs.filter(w => w.oa).length / recs.length) : 0;
  view.innerHTML = `
  <p class="crumb"><a href="#home">All challenges</a></p>
  <p class="small muted" style="margin:0">National challenge · ${esc(sdg)}</p>
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px;margin:6px 0 4px">${esc(name)}</h1>
  <div class="kpis">
    <div class="kpi"><b>${fmt((M.totals || {})[slug])}</b><span>Studies about Nigeria in OpenAlex</span></div>
    <div class="kpi"><b>${fmt(recs.length)}</b><span>Most-cited and newest, in this index</span></div>
    <div class="kpi"><b>${fmt(ng.length)}</b><span>Nigerian institutions behind them</span></div>
    <div class="kpi"><b>${oaShare}%</b><span>Free to read</span></div>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 4px">
    <button type="button" class="btn" id="within">Search within this challenge</button>
    <a class="btn ghost" href="#match">Match a problem in this area</a>
  </div>
  <div class="two">
    <section class="panel"><h2>Who is working on this</h2><p class="small muted">Nigerian institutions, by number of studies in this index.</p>${rank(ng.slice(0, 12), instHref, i => inst(i)[0])}</section>
    <section class="panel"><h2>Who funds it</h2><p class="small muted">Where the study records its funder. Most Nigerian studies record none.</p>${rank(fd.slice(0, 10), funderHref, i => funder(i)[0])}</section>
  </div>
  <div class="two">
    <section class="panel"><h2>Most cited</h2>${list(recs.slice().sort(byCited).slice(0, 10))}</section>
    <section class="panel"><h2>Newest</h2>${list(recs.slice().sort(byNew).slice(0, 10))}</section>
  </div>`;
  document.getElementById('within').addEventListener('click', () => { Object.assign(state, {ch: slug, q: '', sort: 'cited'}); shown = 20; location.hash = 'home'; });
}

function record(id) {
  const w = byId.get(id.toUpperCase());
  if (!w) { view.innerHTML = '<p class="crumb"><a href="#home">Back to search</a></p><h1>Not in this version of the index</h1>'; return; }
  const insts = [...new Set((w.au || []).flatMap(a => a[2] || []))];
  const instLine = insts.map(i => inst(i)[2] === 'NG' ? `<a href="${instHref(i)}">${esc(inst(i)[0])}</a>` : esc(inst(i)[0] + (inst(i)[2] ? ` (${inst(i)[2]})` : ''))).join(' · ');
  const authors = (w.au || []).map(a => esc(a[0]) + (a[1] ? `<a href="https://orcid.org/${esc(a[1])}" aria-label="ORCID iD of ${esc(a[0])}">iD</a>` : '')).join(', ') + (w.an > 10 ? ` and ${w.an - 10} more` : '');
  const refs = (w.ref || []).map(x => byId.get(x)).filter(Boolean);
  const cby = (citedBy.get(w.id) || []).map(x => byId.get(x)).filter(Boolean).sort(byCited);
  const rel = (w.rel || []).map(x => byId.get(x)).filter(Boolean);
  const mine = new Set(ngInsts(w));
  const sameInst = mine.size ? W.filter(x => x !== w && ngInsts(x).some(i => mine.has(i))).sort(byCited).slice(0, 5) : [];
  const sameTopic = w.tp ? W.filter(x => x !== w && x.tp === w.tp).sort(byCited).slice(0, 5) : [];
  const funders = (w.fd || []).map(i => `<a href="${funderHref(i)}">${esc(funder(i)[0])}</a>`).join(', ');
  const awards = (w.aw || []).map(([f, a]) => `${esc(funder(f)[0])}: ${esc(a)}`).join('; ');
  const sec = (title, arr, note) => `<section class="panel"><h3>${title} <span class="muted small">(${arr.length})</span></h3>${note ? `<p class="small muted" style="margin:4px 0 0">${note}</p>` : ''}${list(arr.slice(0, 8))}</section>`;
  view.innerHTML = `
  <div class="rec">
  <p class="crumb"><a href="#home">Search</a>${(w.ch || []).map(c => ` · <a href="#${esc(c)}">${esc(chName(c))}</a>`).join('')}</p>
  <div class="tags"><span class="tag">${esc((w.ty || 'work').replace('-', ' '))}</span>${w.y ? `<span class="tag">${esc(w.y)}</span>` : ''}${w.oa ? '<span class="tag">Free to read</span>' : ''}${w.tf ? '<a class="tag" href="#funder-f4320325463">TETFund-funded</a>' : ''}</div>
  <h1>${esc(w.t)}</h1>
  <p class="authors" style="margin:0 0 6px">${authors || '<span class="muted">Authors not listed</span>'}</p>
  <p class="small muted" style="margin:0 0 18px">${instLine}</p>
  <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:22px">
    ${w.oa ? `<a class="btn" href="${esc(w.oa)}">Read it free</a>` : ''}
    ${w.doi ? `<a class="btn ghost" href="https://doi.org/${esc(w.doi)}">Publisher's page</a>` : ''}
    <a class="btn ghost" href="https://openalex.org/${esc(w.id)}">Full record on OpenAlex</a>
  </div>
  <div class="two" style="margin-top:0">
    <section><h2>Abstract</h2><p class="abstract">${w.ab ? esc(w.ab) : '<span class="muted">OpenAlex has no abstract for this study.</span>'}</p></section>
    <section class="panel"><h3 style="margin-bottom:10px">Details</h3><dl class="facts">
      ${w.v ? `<dt>Published in</dt><dd>${esc(w.v)}</dd>` : ''}
      ${w.d ? `<dt>Date</dt><dd>${esc(w.d)}</dd>` : ''}
      ${w.doi ? `<dt>DOI</dt><dd><code>${esc(w.doi)}</code></dd>` : ''}
      <dt>Cited</dt><dd>${fmt(w.c)} times in OpenAlex; ${cby.length} by studies in this index</dd>
      <dt>References</dt><dd>${fmt(w.refn || 0)}; ${refs.length} in this index</dd>
      ${w.tp ? `<dt>Topic</dt><dd>${esc(w.tp)}</dd>` : ''}
      ${(w.kw || []).length ? `<dt>Keywords</dt><dd>${esc(w.kw.join(', '))}</dd>` : ''}
      <dt>Funders</dt><dd>${funders || '<span class="muted">None recorded</span>'}</dd>
      ${awards ? `<dt>Grant numbers</dt><dd>${awards}</dd>` : ''}
    </dl></section>
  </div>
  <h2 style="margin-top:28px">Linked records</h2>
  <p class="small muted" style="margin:0 0 4px">Joined by OpenAlex identifiers. Only records in this version of the index are listed.</p>
  <div class="two" style="margin-top:12px">
    ${sec('Cited by', cby)}${sec('Cites', refs)}
    ${sec('Related', rel, 'Chosen by OpenAlex from shared topics.')}${sec('Same Nigerian institution', sameInst)}
    ${sec('Same topic', sameTopic)}
  </div></div>`;
}

function institution(oaid) {
  const ix = T.insts.findIndex(x => (x[3] || '').toLowerCase() === oaid);
  if (ix < 0) { view.innerHTML = '<p class="crumb"><a href="#home">Back to search</a></p><h1>Institution not found</h1>'; return; }
  const [name, ror, cc] = inst(ix);
  const recs = W.filter(w => (w.au || []).some(a => (a[2] || []).some(i => (canon[i] ?? i) === (canon[ix] ?? ix))));
  const chs = counts(recs, w => w.ch || []);
  const fd = counts(recs, w => w.fd || []);
  view.innerHTML = `
  <p class="crumb"><a href="#home">Search</a></p>
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px;margin:4px 0 6px">${esc(name)}</h1>
  <p class="muted" style="margin:0">${esc(cc)}${ror ? ` · <a href="https://ror.org/${esc(ror)}">ROR ${esc(ror)}</a>` : ''} · <a href="https://openalex.org/${esc(T.insts[ix][3])}">All its work on OpenAlex</a></p>
  <div class="kpis"><div class="kpi"><b>${fmt(recs.length)}</b><span>Studies in this index</span></div><div class="kpi"><b>${fmt(chs.length)}</b><span>Challenges it works on</span></div></div>
  <div class="two">
    <section class="panel"><h2>Challenges</h2>${chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="empty">None tagged.</p>'}</section>
    <section class="panel"><h2>Funders</h2>${rank(fd.slice(0, 10), funderHref, i => funder(i)[0])}</section>
  </div>
  <section class="panel" style="margin-top:24px"><h2>Its studies in this index</h2>${list(recs.sort(byCited).slice(0, 25))}</section>`;
}

function funders() {
  const fd = counts(W, w => w.fd || []);
  const tf = M.tetfundFunder;
  view.innerHTML = `
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px;max-width:22ch">Who pays for Nigerian research</h1>
  <p class="muted" style="max-width:64ch;font-size:17px">Funders are listed only where a study records them, so most Nigerian studies show none. This is the gap that grant numbers on every output would close.</p>
  <div class="kpis">
    <div class="kpi"><b>${fmt((M.totals || {}).tetfund)}</b><span>Studies in OpenAlex that record TETFund funding</span></div>
    <div class="kpi"><b>${fmt(W.filter(w => w.tf).length)}</b><span>Of those, in this index</span></div>
    <div class="kpi"><b>${fmt(W.filter(w => (w.fd || []).length).length)}</b><span>Studies in this index that name any funder</span></div>
  </div>
  <div style="margin:14px 0 4px"><a class="btn" href="#funder-f4320325463">Open TETFund's page</a></div>
  <section class="panel" style="margin-top:20px"><h2>Funders named most often in this index</h2>${rank(fd.slice(0, 30), funderHref, i => funder(i)[0])}</section>`;
}

function funderView(fid) {
  const ix = T.funders.findIndex(x => (x[1] || '').toLowerCase() === fid);
  if (ix < 0) { view.innerHTML = '<p class="crumb"><a href="#funders">Funders</a></p><h1>Funder not found</h1>'; return; }
  const [name, oid] = funder(ix);
  const recs = W.filter(w => (w.fd || []).includes(ix) || (oid === 'F4320325463' && w.tf));
  const chs = counts(recs, w => w.ch || []);
  const ng = counts(recs, w => ngInsts(w));
  const awards = new Set(recs.flatMap(w => (w.aw || []).filter(a => a[0] === ix).map(a => a[1])));
  view.innerHTML = `
  <p class="crumb"><a href="#funders">Funders</a></p>
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px;margin:4px 0 6px">${esc(name)}</h1>
  <p class="muted" style="margin:0"><a href="https://openalex.org/${esc(oid)}">This funder on OpenAlex</a></p>
  <div class="kpis">
    ${oid === 'F4320325463' ? `<div class="kpi"><b>${fmt((M.totals || {}).tetfund)}</b><span>Studies in OpenAlex recording this funder</span></div>` : ''}
    <div class="kpi"><b>${fmt(recs.length)}</b><span>Studies in this index</span></div>
    <div class="kpi"><b>${fmt(awards.size)}</b><span>Grant numbers recorded</span></div>
    <div class="kpi"><b>${fmt(ng.length)}</b><span>Nigerian institutions funded</span></div>
  </div>
  <div class="two">
    <section class="panel"><h2>Challenges it funds</h2>${chs.length ? bars(chs.map(([s, n]) => [`#${s}`, chName(s), n]), chs[0][1]) : '<p class="empty">None of its studies here are tagged to a challenge.</p>'}</section>
    <section class="panel"><h2>Institutions it funds</h2>${rank(ng.slice(0, 12), instHref, i => inst(i)[0])}</section>
  </div>
  <div class="two">
    <section class="panel"><h2>Most cited</h2>${list(recs.slice().sort(byCited).slice(0, 10))}</section>
    <section class="panel"><h2>Newest</h2>${list(recs.slice().sort(byNew).slice(0, 10))}</section>
  </div>`;
}

function match() {
  const ex = ['Cut tomato losses between farm and market', 'Keep rural health centres powered at night', 'A cheap test for aflatoxin in stored maize'];
  view.innerHTML = `
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px;max-width:24ch">Match a problem to Nigerian research</h1>
  <p class="muted" style="max-width:66ch;font-size:17px">Describe a problem in plain words. The index finds the studies that share its words, then ranks the Nigerian institutions and researchers behind them. This version matches words; a later one will match by meaning.</p>
  <form id="mform" style="max-width:820px">
    <label for="mq" style="display:block;font-weight:600;margin-bottom:6px">Your problem</label>
    <textarea id="mq" placeholder="For example: cut tomato losses between farm and market">${esc(state.match)}</textarea>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:10px;align-items:center"><button class="btn" type="submit">Find matches</button>
    ${ex.map(x => `<button type="button" class="chip" data-mx="${esc(x)}">${esc(x)}</button>`).join('')}</div>
  </form>
  <div id="mres"></div>`;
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
  if (!top.length) { box.innerHTML = '<p class="empty">No studies in this version share those words. Try simpler words.</p>'; return; }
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
  <div class="two">
    <section class="panel"><h2>Most related studies</h2>${list(top.slice(0, 12))}</section>
    <div style="display:flex;flex-direction:column;gap:24px">
      <section class="panel"><h2>Institutions working on it</h2><p class="small muted">From the 40 closest studies.</p>${rank(ng.slice(0, 10), instHref, i => inst(i)[0])}</section>
      <section class="panel"><h2>Researchers to contact</h2><p class="small muted">Nigerian-based authors who appear most often in the 40 closest studies.</p>
      <ol class="rank">${ppl.map(p => `<li><span>${esc(p.name)}${p.orcid ? ` <a href="https://orcid.org/${esc(p.orcid)}" aria-label="ORCID iD of ${esc(p.name)}">iD</a>` : ''}<br><span class="small muted">${esc(inst(p.inst)[0])}</span></span><b>${p.n}</b></li>`).join('')}</ol></section>
    </div>
  </div>`;
}

function sources() {
  view.innerHTML = `
  <h1 style="font-size:clamp(28px,4vw,40px);letter-spacing:-.3px">Sources and method</h1>
  <p class="muted" style="max-width:66ch;font-size:17px">The index copies records, not full texts, and links every record back to its source.</p>
  <div class="scroll" style="margin-top:16px"><table style="border-collapse:collapse;width:100%;min-width:560px;font-size:15px">
  <thead><tr><th style="text-align:left;padding:10px;border-bottom:2px solid var(--line)">Source</th><th style="text-align:left;padding:10px;border-bottom:2px solid var(--line)">What it holds</th><th style="text-align:left;padding:10px;border-bottom:2px solid var(--line)">In this version</th></tr></thead>
  <tbody>${[
    ['OpenAlex', `Research worldwide; ${fmt(M.openalexNigeria)} works with a Nigerian institution`, `Connected: ${fmt(W.length)} records, ${M.refresh === 'nightly' ? 'refreshed every night, last on' : 'taken on'} ${esc(niceDate(M.harvested))}`],
    ['NigeriaRxiv', 'Nigerian preprints, with DOIs', 'Ready to connect through its OAI-PMH feed; no records until the pilot opens'],
    ['NIRIS (NgREN)', 'University repositories: theses, papers, datasets', 'Not connected yet'],
    ['NERD and NAPiD', 'Student works, theses and indexed journals', 'Not connected yet'],
    ['NOTAP', 'Patents and technology transfer', 'Not connected yet'],
  ].map(r => `<tr>${r.map(c => `<td style="padding:10px;border-bottom:1px solid var(--line);vertical-align:top">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <div class="two">
    <section class="panel"><h2>How records were chosen</h2><ul style="margin:8px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:6px">
      <li>Each study has at least one author at a Nigerian institution, mentions Nigeria in its title or abstract, and has fewer than 40 authors.</li>
      <li>A study joins a challenge through OpenAlex's Sustainable Development Goal tags (energy, food, water, climate, education, jobs) or through keywords (diseases, maternal health, oil pollution, security).</li>
      <li>For each challenge: up to 400 of the most-cited studies since 2010 and the 200 newest. Plus 600 studies that record TETFund funding.</li>
    </ul></section>
    <section class="panel"><h2>Limits of version 0.1</h2><ul style="margin:8px 0 0;padding-left:20px;display:flex;flex-direction:column;gap:6px">
      <li>Tagging is automatic, so some studies sit under the wrong challenge. Moderators would correct this.</li>
      <li>${M.refresh === 'nightly' ? 'It refreshes from OpenAlex every night, so new studies appear the next day.' : 'It is a snapshot, not live. The GitHub version refreshes every night.'}</li>
      <li>Abstracts are shortened. Funders appear only where studies record them.</li>
      <li>Plain-language summaries, translations and the shared problem registry need people to write and moderate them, so they come later.</li>
    </ul></section>
  </div>`;
}

/* ---------- routing and start-up ---------- */
function route() {
  const h = decodeURIComponent(location.hash.slice(1)).toLowerCase();
  document.querySelectorAll('[data-nav]').forEach(a => a.toggleAttribute('aria-current', false));
  const nav = h === 'match' || h === 'funders' || h === 'sources' ? h : (!h || h === 'home' ? 'home' : '');
  if (nav) document.querySelector(`[data-nav="${nav}"]`)?.setAttribute('aria-current', 'page');
  if (CH.has(h)) challenge(h);
  else if (/^w\d+$/.test(h)) record(h);
  else if (/^inst-i\d+$/.test(h)) institution(h.slice(5));
  else if (/^funder-f\d+$/.test(h)) funderView(h.slice(7));
  else if (h === 'match') match();
  else if (h === 'funders') funders();
  else if (h === 'sources') sources();
  else home();
  if (h && h !== 'home') scrollTo(0, 0);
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
  const msg = document.getElementById('loading');
  try {
    [M, T] = await Promise.all([getJSON('data/meta.json'), getJSON('data/tables.json')]);
    W = await getJSON('data/works.json', n => { if (msg) msg.textContent = `Loading the index… ${(n / 1048576).toFixed(1)} MB`; });
  } catch (e) {
    view.innerHTML = '<h1>The index could not load</h1><p class="muted">Check your connection and reload the page.</p>';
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
