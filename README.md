# Nigeria Knowledge Index

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25665293.svg)](https://doi.org/10.5281/zenodo.25665293)

Find Nigerian research, the people behind it and who paid for it, and check whether a study has already been done before you start. A concept from [NigeriaRxiv](https://ngrxiv.org). It is a prototype, not a government service, and no public body has endorsed it.

**Live site:** https://ngki.org (also at https://auwalmusa.github.io/nigeria-knowledge-index/)

## What it is for

Nigeria now stores its research: NERD holds the country's academic records and NAPiD indexes its journals. The index is designed to put those records to use by linking them, not to replace or copy them.

- **Researchers and supervisors:** check whether Nigeria has already done or funded a study before it starts, and find partners in other universities.
- **Funders such as TETFund:** see what each grant produced, and (planned) which projects are ready for their next stage on the TRL 1 to 9 scale.
- **Entrepreneurs and industry:** find the research, experts and institutions behind an idea.
- **Policy makers:** see who works on each national challenge, and where the gaps are.

## What the site does today

- **One search box** for studies, researchers, institutions or funders, with optional filters (national challenge, year, free to read) and a "Narrow by challenge" list beside the results.
- **Match a problem:** describe a planned study in plain words and get the closest Nigerian studies and the researchers and institutions behind them.
- **Challenge pages** show the Nigerian institutions working on each of ten national challenges, who funds them, and the most-cited and newest studies.
- **Record pages** link each study to the studies it cites and that cite it, its authors' ORCID iDs and its funders.
- **Funders** shows what each funder, including TETFund, has paid for.
- **Duplication scan** (`#scan`, built nightly by `harvest/scan.py`) compares the titles and abstracts of every study that records TETFund funding and lists very similar studies by different teams. It is automatic and needs expert review; see the page for its method and limits.

## How it works

Four steps: **Reuse, Link, Translate, Use**. The index collects nothing new; it reuses records that already exist.

| Step | In this repository | Status |
|---|---|---|
| Reuse | `harvest/harvest.py` downloads records from [OpenAlex](https://openalex.org) | OpenAlex connected; NIRIS, NERD and NAPiD, TETFund grants, NOTAP patents and NigeriaRxiv not yet |
| Link | `harvest/build.py` joins records by OpenAlex identifiers (studies, institutions, funders) | Working |
| Translate | Plain-language summaries | Planned: needs editors |
| Use | `site/` is the website: search, Match a problem, challenge, record and funder pages | Working |

Every night, and whenever `main` changes, `.github/workflows/refresh.yml` runs the two scripts and publishes `site/` on GitHub Pages.

The pages use the [Nigerian Design System](https://www.design.gov.ng) stylesheet (`site/assets/nds/`, MIT licence) and Inter served from `site/assets/fonts/` (SIL Open Font License 1.1). The site is a concept, not a government service, so it carries no coat of arms and no official-website banner.

## Which records it holds

For each of ten national challenges (the NigeriaRxiv challenges), the most-cited studies since 2010 and the newest ones, plus studies that record TETFund funding. Each study has an author at a Nigerian institution, mentions Nigeria in its title or abstract, and has fewer than 40 authors. Challenges are tagged automatically from OpenAlex's Sustainable Development Goal labels or from keywords, so some studies sit under the wrong challenge.

## Sources

| Source | Status |
|---|---|
| OpenAlex | Connected |
| NigeriaRxiv | Ready to connect through its OAI-PMH feed once the pilot opens |
| NIRIS (NgREN), NERD and NAPiD, TETFund grant awards, NOTAP | Not connected yet: each needs its owner's agreement |

## Running it yourself

```bash
cd harvest
python harvest.py      # set OPENALEX_API_KEY first for the higher free allowance
python build.py
cd ../site && python -m http.server 8000   # then open http://localhost:8000
```

The OpenAlex key lives only in the repository's secrets (`OPENALEX_API_KEY`), never in the code.

## Data

Records come from OpenAlex, which releases its data under CC0.

## How to cite

Musa, A. (2026). *Nigeria Knowledge Index* (Version v0.2.0) [Software]. Zenodo. https://doi.org/10.5281/zenodo.25665294

To cite all versions, use https://doi.org/10.5281/zenodo.25665293. Each GitHub release is archived on Zenodo with its own DOI and copied to Software Heritage.

## Licence

Copyright (c) 2026 Auwal Musa.

| What | Licence | What it means |
|---|---|---|
| Code (`harvest/`, `site/app.js`, `site/index.html`, `site/assets/site.css`, `.github/`) | [GNU AGPL v3.0 or later](LICENSE) | Anyone may use, study and change the code. Anyone who runs a changed version as a website or service must publish their full source code under the same licence and keep the copyright notices. |
| Content the project creates (page text, the duplication scan results, the national challenge groupings and other curation) | [CC BY 4.0](LICENSE-CONTENT) | Free to reuse with credit: "Nigeria Knowledge Index (https://ngki.org), Auwal Musa". |
| Research records from OpenAlex | CC0 | Free for anyone, as OpenAlex publishes them. |
| Nigerian Design System stylesheet | [MIT](site/assets/nds/LICENSE) | |
| Inter font | [SIL OFL 1.1](site/assets/fonts/OFL.txt) | |
