# Nigeria Knowledge Index

An open index that turns Nigerian research into results: find the closest earlier studies, the experts and partners behind them, and help funders and entrepreneurs take proven work further.

[Auwal Musa](https://orcid.org/0000-0002-9356-9938)

[[Website](https://ngki.org)] [[Duplication scan](https://ngki.org/#scan)] [[DOI](https://doi.org/10.5281/zenodo.25665293)] [[BibTeX](#citation)]

[![Nigeria Knowledge Index](assets/ngki.png)](assets/ngki.png)

## Introduction

The Nigeria Knowledge Index (NGKI) links Nigerian research outputs to their authors, institutions, funders and national development challenges. It is built from open bibliographic records in OpenAlex, refreshed every night, and served as a static website at [ngki.org](https://ngki.org).

NGKI helps answer practical questions before research money is spent: which earlier Nigerian studies are closest to a planned one, who did them, who funded them, and who could take the work further. It holds a sample of Nigerian research from OpenAlex, so no match does not prove a study is new. Its duplication scan compares the titles and abstracts of TETFund-funded studies and reports very similar studies carried out by different teams.

NGKI is an independent project and is not affiliated with any government agency.

## Features

- **Search** across studies, researchers, institutions and funders, with filters by national challenge, year and open access.
- **Match a problem**: describe a planned study in one sentence and retrieve the closest Nigerian studies and the teams behind them.
- **Challenge pages** for ten national challenges, with institutions, funders, and the most-cited and most recent studies.
- **Record pages** with references, citing works, ORCID iDs and funders.
- **Funder pages**, including the outputs that acknowledge TETFund.
- **Duplication scan** of TETFund-funded studies.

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
python build.py                 # write site/data/works.json, tables.json and meta.json
python scan.py                  # write site/data/scan.json

cd ../site
python -m http.server 8000      # open http://localhost:8000
```

## Data

Records are retrieved from the [OpenAlex](https://openalex.org) API. For each of ten national challenges, NGKI collects the most-cited works published since 2010 and the most recent works that have a Nigerian affiliation and mention Nigeria in the title or abstract, together with works that record TETFund funding. Works with 40 or more authors are excluded. Challenges are assigned from OpenAlex Sustainable Development Goal labels and keyword rules.

The pipeline runs every night at 02:17 UTC on GitHub Actions ([`refresh.yml`](.github/workflows/refresh.yml)) and deploys `site/` to GitHub Pages.

## Duplication scan

| Step | Method |
|---|---|
| Corpus | OpenAlex works that record TETFund funding and have a Nigerian affiliation |
| Filter | English articles, reviews, conference papers, preprints and book chapters with an abstract of at least 50 words |
| Representation | TF-IDF over title (weighted twice) and abstract, unigrams and bigrams, English stop words removed |
| Similarity | Cosine similarity across all pairs |
| Exclusion | Pairs that share an author or an institution |
| Bands | 0.40 or above: very similar. 0.30 to 0.40: closely related |

At release v0.2.0 (26 December 2026) the scan compared 8,183 studies and reported 8 very similar pairs and 85 closely related pairs from different institutions. Similarity scores measure textual overlap; each pair requires review by subject experts.

- Salton, G., & Buckley, C. (1988). Term-weighting approaches in automatic text retrieval. *Information Processing & Management*, 24(5), 513-523. https://doi.org/10.1016/0306-4573(88)90021-0
- Garner, H. R., McIver, L. J., & Waitzkin, M. B. (2013). Research funding: Same work, twice the money? *Nature*, 493, 599-601. https://doi.org/10.1038/493599a

## Repository structure

```
.
├── .github/workflows/refresh.yml   nightly harvest, build, scan and deploy
├── assets/                         README figure
├── harvest/
│   ├── harvest.py                  OpenAlex harvester
│   ├── build.py                    site data builder
│   └── scan.py                     duplication scan
├── site/                           static website
│   ├── index.html
│   ├── app.js
│   └── assets/                     styles, Nigerian Design System, Inter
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
  version   = {v0.2.0},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.25665294},
  url       = {https://doi.org/10.5281/zenodo.25665294}
}
```

To cite all versions, use [10.5281/zenodo.25665293](https://doi.org/10.5281/zenodo.25665293).

## Acknowledgements

NGKI builds on open data and open-source software. See [ACKNOWLEDGEMENTS](ACKNOWLEDGEMENTS).

## License

The code is released under the [GNU Affero General Public License v3.0 or later](LICENSE). Content created by the project, including scan results and challenge groupings, is released under [CC BY 4.0](LICENSE-CONTENT). Research records from OpenAlex are CC0.

Copyright © 2026 Auwal Musa.
