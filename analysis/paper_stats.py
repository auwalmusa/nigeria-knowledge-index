# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Statistics reported in the preprint, computed from the archived scan run.

Reads results/scan-<date>.json and its list of studies, downloads those studies from
OpenAlex (cached in harvest/raw/), and writes results/paper-stats-<date>.json with:
    corpus       types, years, institutions and funders of the studies compared
    bands        pairs from different teams by score band, same or different funders
    cutoffs      pairs from different teams at or above several cut-offs
    scope        how scores change when the scan covers TETFund only
    sameTeam     pairs set aside as one team
    citations    whether the later study in each very similar pair cites the earlier one
    funderPairs  funders of the pairs with no Nigerian funder in common
    nigerianFunders  the funders OpenAlex placed in Nigeria at the time of the run

Run from the repository root: python analysis/paper_stats.py [date]
"""
import json, os, statistics, sys, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "harvest"))
import scan  # noqa: E402

DATE = sys.argv[1] if len(sys.argv) > 1 else "2026-12-26"
TETFUND = "F4320325463"


def key(p):
    return tuple(sorted([p["a"]["id"], p["b"]["id"]]))


def all_pairs(rows, X, floor):
    """Every pair scoring at least floor, as {(id, id): (score, same_team, cross_funder)}."""
    out = {}
    for start in range(0, X.shape[0], 1000):
        S = (X[start:start + 1000] @ X.T).tocoo()
        for i, j, v in zip(S.row, S.col, S.data):
            i, j, v = int(i) + start, int(j), float(v)
            if j > i and v >= floor:
                a, b = rows[i], rows[j]
                out[tuple(sorted([a["id"], b["id"]]))] = (v, scan.same_team(a, b), not a["fund"] & b["fund"])
    return out


def score_pairs(works, funders, floor):
    rows = sorted((r for r in (scan.prepare(w, funders) for w in works) if r), key=lambda r: r["id"])
    X = scan.TfidfVectorizer(**scan.TFIDF).fit_transform([r["text"] for r in rows])
    return rows, X, all_pairs(rows, X, floor)


def cites(later, earlier):
    url = f"{scan.API}works/{later}?select=referenced_works"
    if scan.API_KEY:
        url += f"&api_key={scan.API_KEY}"
    with urllib.request.urlopen(url, timeout=60) as r:
        refs = {x.rsplit("/", 1)[-1] for x in json.load(r).get("referenced_works") or []}
    return earlier in refs


def main():
    os.chdir(os.path.join(ROOT, "harvest"))
    archived = json.load(open(f"../results/scan-{DATE}.json"))
    funders = scan.nigerian_funders()
    works = scan.download_ids(f"../results/scan-{DATE}-ids.txt")

    # Recompute the archived run and check it matches, so every figure below comes from it.
    rows, X, pairs = score_pairs(works, funders, 0.25)
    reported = {k: v for k, v in pairs.items() if v[0] >= scan.RELATED and not v[1]}
    assert set(reported) == {key(p) for p in archived["pairs"]}, "recomputed pairs differ from the archive"

    years = sorted(r["y"] for r in rows if r["y"])
    types = {}
    for w in works:
        if scan.prepare(w, funders):
            types[w["type"]] = types.get(w["type"], 0) + 1
    ng_insts = {i["id"] for w in works if scan.prepare(w, funders)
                for a in w.get("authorships") or [] for i in a.get("institutions") or []
                if i.get("country_code") == "NG" and i.get("id")}
    n = len(rows)
    corpus = {
        "credited": archived["credited"], "compared": n, "pairsCompared": n * (n - 1) // 2,
        "types": dict(sorted(types.items(), key=lambda x: -x[1])),
        "yearMin": years[0], "yearMax": years[-1], "yearMedian": statistics.median_low(years),
        "share2019on": round(sum(y >= 2019 for y in years) / len(years), 3),
        "nigerianInstitutions": len(ng_insts),
        "fundersAvailable": len(funders), "fundersPresent": len(archived["funders"]),
        "multiFunderStudies": sum(len(r["fund"]) > 1 for r in rows),
        "tetfundShare": round(sum(TETFUND in r["fund"] for r in rows) / n, 3),
    }

    bands = []
    for k in range(6, 20):
        lo, hi = k / 20, (k + 1) / 20
        inside = [v for v in reported.values() if lo <= v[0] < hi]
        if lo >= scan.RELATED and (inside or lo < 0.70):
            bands.append({"lo": lo, "hi": hi, "same": sum(not c for _, _, c in inside), "diff": sum(c for _, _, c in inside)})

    # Funders of the cross-funder pairs: TETFund's partners count any funder credited on the other study;
    # "university only" means every Nigerian funder a study credits has "University" in its name.
    cross = [p for p in archived["pairs"] if p["cross"]]
    partners = {}
    for p in cross:
        for x, y in ((p["a"]["f"], p["b"]["f"]), (p["b"]["f"], p["a"]["f"])):
            if "TETFund" in x:
                for f in y:
                    partners[f] = partners.get(f, 0) + 1
    uni_only = lambda f: bool(f) and all("University" in n for n in f)
    funder_pairs = {
        "crossFunderPairs": len(cross),
        "involvingTetfund": sum("TETFund" in p["a"]["f"] or "TETFund" in p["b"]["f"] for p in cross),
        "tetfundPartners": dict(sorted(partners.items(), key=lambda x: (-x[1], x[0]))[:5]),
        "oneSideUniversityOnly": sum(uni_only(p["a"]["f"]) or uni_only(p["b"]["f"]) for p in cross),
    }

    cross_team = {k: v for k, v in pairs.items() if not v[1]}
    cutoffs = [{"cutoff": c, "pairs": sum(v[0] >= c for v in cross_team.values()),
                "crossFunder": sum(v[0] >= c and v[2] for v in cross_team.values())}
               for c in (0.25, 0.30, 0.35, 0.40, 0.45, 0.50)]

    # Scope: score the TETFund-funded studies on their own and compare the same pairs.
    tf_works = [w for w in works if any(f.get("id", "").endswith(TETFUND) for f in w.get("funders") or [])]
    tf_rows, _, tf_pairs = score_pairs(tf_works, funders, scan.RELATED)
    tf_reported = {k: v for k, v in tf_pairs.items() if not v[1]}
    pos = {r["id"]: i for i, r in enumerate(rows)}
    all_scores = {k: float(X[pos[k[0]]].multiply(X[pos[k[1]]]).sum()) for k in tf_reported}
    changes = [all_scores.get(k, 0.0) - v[0] for k, v in tf_reported.items()]
    scope = {
        "tetfundCompared": len(tf_rows),
        "tetfundPairs": len(tf_reported),
        "tetfundVery": sum(v[0] >= scan.VERY for v in tf_reported.values()),
        "stillAtLeastRelated": sum(all_scores.get(k, 0.0) >= scan.RELATED for k in tf_reported),
        "stillVery": sum(all_scores.get(k, 0.0) >= scan.VERY for k, v in tf_reported.items() if v[0] >= scan.VERY),
        "meanChange": round(statistics.mean(changes), 3), "largestDrop": round(-min(changes), 3),
    }

    same = [v[0] for v in pairs.values() if v[1]]
    same_team = {"atLeastVery": sum(s >= scan.VERY for s in same), "atLeast090": sum(s >= 0.90 for s in same)}

    citations = []
    for p in archived["pairs"]:
        if p["very"]:
            later, earlier = (p["a"], p["b"]) if (p["a"]["y"] or 0) >= (p["b"]["y"] or 0) else (p["b"], p["a"])
            citations.append({"later": later["id"], "earlier": earlier["id"], "laterCitesEarlier": cites(later["id"], earlier["id"])})

    out = {"run": archived["run"], "nigerianFunders": funders, "corpus": corpus, "bands": bands,
           "funderPairs": funder_pairs, "cutoffs": cutoffs, "scope": scope, "sameTeam": same_team,
           "citations": citations}
    json.dump(out, open(f"../results/paper-stats-{DATE}.json", "w"), indent=1)
    print(json.dumps(out, indent=1))



if __name__ == "__main__":
    main()
