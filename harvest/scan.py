# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Duplication scan of studies credited to Nigerian research funders.

Method:
    1. Corpus: OpenAlex works that record funding from any funder based in Nigeria
       (OpenAlex funders with country code NG) and have a Nigerian affiliation.
    2. Filter: English research outputs with an abstract of at least 50 words.
    3. Similarity: TF-IDF (unigrams and bigrams) over title and abstract, cosine similarity
       between all pairs (Salton and Buckley, 1988; Garner et al., 2013).
    4. Exclusion: pairs from the same team, meaning they share an author or an institution,
       one institution is part of the other (OpenAlex lineage, at any level), or they share an
       identical institution name.
    5. Bands: similarity >= 0.40 "very similar", 0.30 to 0.40 "closely related".
    6. Funders: a pair is "cross-funder" when the two studies share no Nigerian funder.

Outputs: ../site/data/scan.json and ../site/data/scan-ids.txt (the studies compared).
To reproduce a run on the same studies: python scan.py --ids ../results/scan-2026-12-26-ids.txt
"""
import datetime, json, math, os, re, sys, time, urllib.parse, urllib.request

from sklearn.feature_extraction.text import TfidfVectorizer

API = "https://api.openalex.org/"
API_KEY = os.environ.get("OPENALEX_API_KEY", "")
FILTER = "authorships.institutions.country_code:NG,is_retracted:false,is_paratext:false"
SELECT = "id,doi,display_name,publication_year,type,language,authorships,funders,abstract_inverted_index"
SHORT = {"F4320325463": "TETFund", "F4320335413": "PTDF"}
KEEP_TYPES = {"article", "review", "conference-paper", "preprint", "book-chapter"}
MIN_WORDS = 50
VERY, RELATED = 0.40, 0.30
TFIDF = dict(stop_words="english", ngram_range=(1, 2), min_df=2, max_df=0.5, sublinear_tf=True)
OUT = "../site/data"


def get(params, entity="works"):
    if API_KEY:
        params = {**params, "api_key": API_KEY}
    url = API + entity + "?" + urllib.parse.urlencode(params, safe=":,|")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                return json.load(r)
        except Exception as e:
            print("retry", attempt, str(e).replace(API_KEY, "***") if API_KEY else e, file=sys.stderr)
            time.sleep(4 * (attempt + 1))
    raise SystemExit("scan: download failed")


def nigerian_funders():
    """Funders that OpenAlex places in Nigeria, as {id: name}."""
    d = get({"filter": "country_code:NG", "select": "id,display_name", "per-page": 200}, "funders")
    assert d["meta"]["count"] <= 200, "more than 200 Nigerian funders: add paging"
    return {f["id"].rsplit("/", 1)[-1]: SHORT.get(f["id"].rsplit("/", 1)[-1], f["display_name"]) for f in d["results"]}


def download(funders, path="raw/ng-funders-all.json"):
    """Download the corpus, paging per publication year to stay within the API paging limit."""
    if os.path.exists(path):
        return json.load(open(path))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    flt = f"{FILTER},funders.id:{'|'.join(sorted(funders))}"
    seen, works, cost = set(), [], 0.0
    for g in get({"filter": flt, "group_by": "publication_year"})["group_by"]:
        year, count = int(g["key"]), g["count"]
        for page in range(1, count // 200 + 2):
            d = get({"filter": f"{flt},publication_year:{year}", "select": SELECT, "per-page": 200,
                     "page": page, "sort": "publication_date:desc"})
            cost += d["meta"].get("cost_usd") or 0
            for w in d["results"]:
                if w["id"] not in seen:
                    seen.add(w["id"])
                    works.append(w)
            time.sleep(0.15)
    json.dump(works, open(path, "w"))
    print("scan: downloaded", len(works), "works, cost_usd", round(cost, 4))
    return works


def download_ids(ids_file):
    """Download the works listed in an ID file (one OpenAlex ID per line), 50 per request."""
    path = "raw/ids-" + os.path.basename(ids_file).rsplit(".", 1)[0] + ".json"
    if os.path.exists(path):
        return json.load(open(path))
    os.makedirs("raw", exist_ok=True)
    ids = [x.strip() for x in open(ids_file) if x.strip()]
    works, cost = [], 0.0
    for k in range(0, len(ids), 50):
        d = get({"filter": "openalex_id:" + "|".join(ids[k:k + 50]), "select": SELECT, "per-page": 50})
        cost += d["meta"].get("cost_usd") or 0
        works.extend(d["results"])
        time.sleep(0.15)
    json.dump(works, open(path, "w"))
    print("scan: downloaded", len(works), "of", len(ids), "listed works, cost_usd", round(cost, 4))
    return works


def abstract(inv):
    """Rebuild an abstract from OpenAlex's inverted index."""
    if not inv:
        return ""
    pos = {i: word for word, idx in inv.items() for i in idx}
    return " ".join(pos[i] for i in sorted(pos))


def norm_name(name):
    """Institution name in lower case with punctuation turned into single spaces."""
    return " ".join(re.sub(r"[^a-z0-9]", " ", (name or "").lower()).split())


