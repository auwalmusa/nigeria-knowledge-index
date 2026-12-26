# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Tests for harvest/scan.py.

The cases and expected answers in tests/fixtures/ were written from the method
description in README.md, without reference to the code, so that the tests do not
repeat the implementation's assumptions. No network access is needed.

Run from the repository root: python -m unittest discover -s tests -v
"""
import json, os, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "harvest"))
import scan  # noqa: E402

FUNDERS = {"F1": "TETFund", "F2": "PTDF", "F3": "Covenant University"}
FILLER = " ".join(f"word{i}" for i in range(60))
LABEL = {"very similar": "very", "closely related": "related", None: None}


def fixture(name):
    with open(os.path.join(HERE, "fixtures", name)) as f:
        return json.load(f)


def work(wid, side):
    """A minimal work that passes the filter, with the authors and institutions of one side of a case."""
    insts = [dict(i, country_code="NG") for i in side["institutions"]]
    authorships = [{"author": {"id": a}, "institutions": insts if k == 0 else []} for k, a in enumerate(side["authors"])]
    if not authorships and insts:
        authorships = [{"author": {}, "institutions": insts}]
    return {"id": wid, "display_name": "Test study", "language": "en", "type": "article",
            "abstract_inverted_index": {w: [k] for k, w in enumerate(FILLER.split())},
            "authorships": authorships, "funders": []}


class Abstract(unittest.TestCase):
    def test_rebuilds_words_in_order(self):
        self.assertEqual(scan.abstract({"soil": [0, 3], "samples": [1], "and": [2]}), "soil samples and soil")

    def test_empty(self):
        self.assertEqual(scan.abstract(None), "")


class Settings(unittest.TestCase):
    """The documented method (README, Duplication scan) must match the code."""

    def test_tfidf_settings(self):
        self.assertEqual(scan.TFIDF, {"stop_words": "english", "ngram_range": (1, 2), "min_df": 2,
                                      "max_df": 0.5, "sublinear_tf": True})

    def test_cut_offs_and_filter(self):
        self.assertEqual((scan.VERY, scan.RELATED, scan.MIN_WORDS), (0.40, 0.30, 50))
        self.assertEqual(scan.KEEP_TYPES, {"article", "review", "conference-paper", "preprint", "book-chapter"})

    def test_title_counts_twice(self):
        w = work("W1", {"authors": ["A1"], "institutions": []})
        w["display_name"] = "Onion storage"
        self.assertEqual(scan.prepare(w, FUNDERS)["text"], f"Onion storage. Onion storage. {FILLER}")


class Bands(unittest.TestCase):
    def test_shown_score_never_crosses_a_cut_off(self):
        for score, shown in [(0.399531, 0.39), (0.40, 0.40), (0.29, 0.29), (0.2999, 0.29), (0.62, 0.62), (1.0, 1.0)]:
            with self.subTest(score=score):
                self.assertEqual(scan.shown(score), shown)
                self.assertEqual(scan.band(shown) == "very", scan.band(score) == "very")

    def test_cases(self):
        for case in fixture("band_cases.json"):
            with self.subTest(score=case["score"]):
                self.assertEqual(scan.band(case["score"]), LABEL[case["expected"]])


class SameTeam(unittest.TestCase):
    def test_cases(self):
        for case in fixture("same_team_cases.json"):
            with self.subTest(case=case["name"]):
                a, b = scan.prepare(work("W1", case["a"]), FUNDERS), scan.prepare(work("W2", case["b"]), FUNDERS)
                self.assertEqual(scan.same_team(a, b), case["expected_same_team"], case["why"])


class Corpus(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.expected = fixture("corpus_expected.json")
        cls.out, cls.ids, cls.team = scan.analyse(fixture("corpus.json"), FUNDERS, run_date="2026-01-01")
        cls.pairs = {tuple(sorted([p["a"]["id"], p["b"]["id"]])): p for p in cls.out["pairs"]}

    def test_filter(self):
        self.assertEqual(self.ids, sorted(self.expected["kept_ids"]))
        self.assertEqual(self.out["scanned"], len(self.expected["kept_ids"]))

    def test_reported_pairs(self):
        self.assertEqual(set(self.pairs), {tuple(p["pair"]) for p in self.expected["reported_pairs"]})
        for p in self.expected["reported_pairs"]:
            with self.subTest(pair=p["pair"]):
                got = self.pairs[tuple(p["pair"])]
                self.assertEqual(got["very"], p["band"] == "very similar")
                self.assertEqual(got["cross"], p["cross_funder"], p["why"])

    def test_same_team_pairs_left_out(self):
        for p in self.expected["not_reported_pairs"]:
            with self.subTest(pair=p["pair"]):
                self.assertNotIn(tuple(p["pair"]), self.pairs, p["reason"])
        self.assertEqual(self.team["very"], len(self.expected["not_reported_pairs"]))

    def test_counts(self):
        very = [p for p in self.expected["reported_pairs"] if p["band"] == "very similar"]
        self.assertEqual(self.out["counts"]["very"], len(very))
        self.assertEqual(self.out["counts"]["crossVery"], sum(p["cross_funder"] for p in very))


if __name__ == "__main__":
    unittest.main()
