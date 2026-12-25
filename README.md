# Nigeria Knowledge Index

A searchable index of Nigerian research, organised by the national challenges it addresses, with links to the institutions, funders and results behind each study. A concept from [NigeriaRxiv](https://ngrxiv.org).

**Live site:** https://auwalmusa.github.io/nigeria-knowledge-index/

## What it does

- **Search** studies about Nigeria by challenge, year and free-to-read status.
- **Challenge pages** show the Nigerian institutions working on each challenge, who funds it, and the most-cited and newest studies.
- **Record pages** link each study to the studies it cites and that cite it, its authors' ORCID iDs and its funders.
- **Match a problem** ranks studies, institutions and researchers for a problem described in plain words.
- **Funders** shows what each funder, including TETFund, has paid for.

## How it works

The index follows four steps: **Record, Link, Translate, Use**.

| Step | In this repository |
|---|---|
| Record | `harvest/harvest.py` downloads records from [OpenAlex](https://openalex.org) |
| Link | `harvest/build.py` joins records by OpenAlex identifiers (studies, institutions, funders) |
| Translate | Not yet: plain-language summaries need editors |
| Use | `site/` is the website: search, challenge pages and Match a problem |

Every night, `.github/workflows/refresh.yml` runs the two scripts and publishes `site/` on GitHub Pages.

The pages use the [Nigerian Design System](https://www.design.gov.ng) stylesheet (`site/assets/nds/`, MIT licence) and Inter served from `site/assets/fonts/`. The site is a concept, not a government service, so it carries no coat of arms and no official-website banner.

## Which records it holds

For each of ten national challenges (the NigeriaRxiv challenges), the most-cited studies since 2010 and the newest ones, plus studies that record TETFund funding. Each study has an author at a Nigerian institution, mentions Nigeria in its title or abstract, and has fewer than 40 authors. Challenges are tagged automatically from OpenAlex's Sustainable Development Goal labels or from keywords, so some studies sit under the wrong challenge.

## Sources

| Source | Status |
|---|---|
| OpenAlex | Connected |
| NigeriaRxiv | Ready to connect through its OAI-PMH feed once the pilot opens |
| NIRIS (NgREN), NERD and NAPiD, NOTAP | Not connected yet |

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
