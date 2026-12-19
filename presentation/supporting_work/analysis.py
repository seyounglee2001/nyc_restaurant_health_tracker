"""Prepare visit counts for the four R graphs. Run with Python 3.9+."""
from collections import Counter, defaultdict
from pathlib import Path
import csv
import gzip
import json
import re
import sys

here = Path(__file__).resolve().parent
snapshot = here / "inspections_2026-11-20.csv.gz"
fields = ["CAMIS", "DBA", "CUISINE DESCRIPTION", "NTA", "INSPECTION DATE",
          "INSPECTION TYPE", "SCORE", "VIOLATION CODE", "RECORD DATE"]

# A few brands include a store number, a terminal, or a second brand after the name.
prefixes = """DUNKIN STARBUCKS MCDONALDS SUBWAY POPEYES CHIPOTLE DOMINOS BURGERKING
TACOBELL PAPAJOHNS KENNEDYFRIEDCHICKEN WENDYS CARVEL GOLDENKRUST SWEETGREEN
JUSTSALAD KFC SHAKESHACK CROWNFRIEDCHICKEN PRETAMANGER LEPAINQUOTIDIEN
VANLEEUWENICECREAM JOETHEJUICE CHICKFILA CHOPT GONGCHA BLANKSTREET PIZZAHUT""".split()

# Project categories. Each code has a single home, but one visit can have several types.
codes = {
    "Food temperature": "02A 02B 02C 02D 02G 02H 02I 09B",
    "Food handling and hygiene": "03A 03B 03C 03D 03F 03G 04B 04C 04D 04E 04F 04H 04I 04P 06A 06B 06C 06D 06E 06F 09A 10G 10H 28-05 28-07",
    "Pests and prevention": "04K 04L 04M 04N 04O 08A 08B 08C 28-06",
    "Records and notices": "02F 03I 04A 05H 06G 06H 06I 09E",
    "Facilities and equipment": "03E 04J 05A 05B 05C 05D 05E 05F 09C 09D 10A 10B 10C 10D 10E 10F",
    "Other": "07A"
}
category = {code: label for label, values in codes.items() for code in values.split()}
assert len(category) == sum(len(values.split()) for values in codes.values())
metrics = ["A", *codes, "02B", "02G", "10F", "A_with_temperature"]


def project_file(raw_path):
    # Keep every source row, in order, but omit addresses, phone numbers and unused fields.
    with open(raw_path, encoding="utf-8-sig", newline="") as src, \
            gzip.open(snapshot, "wt", encoding="utf-8", newline="") as out:
        reader = csv.reader(src)
        header = next(reader)
        indexes = [header.index(f) for f in fields]
        writer = csv.writer(out)
        writer.writerow(fields)
        for row in reader:
            writer.writerow([row[j] for j in indexes])


def name_key(dba, merge=True):
    key = re.sub("[^A-Z0-9]", "", dba.upper())
    if merge:
        if key == "KENTUCKYFRIEDCHICKEN":
            return "KFC"
        for prefix in prefixes:
            if key.startswith(prefix):
                return prefix
    return key


