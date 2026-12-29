# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Tests for harvest/validate.py on small made-up data. No network access is needed."""
import contextlib, copy, io, json, os, sys, tempfile, unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "harvest"))
import shards, validate  # noqa: E401, E402

SLUGS = [f"challenge-{i}" for i in range(10)]


def site_data(n=4000, scanned=6000):
    """Complete, consistent data for a site with n studies."""
    works = [{"id": f"W{i}", "t": f"Study {i}", "au": [["A. Author", "", [0]]], "fd": [0], "aw": [[0, "G1"]], "c": i % 7,
              "ch": [SLUGS[i % 10]]} for i in range(n)]
    pairs = [{"s": 0.5, "very": True, "cross": True}, {"s": 0.35, "very": False, "cross": False},
             {"s": 0.33, "very": False, "cross": True}]
    return {
        "works": works,
        "tables": {"insts": [["University", "", "NG", "I1"]], "funders": [["Funder", "F1"]]},
        "meta": {"totals": dict.fromkeys(SLUGS, 9), "harvested": "2026-12-29", "openalexNigeria": 9, "records": n,
                 "challenges": [[s, s, "SDG 1"] for s in SLUGS], "refresh": "nightly"},
        "scan": {"run": "2026-12-29", "credited": 7000, "scanned": scanned, "funders": [{"id": "F1"}],
                 "cutoffs": {"very": 0.4, "related": 0.3},
                 "counts": {"very": 1, "related": 2, "crossVery": 1, "crossRelated": 1}, "pairs": pairs},
    }


BASE = site_data()