def prepare(w, funders):
    """One study as the scan needs it, or None if the filter drops it."""
    ab = abstract(w.get("abstract_inverted_index"))
    if w.get("language") != "en" or w.get("type") not in KEEP_TYPES or len(ab.split()) < MIN_WORDS:
        return None
    insts = [i for a in w.get("authorships") or [] for i in a.get("institutions") or [] if i.get("id")]
    fund = list(dict.fromkeys(f["id"].rsplit("/", 1)[-1] for f in w.get("funders") or [] if f.get("id")))
    fund = [f for f in fund if f in funders]
    title = w.get("display_name") or ""
    return {
        "id": w["id"].rsplit("/", 1)[-1], "t": title, "y": w.get("publication_year"),
        "url": w.get("doi") or w["id"],
        "inst": list(dict.fromkeys(i.get("display_name") for i in insts if i.get("country_code") == "NG"))[:3],
        "fund": set(fund), "f": [funders[f] for f in fund],
        "authors": {a["author"]["id"] for a in w.get("authorships") or [] if (a.get("author") or {}).get("id")},
        "inst_ids": {i["id"] for i in insts},
        "lineage": {x for i in insts for x in (i.get("lineage") or [])} | {i["id"] for i in insts},
        "names": {norm_name(i.get("display_name")) for i in insts if norm_name(i.get("display_name"))},
        "text": f"{title}. {title}. {ab}",  # title weighted twice
    }


def same_team(a, b):
    """True if two studies share an author or an institution, one institution is part of the other, or a name."""
    return bool(a["authors"] & b["authors"] or a["inst_ids"] & b["lineage"] or b["inst_ids"] & a["lineage"]
                or a["names"] & b["names"])


def band(score):
    """'very' at VERY or above, 'related' from RELATED up to VERY, otherwise None."""
    return "very" if score >= VERY else "related" if score >= RELATED else None


def shown(score):
    """Score rounded down to two decimals for display, so a shown score never crosses a cut-off."""
    return math.floor(score * 100 + 1e-9) / 100


def analyse(works, funders, run_date=None):
    """Compare all studies and return (output for the site, studies compared, same-team counts)."""
    rows = sorted((r for r in (prepare(w, funders) for w in works) if r), key=lambda r: r["id"])
    X = TfidfVectorizer(**TFIDF).fit_transform([r["text"] for r in rows])
    pairs, team = [], {"very": 0, "near": 0}
    for start in range(0, X.shape[0], 1000):
        S = (X[start:start + 1000] @ X.T).tocoo()
        for i, j, v in zip(S.row, S.col, S.data):
            i, j, v = int(i) + start, int(j), float(v)
            if j <= i or band(v) is None:
                continue
            a, b = rows[i], rows[j]
            if same_team(a, b):
                team["very"] += v >= VERY
                team["near"] += v >= 0.90
                continue
            pairs.append((v, i, j, not a["fund"] & b["fund"]))
    pairs.sort(reverse=True)
    pub = lambda r: {"id": r["id"], "t": r["t"], "y": r["y"], "url": r["url"], "inst": r["inst"], "f": r["f"]}
    per_funder = {}
    for r in rows:
        for f in r["fund"]:
            per_funder[f] = per_funder.get(f, 0) + 1
    out = {
        "run": run_date or datetime.date.today().isoformat(),
        "credited": len(works), "scanned": len(rows),
        "funders": [{"id": f, "name": funders[f], "n": n} for f, n in sorted(per_funder.items(), key=lambda x: (-x[1], x[0]))],
        "cutoffs": {"very": VERY, "related": RELATED},
        "counts": {"very": sum(band(v) == "very" for v, _, _, _ in pairs),
                   "related": sum(band(v) == "related" for v, _, _, _ in pairs),
                   "crossVery": sum(band(v) == "very" and c for v, _, _, c in pairs),
                   "crossRelated": sum(band(v) == "related" and c for v, _, _, c in pairs)},
        "pairs": [{"s": shown(v), "very": band(v) == "very", "cross": c, "a": pub(rows[i]), "b": pub(rows[j])}
                  for v, i, j, c in pairs],
    }
    return out, sorted(r["id"] for r in rows), team


def run(ids_file=None):
    funders = nigerian_funders()
    works = download_ids(ids_file) if ids_file else download(funders)
    out, ids, team = analyse(works, funders)
    os.makedirs(OUT, exist_ok=True)
    json.dump(out, open(f"{OUT}/scan.json", "w"), ensure_ascii=False, separators=(",", ":"))
    open(f"{OUT}/scan-ids.txt", "w").write("\n".join(ids) + "\n")
    print("scan:", out["scanned"], "studies compared;", out["counts"], "; same-team pairs left out (not published):",
          team["very"], "at", VERY, "or above,", team["near"], "at 0.90 or above")


if __name__ == "__main__":
    # python scan.py                  scan every study credited to a Nigerian funder
    # python scan.py --ids FILE       scan only the studies listed in FILE, to reproduce a run
    if len(sys.argv) > 1 and (sys.argv[1] != "--ids" or len(sys.argv) != 3):
        raise SystemExit("usage: python scan.py [--ids FILE]")
    run(sys.argv[2] if len(sys.argv) == 3 else None)