def read_visits():
    places, visits = {}, {}
    all_initial = set()
    with gzip.open(snapshot, "rt", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        assert next(reader) == fields
        for n, row in enumerate(reader, start=1):
            site, dba, cuisine, nta, date, kind, score, code, recorded = row
            assert recorded == "11/20/2026"
            assert places.setdefault(site, dba) == dba
            if kind != "Cycle Inspection / Initial Inspection":
                continue
            key = (site, date)
            all_initial.add(key)
            mm, dd, year = date.split("/")
            if int(year) < 2023 or not score:
                continue
            # One score per visit. A set prevents counting a category twice.
            v = visits.setdefault(key, dict(site=site, date=year+mm+dd, year=year,
                                          cuisine=cuisine, nta=nta, score=int(score), flags=set()))
            assert (v["score"], v["cuisine"], v["nta"]) == (int(score), cuisine, nta)
            if int(score) <= 13:
                v["flags"].add("A")
            if code:
                v["flags"].update([category[code], code])
            else:
                assert int(score) == 0
    for v in visits.values():
        if {"A", "Food temperature"} <= v["flags"]:
            v["flags"].add("A_with_temperature")
    info = dict(rows=n, sites=len(places), initial=len(all_initial), in_period=len(visits))
    return places, list(visits.values()), info


def classify(places, visits, merge=True, cutoff=20):
    names = {site: name_key(dba, merge) for site, dba in places.items()}
    sizes = Counter(names.values())
    result = []
    for v in visits:
        name = names[v["site"]]
        size = sizes[name]
        assert name
        if size == 1 or size >= cutoff:
            result.append(dict(v, name=name, size=size, group=int(size == 1)))
    return result


def summary(group):
    scores = Counter(v["score"] for v in group)
    n = len(group)
    a = sum(v["score"] <= 13 for v in group)
    return dict(visits=n, sites=len({v["site"] for v in group}), passed=a, pct=100*a/n,
                cdf=[100*sum(count for score, count in scores.items() if score <= k)/n
                     for k in range(max(scores)+1)])


def compare(visits, keys, minimum=1, save=False):
    cells = defaultdict(lambda: [[], []])
    for v in visits:
        key = tuple(v[k] for k in keys)
        if all(key):
            cells[key][v["group"]].append(v)
    # Give both groups the same mix. The smaller count limits each cell's influence.
    counts = [0, 0]
    weighted = [Counter(), Counter()]
    in_range = [0, 0]
    total_weight = 0
    rows = []
    for key, groups in sorted(cells.items()):
        weight = min(map(len, groups))
        if weight < minimum:
            continue
        total_weight += weight
        row = [*key, weight]
        for j, group in enumerate(groups):
            counts[j] += len(group)
            hits = Counter(flag for v in group for flag in v["flags"])
            in_range[j] += hits["A"]
            row.extend([len(group), *[hits[m] for m in metrics]])
            for m in metrics:
                weighted[j][m] += weight * hits[m] / len(group)
        rows.append(row)
    if save:
        header = [*keys, "weight"]
        for g in ("chain", "independent"):
            header += [g+"_"+m for m in ["visits", *metrics]]
        with open(here/"matched_counts.csv", "w", newline="", encoding="utf-8") as f:
            csv.writer(f, lineterminator="\n").writerows([header, *rows])
    rates = {m: [100*group[m]/total_weight for group in weighted] for m in metrics}
    return dict(cells=len(rows), counts=counts, weight=total_weight, rates=rates,
                passed=in_range, unweighted=[100*a/n for a, n in zip(in_range, counts)])


def analyze():
    places, visits, info = read_visits()
    data = classify(places, visits)
    chains = [v for v in data if v["group"] == 0]
    singles = [v for v in data if v["group"] == 1]
    info.update(start=min(v["date"] for v in data), end=max(v["date"] for v in data),
                missing=sum(not v["nta"] or not v["cuisine"] for v in data),
                excluded_size=len(visits)-len(data))
    keys = ["nta", "cuisine"]
    match = compare(data, keys, save=True)
    # These are unweighted counts. Keep brand names only for matched chain visits.
    shared = {(v["nta"], v["cuisine"]) for v in singles if v["nta"] and v["cuisine"]}
    counts = Counter((v["cuisine"], v["name"]) for v in chains
                     if (v["nta"], v["cuisine"]) in shared)
    with open(here/"brands_by_cuisine.csv", "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["cuisine", "brand", "visits"])
        writer.writerows((key[0], key[1], n) for key, n in sorted(counts.items()))
    assert sum(counts.values()) == match["counts"][0]
    latest = {v["site"]: v for v in sorted(data, key=lambda v: v["date"])}
    checks = {
        "same_year": compare(data, keys+["year"]),
        "five_each": compare(data, keys, 5),
        "latest": compare(latest.values(), keys),
        "no_coffee_giants": compare([v for v in data if v["name"] not in ("STARBUCKS", "DUNKIN")], keys),
        "no_aliases": compare(classify(places, visits, merge=False), keys),
        "five_locations": compare(classify(places, visits, cutoff=5), keys)
    }
    # Retain integer scores, including the upper tail, for both distribution plots.
    frequencies = Counter((v["name"] if not v["group"] else "Independent", v["score"])
                          for v in data)
    with open(here/"scores.csv", "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["name", "score", "visits"])
        writer.writerows((name, score, n) for (name, score), n in sorted(frequencies.items()))

    brands = defaultdict(list)
    for v in chains:
        brands[v["name"]].append(v)
    brand_rows = []
    for name, group in sorted(brands.items()):
        s = summary(group)
        del s["cdf"]
        brand_rows.append(dict(name=name, size=group[0]["size"], **s))
    with open(here/"chains.csv", "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(brand_rows[0]))
        writer.writeheader()
        writer.writerows(brand_rows)
    return dict(info=info, city=[summary(chains), summary(singles)], matched=match,
                checks=checks, brands=brand_rows)


if __name__ == "__main__":
    if len(sys.argv) == 2:
        project_file(sys.argv[1])
    results = analyze()
    payload = json.dumps(results, indent=2, ensure_ascii=False)
    (here/"results.json").write_text(payload, encoding="utf-8")
    print(results["info"])
    print("Citywide", [r["pct"] for r in results["city"]])
    print("Matched", results["matched"])

