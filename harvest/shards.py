# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Split the index into small files, so a visitor downloads only what a page needs.

Reads works.json and tables.json; writes to ../site/data/s/<build>/ and adds "build" and
"counts" to meta.json. A study is known by its position in works.json.

    tables.json   institutions and funders, the same as in ../site/data
    core.json     per study: ID, year, date, citations, challenges, flags, search length
    links.json    per study: institutions, funders, grant numbers
    people.json   per study: authors at a Nigerian institution
    t-<xx>.json   search words that start with <xx>, and the studies that use them
    c-<n>.json    title, authors and journal of PER_FILE studies
    d-<n>.json    abstract and the other details of PER_FILE studies

<build> changes when the data changes, so a page never mixes two nights' files.
tokens() and the weights must stay the same as in site/app.js.
"""
import hashlib, json, os, re, shutil, unicodedata

FORMAT = "1"         # raise this when the layout of the files changes
PER_FILE = 16
SPLIT_OVER = 60_000  # bytes; larger two-letter word files are split by third letter
STOP = set("a an the of and or in on for to with by from at as is are was were be been this that "
           "these those its it into than via among within".split())
NG = "NG"


def dumps(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def tokens(text):
    text = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFD", (text or "").lower()))
    out = []
    for w in re.sub("[^a-z0-9]+", " ", text).split():
        if len(w) < 2 or w in STOP:
            continue
        if len(w) > 4 and w.endswith("ies"):
            w = w[:-3] + "y"
        elif len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
            w = w[:-1]
        out.append(w)
    return out


def postings(works):
    """word -> [gap to the previous study, weight x 2, ...], and each study's length x 2."""
    words, lengths = {}, []
    for i, w in enumerate(works):
        weight = {}
        for text, points in ((w["t"], 6), (" ".join(w.get("kw", [])), 4), (w.get("tp"), 3), (w.get("ab"), 2)):
            for t in tokens(text):
                weight[t] = weight.get(t, 0) + points
        lengths.append(sum(weight.values()))
        for t, points in weight.items():
            words.setdefault(t, []).append((i, points))
    packed = {}
    for t, uses in words.items():
        last, flat = 0, []
        for i, points in uses:
            flat += [i - last, points]
            last = i
        packed[t] = flat
    return packed, lengths


def word_files(packed):
    """Group words by their first two letters; split large groups by the first three."""
    groups = {}
    for t in sorted(packed):
        groups.setdefault(t[:2], {})[t] = packed[t]
    files = {}
    for key, words in groups.items():
        if len(dumps(words)) <= SPLIT_OVER:
            files[key] = words
        else:
            for t, uses in words.items():
                files.setdefault(t[:3], {})[t] = uses
    return files


def study_files(works, insts, slugs):
    """All files except the word files, as a dict of name -> content."""
    at = {w["id"]: i for i, w in enumerate(works)}
    places = lambda ids: [at[x] for x in ids if x in at]
    cited_by, by_topic = {}, {}
    for i, w in enumerate(works):
        for j in places(w.get("ref", [])):
            cited_by.setdefault(j, []).append(i)
        if w.get("tp"):
            by_topic.setdefault(w["tp"], []).append(i)
    most_cited = lambda rows: sorted(rows, key=lambda i: -works[i]["c"])  # stable, as in the browser
    by_topic = {k: most_cited(v)[:6] for k, v in by_topic.items()}

    links = {"in": [], "fd": [], "aw": []}
    people, cards, details = [], [], []
    for i, w in enumerate(works):
        au = w.get("au", [])
        links["in"].append(list(dict.fromkeys(x for a in au for x in a[2])))
        links["fd"].append(w.get("fd", []))
        links["aw"].append(w.get("aw", []))
        local = [(a, [x for x in a[2] if insts[x][2] == NG]) for a in au]
        people.append([[a[0], a[1], ng[0]] for a, ng in local if ng])
        cards.append({k: w[k] for k in ("t", "au", "an", "v") if k in w})
        detail = {k: w[k] for k in ("ab", "kw", "tp", "ty", "doi", "oa", "refn") if k in w}
        for key, rows in (("ref", places(w.get("ref", []))), ("rel", places(w.get("rel", []))),
                          ("cby", most_cited(cited_by.get(i, []))),
                          ("top", [j for j in by_topic.get(w.get("tp"), []) if j != i][:5])):
            if rows:
                detail[key] = rows
        details.append(detail)

    core = {
        "id": [int(w["id"][1:]) for w in works],
        "y": [w.get("y", 0) for w in works],
        "d": [w.get("d", "") for w in works],
        "c": [w["c"] for w in works],
        "ch": [[slugs.index(s) for s in w.get("ch", [])] for w in works],
        "oa": [i for i, w in enumerate(works) if w.get("oa")],
        "tf": [i for i, w in enumerate(works) if w.get("tf")],
        "per": PER_FILE,
    }
    files = {"core": core, "links": links, "people": people}
    for n in range(0, len(works), PER_FILE):
        files[f"c-{n // PER_FILE}"] = cards[n:n + PER_FILE]
        files[f"d-{n // PER_FILE}"] = details[n:n + PER_FILE]
    return files


def write(out):
    read = lambda name: json.load(open(os.path.join(out, name + ".json"), encoding="utf-8"))
    works, tables, meta = read("works"), read("tables"), read("meta")
    slugs = [c[0] for c in meta["challenges"]]
    files = study_files(works, tables["insts"], slugs)
    files["tables"] = tables
    packed, files["core"]["len"] = postings(works)
    words = word_files(packed)
    files["core"]["words"] = sorted(words)
    files.update({f"t-{key}": group for key, group in words.items()})

    texts = {name: dumps(content) for name, content in files.items()}
    build = hashlib.sha256((FORMAT + dumps(works) + dumps(tables) + dumps(slugs)).encode()).hexdigest()[:12]
    shutil.rmtree(os.path.join(out, "s"), ignore_errors=True)
    folder = os.path.join(out, "s", build)
    os.makedirs(folder)
    for name, text in texts.items():
        with open(os.path.join(folder, name + ".json"), "w", encoding="utf-8") as f:
            f.write(text)

    meta["build"] = build
    meta["counts"] = {"challenges": {s: sum(s in w.get("ch", []) for w in works) for s in slugs},
                      "tetfund": len(files["core"]["tf"])}
    with open(os.path.join(out, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(f"{len(texts)} search files in s/{build}, largest {max(len(t.encode()) for t in texts.values())} bytes")


if __name__ == "__main__":
    write(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site", "data"))
