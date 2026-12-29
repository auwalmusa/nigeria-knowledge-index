# Nigeria Knowledge Index

An open index that turns Nigerian research into results: find the closest earlier studies, the experts and partners behind them, and help funders and entrepreneurs take proven work further.

[Auwal Musa](https://orcid.org/0000-0002-9356-9938)

[[Website](https://ngki.org)] [[Duplication scan](https://ngki.org/#scan)] [[DOI](https://doi.org/10.5281/zenodo.25665293)] [[BibTeX](#citation)]

[![Nigeria Knowledge Index](assets/ngki.png)](assets/ngki.png)

## Introduction

The Nigeria Knowledge Index (NGKI) links Nigerian research outputs to their authors, institutions, funders and national development challenges. It is built from open bibliographic records in OpenAlex, refreshed every night, and served as a static website at [ngki.org](https://ngki.org).

NGKI helps answer practical questions before research money is spent: which earlier Nigerian studies are closest to a planned one, who did them, who funded them, and who could take the work further. It holds a sample of Nigerian research from OpenAlex, so no match does not prove a study is new. Its duplication scan compares the titles and abstracts of studies credited to Nigerian research funders and reports very similar studies by different teams, including pairs credited to different funders.

NGKI is an independent project and is not affiliated with any government agency.

## Features

- **Search** across studies, researchers, institutions and funders, with filters by national challenge, year and open access.
- **Match a problem**: describe a planned study in one sentence and retrieve the closest Nigerian studies and the teams behind them.
- **Challenge pages** for ten national challenges, with institutions, funders, and the most-cited and most recent studies.
- **Record pages** with references, citing works, ORCID iDs and funders.
- **Funder pages**, including the outputs that acknowledge TETFund.
- **Duplication scan** of studies credited to Nigerian research funders.

## Installation

```
git clone https://github.com/auwalmusa/nigeria-knowledge-index.git
cd nigeria-knowledge-index
python -m pip install -r requirements.txt
```

Python 3.12 is used in continuous integration. The harvest and build scripts use the standard library only; the duplication scan requires scikit-learn.

## Usage

```
cd harvest
export OPENALEX_API_KEY=<key>   # optional, raises the OpenAlex API allowance
python harvest.py               # download records into harvest/raw/
python build.py                 # write site/data/works.json, tables.json, meta.json and s/
python scan.py                  # write site/data/scan.json and site/data/scan-ids.txt

cd ../site
python -m http.server 8000      # open http://localhost:8000
```

Downloads are cached in `harvest/raw/`. Delete that folder to fetch fresh records.

## Tests

```
python -m unittest discover -s tests -v
```

The tests need no network access and run on every pull request. Their cases and expected answers ([`tests/fixtures/`](tests/fixtures)) were written from the method description below, independently of the code.

## Data

Records are retrieved from the [OpenAlex](https://openalex.org) API. For each of ten national challenges, NGKI collects the most-cited works published since 2010 and the most recent works that have a Nigerian affiliation and mention Nigeria in the title or abstract, together with works that record TETFund funding. Works with 40 or more authors are excluded. Challenges are assigned from OpenAlex Sustainable Development Goal labels and keyword rules.

The pipeline runs every night at 02:17 UTC on GitHub Actions ([`refresh.yml`](.github/workflows/refresh.yml)) and deploys `site/` to GitHub Pages. Failed downloads are tried again up to six times with growing waits ([`net.py`](harvest/net.py)).

So that pages open quickly on slow connections, [`shards.py`](harvest/shards.py) splits the records into small files, and the site loads only those a page needs. The complete records stay available as [`works.json`](https://ngki.org/data/works.json).

Before each deployment, [`validate.py`](harvest/validate.py) checks the data files. The run stops, and the live site stays as it is, if:

- a file is damaged, or its counts and references do not agree;
- the small files for the site are missing or do not match `works.json`;
- the index holds 3,000 studies or fewer, or the scan compares 5,000 or fewer;
- either count is more than 5% below the live site. If the live site cannot be read, only this check is skipped.

A slow fall of less than 5% a night is not stopped, so each run prints the old and new counts. To publish an intended reduction, run the workflow by hand from the Actions tab with "Publish even if the number of studies fell by more than 5%" ticked.

## Duplication scan

| Step | Method |
|---|---|
| Corpus | OpenAlex works that record funding from a funder based in Nigeria and have a Nigerian affiliation |
| Filter | English articles, reviews, conference papers, preprints and book chapters with an abstract of at least 50 words |
| Representation | TF-IDF over title (weighted twice) and abstract, unigrams and bigrams, English stop words removed |
| Similarity | Cosine similarity across all pairs |
| Exclusion | Pairs from the same team: a shared author, a shared institution, one institution part of the other in OpenAlex's lineage, at any level (for example a university and its teaching hospital), or an identical institution name |
| Bands | 0.40 or above: very similar. 0.30 to 0.40: closely related. Shown scores are rounded down to two decimals |
| Funders | A pair is marked as different funders when the two studies share no Nigerian funder |

The run of 26 December 2026 compared 16,635 studies credited to 39 funders based in Nigeria and reported 9 very similar pairs and 116 closely related pairs from different institutions; 76 of these pairs share no Nigerian funder. Its output and the list of studies compared are archived in [`results/`](results). Release v0.2.0 covered TETFund only (8,183 studies; 8 very similar and 85 closely related pairs). Similarity scores measure textual overlap; each pair requires review by subject experts.

### Reproducing the results

The archived run can be repeated on the same studies:

```
cd harvest
python scan.py --ids ../results/scan-2026-12-26-ids.txt
```

This downloads the 16,635 listed studies from OpenAlex and writes `site/data/scan.json`. Records in OpenAlex change over time, so a later run can differ slightly. The `credited` figure counts only the listed studies on such a rerun (16,635 rather than 20,371). On 26 December 2026 this command reproduced every pair, score, band, funder flag and count in the archive, with scikit-learn 1.5.2 and 1.9.1.

The statistics reported in the preprint, including the sensitivity of the counts to the cut-off and to the scan's scope, are recomputed from the same list by running `python analysis/paper_stats.py` from the repository root, which writes `results/paper-stats-2026-12-26.json`.

- Salton, G., & Buckley, C. (1988). Term-weighting approaches in automatic text retrieval. *Information Processing & Management*, 24(5), 513-523. https://doi.org/10.1016/0306-4573(88)90021-0
- Garner, H. R., McIver, L. J., & Waitzkin, M. B. (2013). Research funding: Same work, twice the money? *Nature*, 493, 599-601. https://doi.org/10.1038/493599a

## Repository structure

```
.
├── .github/workflows/
│   ├── refresh.yml                 nightly harvest, build, scan and deploy
│   └── test.yml                    tests on every pull request
├── analysis/
│   └── paper_stats.py              statistics reported in the preprint
├── assets/                         README figure
├── harvest/
│   ├── harvest.py                  OpenAlex harvester
│   ├── net.py                      API requests with retries
│   ├── build.py                    site data builder
│   ├── shards.py                   small files for the site
│   ├── scan.py                     duplication scan
│   └── validate.py                 checks before publishing
├── results/                        archived scan output and the studies compared
├── site/                           static website
│   ├── index.html
│   ├── app.js
│   └── assets/                     styles, Nigerian Design System, Inter
├── tests/                          tests and fixtures
├── ACKNOWLEDGEMENTS
├── CITATION.cff
├── LICENSE                         AGPL-3.0-or-later (code)
├── LICENSE-CONTENT                 CC BY 4.0 (content)
└── requirements.txt
```

## Citation

```
@software{musa2026ngki,
  author    = {Musa, Auwal},
  title     = {Nigeria Knowledge Index},
  year      = {2026},
  version   = {v0.3.0},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.25701482},
  url       = {https://doi.org/10.5281/zenodo.25701482}
}
```

To cite all versions, use [10.5281/zenodo.25665293](https://doi.org/10.5281/zenodo.25665293).

## Acknowledgements

NGKI builds on open data and open-source software. See [ACKNOWLEDGEMENTS](ACKNOWLEDGEMENTS).

## License

The code is released under the [GNU Affero General Public License v3.0 or later](LICENSE). Content created by the project, including scan results and challenge groupings, is released under [CC BY 4.0](LICENSE-CONTENT). Research records from OpenAlex are CC0.

Copyright © 2026 Auwal Musa.
