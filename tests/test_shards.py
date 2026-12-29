# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Musa. See LICENSE.
"""Tests for harvest/shards.py on small made-up data. No network access is needed."""
import json, os, shutil, subprocess, sys, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "harvest"))
import shards  # noqa: E402

TEXTS = ["Studies of the malarias in Kano", "Glass crisis, bus and gas", "Àkúrẹ́ yams: Ọ̀yọ́’s soils", "COVID-19 in 2020",
         "İstanbul ΣΟΦΟΣ ﬁsh", "a an the x", "", "under\u200bstanding e\u0301cole's"]
INSTS = [["Uni A", "", "NG", "I1"], ["Uni B", "", "GB", "I2"]]
WORKS = [
    {"id": "W1", "t": "Malaria nets", "c": 1, "y": 2020, "ch": ["health"], "tp": "Malaria", "ref": ["W2", "W9"],
     "au": [["A", "0-1", [1, 0]], ["B", "", [1]]], "fd": [0], "aw": [[0, "G"]], "oa": "https://a.example", "tf": 1},
    {"id": "W2", "t": "Malaria drugs", "c": 5, "tp": "Malaria", "ab": "nets nets"},
    {"id": "W3", "t": "Solar power", "c": 5, "tp": "Malaria", "ref": ["W2"], "ch": ["energy", "health"]},
]


class Shards(unittest.TestCase):
    def test_tokens(self):
        self.assertEqual(shards.tokens(TEXTS[0]), ["study", "malaria", "kano"])
        self.assertEqual(shards.tokens(TEXTS[1]), ["glass", "crisi", "bus", "gas"])
        self.assertEqual(shards.tokens(TEXTS[5]), [])

    @unittest.skipUnless(shutil.which("node"), "needs Node.js")
    def test_tokens_agree_with_the_site(self):
        with open(os.path.join(HERE, "..", "site", "app.js"), encoding="utf-8") as f:
            code = f.read()
        code = code[code.index("const STOP"):]
        code = code[:code.index("\n\n")] + f"\nconsole.log(JSON.stringify({json.dumps(TEXTS)}.map(tokens)))"
        out = subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), [shards.tokens(t) for t in TEXTS])

    def test_postings_hold_gaps_and_doubled_weights(self):
        words, lengths = shards.postings(WORKS)
        self.assertEqual(words["malaria"], [0, 9, 1, 9, 1, 3])  # title 3 + topic 1.5, twice; then topic only
        self.assertEqual(words["net"], [0, 6, 1, 4])
        self.assertEqual(lengths, [15, 19, 15])

    def test_large_groups_are_split_by_third_letter(self):
        words = {"co": [0, 2], "cocoa": [0, 2], "cotton": [1, 2], "yam": [0, 2]}
        self.assertEqual(set(shards.word_files(words)), {"co", "ya"})
        with mock.patch.object(shards, "SPLIT_OVER", 20):
            files = shards.word_files(words)
        self.assertEqual(set(files), {"co", "coc", "cot", "ya"})
        self.assertEqual({t for f in files.values() for t in f}, set(words))

    def test_study_files(self):
        files = shards.study_files(WORKS, INSTS, ["energy", "health"])
        self.assertEqual(files["core"]["id"], [1, 2, 3])
        self.assertEqual(files["core"]["ch"], [[1], [], [0, 1]])
        self.assertEqual((files["core"]["oa"], files["core"]["tf"]), ([0], [0]))
        self.assertEqual(files["links"]["in"], [[1, 0], [], []])
        self.assertEqual(files["people"], [[["A", "0-1", 0]], [], []])  # only authors in Nigeria
        one, two, three = files["d-0"]
        self.assertEqual(one["ref"], [1])                 # W9 is not in the index
        self.assertEqual(two["cby"], [2, 0])              # most cited first
        self.assertEqual(one["top"], [1, 2])              # same topic, most cited first, not itself
        self.assertNotIn("cby", three)


if __name__ == "__main__":
    unittest.main()
