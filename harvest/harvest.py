# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (c) 2026 Auwal Muhammad Musa. See LICENSE.
"""Record engine, version 0.1: harvest Nigerian research records from OpenAlex.

For each national challenge (the ten NigeriaRxiv challenges) it takes the most-cited
Nigerian works since 2010 and the newest ones, plus works funded by TETFund.
Challenge records must mention Nigeria in the title or abstract.
It keeps only the fields the index shows, and writes raw pages to raw/ so the
build step can run again without new downloads.
"""
import datetime, json, os, sys, time, urllib.parse, urllib.request

BASE = "https://api.openalex.org/works"
TODAY = datetime.date.today().isoformat()
API_KEY = os.environ.get("OPENALEX_API_KEY", "")  # free key, stored as a GitHub secret; never in the code
NG = "authorships.institutions.country_code:NG"
COMMON = f"{NG},authors_count:<40,is_retracted:false,is_paratext:false,type:article|review|preprint|book-chapter|dissertation|report"
SDG = "sustainable_development_goals.id:https://metadata.un.org/sdg/"

CHALLENGES = [
    ("electricity-and-energy", "Electricity and energy", "SDG 7", {"filter": SDG + "7"}),
    ("food-security-and-agriculture", "Food security and agriculture", "SDG 2", {"filter": SDG + "2"}),
    ("infectious-disease-and-amr", "Malaria, infectious disease and antimicrobial resistance", "SDG 3",
     {"search": 'malaria OR tuberculosis OR "Lassa fever" OR cholera OR typhoid OR antimicrobial OR "antibiotic resistance" OR HIV'}),
    ("maternal-and-child-health", "Maternal, newborn and child health", "SDG 3",
     {"search": 'maternal OR neonatal OR newborn OR antenatal OR pregnancy OR immunization OR stunting OR "child health"'}),
    ("water-and-sanitation", "Water and sanitation", "SDG 6", {"filter": SDG + "6"}),
    ("climate-flooding-and-desertification", "Climate, flooding and desertification", "SDG 13", {"filter": SDG + "13"}),
    ("niger-delta-environment", "Oil pollution and the Niger Delta environment", "SDGs 14 and 15",
     {"search": '"oil spill" OR "gas flaring" OR "Niger Delta" OR "crude oil pollution" OR "petroleum hydrocarbon"'}),
    ("learning-and-out-of-school-children", "Learning outcomes and out-of-school children", "SDG 4", {"filter": SDG + "4"}),
    ("jobs-enterprise-and-the-economy", "Jobs, enterprise and the economy", "SDG 8", {"filter": SDG + "8"}),
    ("security-and-peacebuilding", "Security and peacebuilding", "SDG 16",
     {"search": 'insecurity OR terrorism OR banditry OR "Boko Haram" OR kidnapping OR peacebuilding OR "armed conflict" OR "farmer-herder"'}),
]
EXTRA = [("tetfund", {"filter": "funders.id:F4320325463"})]  # Tertiary Education Trust Fund in OpenAlex

SELECT = ("id,doi,display_name,publication_year,publication_date,type,primary_location,open_access,"
          "cited_by_count,authorships,abstract_inverted_index,keywords,primary_topic,funders,awards,"
          "referenced_works,related_works")


def get(params):
    if API_KEY:
        params = {**params, "api_key": API_KEY}
    url = BASE + "?" + urllib.parse.urlencode(params, safe=":,|<>/")
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return json.load(r), url
        except Exception as e:  # retry on network hiccups
            print("retry", attempt, str(e).replace(API_KEY, "***") if API_KEY else e, file=sys.stderr)
            time.sleep(3 * (attempt + 1))
    raise SystemExit("failed: " + (url.replace(API_KEY, "***") if API_KEY else url))


def run():
    os.makedirs("raw", exist_ok=True)
    plan = []
    for slug, _, _, q in CHALLENGES + [(s, None, None, q) for s, q in EXTRA]:
        f = COMMON + ("," + q["filter"] if "filter" in q else "")
        if slug != "tetfund":  # challenge pages hold studies about Nigeria, not just with a Nigerian co-author
            f += ",title_and_abstract.search:" + (f"({q['search']}) AND Nigeria" if "search" in q else "Nigeria")
        plan.append((slug, "cited", {"filter": f + ",from_publication_date:2010-01-01", "sort": "cited_by_count:desc"}, 2))
        plan.append((slug, "newest", {"filter": f + f",to_publication_date:{TODAY}", "sort": "publication_date:desc"}, 1))
    totals, cost = {}, 0.0
    for slug, kind, p, pages in plan:
        for page in range(1, pages + 1):
            out = f"raw/{slug}-{kind}-{page}.json"
            if os.path.exists(out):
                continue
            data, url = get({**p, "per-page": 200, "page": page, "select": SELECT})
            cost += data["meta"].get("cost_usd") or 0
            json.dump(data, open(out, "w"))
            print(slug, kind, page, len(data["results"]), "of", data["meta"]["count"])
            time.sleep(0.3)
        # true total for the challenge, from the unfiltered-by-date query
    for slug, _, _, q in CHALLENGES + [(s, None, None, q) for s, q in EXTRA]:
        f = COMMON + ("," + q["filter"] if "filter" in q else "")
        if slug != "tetfund":  # challenge pages hold studies about Nigeria, not just with a Nigerian co-author
            f += ",title_and_abstract.search:" + (f"({q['search']}) AND Nigeria" if "search" in q else "Nigeria")
        data, _ = get({"filter": f, "per-page": 1, "select": "id"})
        totals[slug] = data["meta"]["count"]
        cost += data["meta"].get("cost_usd") or 0
    data, _ = get({"filter": "authorships.institutions.country_code:NG", "per-page": 1, "select": "id"})
    nigeria_all = data["meta"]["count"]
    json.dump({"totals": totals, "harvested": TODAY, "openalexNigeria": nigeria_all,
               "challenges": [[s, n, g] for s, n, g, _ in CHALLENGES]}, open("raw/meta.json", "w"))
    print("totals", totals, "cost_usd", round(cost, 4))


if __name__ == "__main__":
    run()
