# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Build the site data files from the harvested OpenAlex pages.

Outputs (in ../site/data):
    works.json   one record per line
    tables.json  institutions and funders
    meta.json    challenges and totals
    s/           the same records in small files for the site (see shards.py)
"""
import glob, json, os, re

import shards

RAW, OUT = "raw", "../site/data"
os.makedirs(OUT, exist_ok=True)
meta = json.load(open(f"{RAW}/meta.json"))

short = lambda u: (u or "").rsplit("/", 1)[-1]
insts, inst_ix, funders, fund_ix = [], {}, [], {}


def inst(i):
    key = short(i.get("id")) or i.get("display_name")
    if key not in inst_ix:
        inst_ix[key] = len(insts)
        insts.append([i.get("display_name") or "", short(i.get("ror")), i.get("country_code") or "", short(i.get("id"))])
    return inst_ix[key]


def funder(fid, name):
    key = short(fid)
    if key not in fund_ix:
        fund_ix[key] = len(funders)
        funders.append([name or "", key])
    return fund_ix[key]


def abstract(inv, limit=650):
    if not inv:
        return ""
    pos = [(p, w) for w, ps in inv.items() for p in ps]
    text = " ".join(w for _, w in sorted(pos))
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        text = text[:limit].rsplit(" ", 1)[0] + "…"
    return text


works, order = {}, []
for path in sorted(glob.glob(f"{RAW}/*-*-*.json")):
    slug = os.path.basename(path).rsplit("-", 2)[0]
    for r in json.load(open(path))["results"]:
        wid = short(r["id"])
        if wid not in works:
            works[wid] = {"r": r, "ch": []}
            order.append(wid)
        if slug != "tetfund" and slug not in works[wid]["ch"]:
            works[wid]["ch"].append(slug)
        if slug == "tetfund":
            works[wid]["tf"] = 1

ids = set(works)
rows = []
for wid in order:
    r, w = works[wid]["r"], works[wid]
    au = []
    for a in r.get("authorships") or []:
        name = (a.get("author") or {}).get("display_name") or a.get("raw_author_name") or ""
        if not name or name.lower().startswith("corresponding author"):
            continue
        au.append([name, short((a.get("author") or {}).get("orcid")), [inst(i) for i in (a.get("institutions") or [])[:2]]])
    src = ((r.get("primary_location") or {}).get("source") or {})
    fd = [funder(f.get("id"), f.get("display_name")) for f in (r.get("funders") or [])[:6]]
    aw = []
    for g in (r.get("awards") or [])[:5]:
        if g.get("funder_award_id"):
            aw.append([funder(g.get("funder_id"), g.get("funder_display_name")), g["funder_award_id"][:40]])
    rec = {
        "id": wid, "t": (r.get("display_name") or "").strip(), "y": r.get("publication_year"),
        "d": r.get("publication_date") or "", "ty": r.get("type") or "", "v": src.get("display_name") or "",
        "doi": (r.get("doi") or "").replace("https://doi.org/", ""),
        "oa": (r.get("open_access") or {}).get("oa_url") or "", "c": r.get("cited_by_count") or 0,
        "au": au[:10], "an": len(au), "ab": abstract(r.get("abstract_inverted_index")),
        "kw": [k.get("display_name") for k in (r.get("keywords") or [])[:6] if k.get("display_name")],
        "tp": ((r.get("primary_topic") or {}).get("display_name")) or "",
        "fd": fd, "aw": aw,
        "ref": [short(x) for x in (r.get("referenced_works") or []) if short(x) in ids],
        "refn": len(r.get("referenced_works") or []),
        "rel": [short(x) for x in (r.get("related_works") or []) if short(x) in ids],
        "ch": w["ch"],
    }
    if w.get("tf"):
        rec["tf"] = 1
    if not rec["t"]:
        continue
    rows.append({k: v for k, v in rec.items() if v not in ("", [], None)})

with open(f"{OUT}/works.json", "w") as f:
    f.write("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in rows) + "\n]\n")
json.dump({"insts": insts, "funders": funders}, open(f"{OUT}/tables.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump({**meta, "records": len(rows), "refresh": "nightly" if os.environ.get("GITHUB_ACTIONS") else "snapshot",
           "tetfundFunder": fund_ix.get("F4320325463")}, open(f"{OUT}/meta.json", "w"), ensure_ascii=False, indent=1)
print(len(rows), "records;", len(insts), "institutions;", len(funders), "funders")
shards.write(OUT)
print({k: os.path.getsize(f"{OUT}/{k}") for k in os.listdir(OUT) if k.endswith(".json")})
print("with abstract", sum(1 for x in rows if x.get("ab")), "with ref links", sum(1 for x in rows if x.get("ref")),
      "with funders", sum(1 for x in rows if x.get("fd")), "tetfund", sum(1 for x in rows if x.get("tf")))
