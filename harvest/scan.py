# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Duplication scan of TETFund-funded studies.

Method:
    1. Corpus: OpenAlex works that record TETFund funding and have a Nigerian affiliation.
    2. Filter: English research outputs with an abstract of at least 50 words.
    3. Similarity: TF-IDF (unigrams and bigrams) over title and abstract, cosine similarity
       between all pairs (Salton and Buckley, 1988; Garner et al., 2013).
    4. Exclusion: pairs sharing an author or an institution.
    5. Bands: similarity >= 0.40 "very similar", 0.30 to 0.40 "closely related".

Output: ../site/data/scan.json
"""
import datetime, json, os, re, sys, time, urllib.parse, urllib.request

from sklearn.feature_extraction.text import TfidfVectorizer

BASE = "https://api.openalex.org/works"
API_KEY = os.environ.get("OPENALEX_API_KEY", "")
FILTER = "funders.id:F4320325463,authorships.institutions.country_code:NG,is_retracted:false,is_paratext:false"
SELECT = "id,doi,display_name,publication_year,type,language,authorships,abstract_inverted_index"
KEEP_TYPES = {"article", "review", "conference-paper", "preprint", "book-chapter"}
MIN_WORDS = 50
VERY, RELATED = 0.40, 0.30


def get(params):
    if API_KEY:
        params = {**params, "api_key": API_KEY}
    url = BASE + "?" + urllib.parse.urlencode(params, safe=":,|")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                return json.load(r)
        except Exception as e:
            print("retry", attempt, str(e).replace(API_KEY, "***") if API_KEY else e, file=sys.stderr)
            time.sleep(4 * (attempt + 1))
    raise SystemExit("scan: download failed")


def download(path="raw/tetfund-all.json"):
    """Download the corpus, paging per publication year to stay within the API paging limit."""
    if os.path.exists(path):
        return json.load(open(path))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    seen, works, cost = set(), [], 0.0
    for g in get({"filter": FILTER, "group_by": "publication_year"})["group_by"]:
        year, count = int(g["key"]), g["count"]
        for page in range(1, count // 200 + 2):
            d = get({"filter": f"{FILTER},publication_year:{year}", "select": SELECT, "per-page": 200,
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


def abstract(inv):
    if not inv:
        return ""
    pos = {i: word for word, idx in inv.items() for i in idx}
    return " ".join(pos[i] for i in sorted(pos))


def norm(name):
    return re.sub(r"[^a-z0-9 ]", " ", (name or "").lower()).replace(" the ", " ").split()


def same_place(a, b):
    """True if two institution name lists overlap, treating a name as matching its own prefix."""
    for x in a:
        for y in b:
            n = min(len(x), len(y))
            if n >= 2 and x[:n] == y[:n]:
                return True
    return False


def run():
    works = download()
    rows = []
    for w in works:
        ab = abstract(w.get("abstract_inverted_index"))
        if w.get("language") != "en" or w.get("type") not in KEEP_TYPES or len(ab.split()) < MIN_WORDS:
            continue
        auths = w.get("authorships", [])
        insts = {i["id"]: i.get("display_name") or "" for a in auths for i in a.get("institutions", []) if i.get("id")}
        ng = [i.get("display_name") for a in auths for i in a.get("institutions", []) if i.get("country_code") == "NG"]
        rows.append({
            "id": w["id"].rsplit("/", 1)[-1], "t": w.get("display_name") or "", "y": w.get("publication_year"),
            "url": w.get("doi") or w["id"], "inst": list(dict.fromkeys(ng))[:3],
            "authors": {a["author"]["id"] for a in auths if (a.get("author") or {}).get("id")},
            "inst_ids": set(insts), "inst_names": [norm(n) for n in insts.values() if n],
            "text": f"{w.get('display_name') or ''}. {w.get('display_name') or ''}. {ab}",  # title weighted twice
        })
    X = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), min_df=2, max_df=0.5,
                        sublinear_tf=True).fit_transform([r["text"] for r in rows])
    pairs, same_team = [], 0
    for start in range(0, X.shape[0], 1000):
        S = (X[start:start + 1000] @ X.T).tocoo()
        for i, j, v in zip(S.row, S.col, S.data):
            i = int(i) + start
            j = int(j)
            if j <= i or v < RELATED:
                continue
            a, b = rows[i], rows[j]
            if a["authors"] & b["authors"] or a["inst_ids"] & b["inst_ids"] or same_place(a["inst_names"], b["inst_names"]):
                same_team += v >= VERY
                continue
            pairs.append((float(v), i, j))
    pairs.sort(reverse=True)
    pub = lambda r: {"id": r["id"], "t": r["t"], "y": r["y"], "url": r["url"], "inst": r["inst"]}
    out = {
        "run": datetime.date.today().isoformat(),
        "credited": len(works), "scanned": len(rows),
        "cutoffs": {"very": VERY, "related": RELATED},
        "counts": {"very": sum(v >= VERY for v, _, _ in pairs), "related": sum(v < VERY for v, _, _ in pairs)},
        "pairs": [{"s": round(v, 2), "very": v >= VERY, "a": pub(rows[i]), "b": pub(rows[j])} for v, i, j in pairs],
    }
    json.dump(out, open("../site/data/scan.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print("scan:", out["scanned"], "studies compared;", out["counts"], "; same-team pairs left out (not published):", int(same_team))


if __name__ == "__main__":
    run()