class Main(unittest.TestCase):
    def run_on(self, data, live=(4000, 6000), args=(), raw=None, search=None):
        """Exit status and printed text for data on disk. live is (index, scan); raw replaces files by text.
        search(folder of the search files) is called after they are written; without it they are not checked."""
        with tempfile.TemporaryDirectory() as folder:
            for name, value in data.items():
                with open(os.path.join(folder, name + ".json"), "w") as f:
                    f.write((raw or {}).get(name) or json.dumps(value))
            answers = {"meta": live[0], "scan": live[1]}
            text = io.StringIO()
            checks = {"live_count": lambda name, key: answers[name]}
            if search is None:
                checks["check_search_files"] = lambda data, folder: []
            with mock.patch.multiple(validate, **checks), contextlib.redirect_stdout(text):
                if search is not None:
                    shards.write(folder)
                    search(os.path.join(folder, "s", os.listdir(os.path.join(folder, "s"))[0]))
                status = validate.main(list(args), folder)
        return status, text.getvalue()

    def test_good_data_passes(self):
        status, text = self.run_on(BASE)
        self.assertEqual(status, 0, text)

    def test_drop_limit_is_five_percent(self):
        for n, status in ((3800, 0), (3799, 1)):  # 95% of 4,000 is 3,800
            with self.subTest(index=n):
                self.assertEqual(self.run_on(site_data(n=n))[0], status)
        for n, status in ((5700, 0), (5699, 1)):  # 95% of 6,000 is 5,700
            with self.subTest(scan=n):
                self.assertEqual(self.run_on(site_data(scanned=n))[0], status)

    def test_allow_drop_skips_only_the_drop_check(self):
        self.assertEqual(self.run_on(site_data(n=3500), args=["--allow-drop"])[0], 0)
        self.assertEqual(self.run_on(site_data(n=3000), args=["--allow-drop"])[0], 1)

    def test_minimums_hold_when_the_live_site_cannot_be_read(self):
        self.assertEqual(self.run_on(site_data(n=3001, scanned=5001), live=(None, None))[0], 0)
        self.assertEqual(self.run_on(site_data(n=3000), live=(None, None))[0], 1)
        self.assertEqual(self.run_on(site_data(scanned=5000), live=(None, None))[0], 1)

    def test_unreadable_files_are_refused(self):
        for name in BASE:
            for text in ('{"cut": [1, 2', '{"a": NaN}', "[]", "{}", "null"):
                with self.subTest(file=name, text=text):
                    self.assertEqual(self.run_on(BASE, raw={name: text})[0], 1)

    def test_missing_file_is_refused(self):
        for name in BASE:
            with self.subTest(file=name):
                self.assertEqual(self.run_on({k: v for k, v in BASE.items() if k != name})[0], 1)

    def test_missing_or_empty_keys_are_refused(self):
        for name, keys in validate.KEYS.items():
            for key, kind in keys.items():
                for change in ("missing", "empty"):
                    if change == "empty" and kind is int:
                        continue
                    with self.subTest(file=name, key=key, change=change):
                        data = copy.copy(BASE)
                        data[name] = {k: v for k, v in BASE[name].items() if k != key}
                        if change == "empty":
                            data[name][key] = kind()
                        self.assertEqual(self.run_on(data)[0], 1)

    def test_data_that_does_not_agree_is_refused(self):
        def edit(name, change):
            data = copy.deepcopy(BASE)
            change(data[name])
            return data

        cases = {
            "wrong total": edit("meta", lambda m: m.update(records=3999)),
            "repeated ID": edit("works", lambda w: w[1].update(id="W0")),
            "unknown institution": edit("works", lambda w: w[0]["au"][0].__setitem__(2, [1])),
            "unknown funder": edit("works", lambda w: w[0].update(fd=[1])),
            "unknown grant funder": edit("works", lambda w: w[0].update(aw=[[1, "G1"]])),
            "unknown challenge": edit("works", lambda w: w[0].update(ch=["other"])),
            "missing title": edit("works", lambda w: w[0].pop("t")),
            "broken author": edit("works", lambda w: w[0].update(au=[["A. Author"]])),
            "challenge without studies": edit("works", lambda w: [x.update(ch=[SLUGS[0]]) for x in w]),
            "challenge without a total": edit("meta", lambda m: m["totals"].update({SLUGS[0]: 0})),
            "nine challenges": edit("meta", lambda m: m["challenges"].pop()),
            "wrong pair count": edit("scan", lambda s: s["counts"].update(very=2)),
            "more compared than given": edit("scan", lambda s: s.update(credited=5999)),
        }
        for name, data in cases.items():
            with self.subTest(case=name):
                self.assertEqual(self.run_on(data)[0], 1)


    def test_search_files_are_checked(self):
        def change(name, edit):
            def apply(folder):
                path = os.path.join(folder, name + ".json")
                with open(path) as f:
                    data = json.load(f)
                edit(data)
                with open(path, "w") as f:
                    json.dump(data, f)
            return apply

        status, text = self.run_on(BASE, search=lambda folder: None)
        self.assertEqual(status, 0, text)
        cases = {
            "file missing": lambda folder: os.remove(os.path.join(folder, "c-3.json")),
            "folder missing": lambda folder: os.rename(folder, folder + "-old"),
            "study missing from cards": change("c-0", lambda d: d.pop()),
            "study missing from links": change("links", lambda d: d["in"].pop()),
            "wrong study": change("core", lambda d: d["id"].reverse()),
            "no words": change("core", lambda d: d["words"].clear()),
            "other tables": change("tables", lambda d: d["funders"].clear()),
        }
        for name, search in cases.items():
            with self.subTest(case=name):
                status, text = self.run_on(BASE, search=search)
                self.assertEqual(status, 1)
                self.assertIn("search files", text)


class LiveCount(unittest.TestCase):
    def read(self, answer):
        def urlopen(request, timeout):
            if isinstance(answer, Exception):
                raise answer
            return contextlib.closing(io.BytesIO(answer))
        with mock.patch("urllib.request.urlopen", urlopen), contextlib.redirect_stdout(io.StringIO()) as text:
            return validate.live_count("meta", "records"), text.getvalue()

    def test_reads_the_count(self):
        self.assertEqual(self.read(b'{"records": 5536}'), (5536, ""))

    def test_warns_when_it_cannot(self):
        for answer in (OSError("offline"), b"<html>", b"{}", b"[]", b'{"records": 0}', b'{"records": "many"}'):
            with self.subTest(answer=answer):
                value, text = self.read(answer)
                self.assertIsNone(value)
                self.assertIn("WARNING", text)


if __name__ == "__main__":
    unittest.main()
