# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Check the site data before it is published. Exits with 1 if anything is wrong.

    1. Files: works.json, tables.json, meta.json and scan.json are valid JSON with the
       keys and lists the site needs.
    2. Consistency: counts agree with the lists they describe, IDs are unique, and
       references to institutions, funders and challenges exist.
    3. Fixed minimums: more than 3,000 studies in the index and 5,000 in the scan.
    4. Drop check: neither count is below 95% of the count on the live site. If the live
       site cannot be read, this check is skipped with a warning.

When the workflow stops here, the version already on the live site stays in place.

    python validate.py                 all checks
    python validate.py --allow-drop    skip the drop check, for an intended reduction
"""
import json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "site", "data")
LIVE = "https://ngki.org/data/"
USER_AGENT = "NigeriaKnowledgeIndex (+https://ngki.org)"
MIN_WORKS, MIN_SCANNED = 3000, 5000
CHALLENGES = 10
KEEP_PERCENT = 95
KEYS = {
    "tables": {"insts": list, "funders": list},
    "meta": {"totals": dict, "harvested": str, "openalexNigeria": int, "challenges": list, "records": int, "refresh": str},
    "scan": {"run": str, "credited": int, "scanned": int, "funders": list, "cutoffs": dict, "counts": dict, "pairs": list},
}


def reject(value):
    raise ValueError(f"{value} is not valid JSON")  # Python accepts NaN, browsers do not


def load(folder):
    """The four data files as a dict, and a list of problems."""
    data, problems = {}, []
    for name in ("works", "tables", "meta", "scan"):
        try:
            with open(os.path.join(folder, name + ".json"), encoding="utf-8") as f:
                data[name] = json.load(f, parse_constant=reject)
        except (OSError, ValueError) as e:
            problems.append(f"{name}.json cannot be read: {e}")
    return data, problems


def check_shape(data):
    """Required keys, their types, and no empty lists."""
    problems = []
    if not isinstance(data["works"], list) or not data["works"]:
        problems.append("works.json is not a list of studies")
    elif not all(isinstance(w, dict) and w.get("id") and w.get("t") for w in data["works"]):
        problems.append("works.json has a study without an ID or a title")
    for name, keys in KEYS.items():
        if not isinstance(data[name], dict):
            problems.append(f"{name}.json is not an object")
            continue
        for key, kind in keys.items():
            value = data[name].get(key)
            if not isinstance(value, kind) or isinstance(value, bool):
                problems.append(f"{name}.json: {key} is missing or has the wrong type")
            elif kind in (list, dict, str) and not value:
                problems.append(f"{name}.json: {key} is empty")
    return problems


def check_consistency(data):
    """Counts agree with their lists, IDs are unique, and references exist."""
    works, tables, meta, scan = (data[k] for k in ("works", "tables", "meta", "scan"))
    problems = []
    n_inst, n_fund = len(tables["insts"]), len(tables["funders"])
    slugs = [c[0] for c in meta["challenges"]]
    ids = {w["id"] for w in works}
    if len(ids) != len(works):
        problems.append(f"works.json repeats {len(works) - len(ids)} IDs")
    if meta["records"] != len(works):
        problems.append(f"meta.json says {meta['records']} studies, works.json has {len(works)}")
    if len(set(slugs)) != CHALLENGES or len(slugs) != CHALLENGES:
        problems.append(f"meta.json lists {len(slugs)} challenges, expected {CHALLENGES}")
    used = {c for w in works for c in w.get("ch", [])}
    if used - set(slugs):
        problems.append(f"works.json uses unknown challenges: {sorted(used - set(slugs))}")
    for slug in slugs:
        if slug not in used:
            problems.append(f"no studies for the challenge {slug}")
        if not meta["totals"].get(slug):
            problems.append(f"no OpenAlex total for the challenge {slug}")
    if not all(0 <= i < n_inst for w in works for a in w.get("au", []) for i in a[2]):
        problems.append("works.json refers to an institution that is not in tables.json")
    if not all(0 <= i < n_fund for w in works for i in w.get("fd", []) + [a[0] for a in w.get("aw", [])]):
        problems.append("works.json refers to a funder that is not in tables.json")

    pairs, counts = scan["pairs"], scan["counts"]
    expected = {"very": sum(p["very"] for p in pairs), "related": sum(not p["very"] for p in pairs),
                "crossVery": sum(p["very"] and p["cross"] for p in pairs),
                "crossRelated": sum(not p["very"] and p["cross"] for p in pairs)}
    if counts != expected:
        problems.append(f"scan.json counts {counts} do not match its pairs {expected}")
    if scan["scanned"] > scan["credited"]:
        problems.append("scan.json compares more studies than it was given")
    return problems


def check_minimums(n_works, n_scanned):
    problems = []
    if n_works <= MIN_WORKS:
        problems.append(f"only {n_works} studies in the index, the minimum is more than {MIN_WORKS}")
    if n_scanned <= MIN_SCANNED:
        problems.append(f"only {n_scanned} studies in the scan, the minimum is more than {MIN_SCANNED}")
    return problems


def check_drop(label, new, live):
    """A problem if new is below KEEP_PERCENT of live. Exactly KEEP_PERCENT passes."""
    if new * 100 < live * KEEP_PERCENT:
        return [f"{label} fell from {live} to {new}, more than {100 - KEEP_PERCENT}%"]
    return []


def live_count(name, key):
    """A count from the live site, or None with a warning if it cannot be read."""
    try:
        request = urllib.request.Request(f"{LIVE}{name}.json", headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(request, timeout=30) as r:
            value = json.load(r)[key]
        if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
            raise ValueError(f"{key} is {value!r}")
        return value
    except Exception as e:
        print(f"WARNING: cannot read {key} from the live {name}.json ({type(e).__name__}: {e}); "
              "drop check skipped for this count, fixed minimums still apply")
        return None


def main(args, folder=DATA):
    if set(args) - {"--allow-drop"}:
        raise SystemExit("usage: python validate.py [--allow-drop]")
    data, problems = load(folder)
    problems = problems or check_shape(data)
    if not problems:  # the later checks need complete files
        try:
            problems = check_consistency(data)
        except (KeyError, IndexError, TypeError, AttributeError) as e:
            problems = [f"a record does not have the expected form ({type(e).__name__}: {e})"]
        n_works, n_scanned = len(data["works"]), data["scan"]["scanned"]
        problems += check_minimums(n_works, n_scanned)
        for label, new, name, key in (("studies in the index", n_works, "meta", "records"),
                                      ("studies in the scan", n_scanned, "scan", "scanned")):
            live = live_count(name, key)
            print(f"{label}: {new} now, {live if live is not None else 'unknown'} on the live site")
            drop = check_drop(label, new, live) if live is not None else []
            if drop and "--allow-drop" in args:
                print("ALLOWED:", drop[0])
            else:
                problems += drop
    for p in problems:
        print("PROBLEM:", p)
    print("Not publishing: the live site stays as it is." if problems else "All checks passed.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
