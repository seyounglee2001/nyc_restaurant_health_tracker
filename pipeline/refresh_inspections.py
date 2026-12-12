"""Refresh data/inspections.csv from NYC Open Data (DOHMH Restaurant Inspection Results, dataset 43nn-pn8j).

The raw dataset has one row per *violation*. The dashboard wants one row per *inspection*, so this script
keeps the first row for each (CAMIS, inspection date, inspection type) and only the 13 columns the site uses.

Usage (Python 3.8+, no extra packages):
    python pipeline/refresh_inspections.py                 # download from the Open Data API
    python pipeline/refresh_inspections.py --from-file X   # or slim a CSV you exported from the Open Data website
Then commit the new data/inspections.csv and push.
"""
import argparse, csv, io, os, sys, urllib.parse, urllib.request
from datetime import datetime

API = "https://data.cityofnewyork.us/resource/43nn-pn8j.csv"
PAGE = 50000
OUT_COLS = ["CAMIS", "DBA", "BUILDING", "STREET", "ZIPCODE", "CUISINE DESCRIPTION", "INSPECTION DATE",
            "INSPECTION TYPE", "SCORE", "GRADE", "GRADE DATE", "Latitude", "Longitude"]
API_COLS = ["camis", "dba", "building", "street", "zipcode", "cuisine_description", "inspection_date",
            "inspection_type", "score", "grade", "grade_date", "latitude", "longitude"]
OUT_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "inspections.csv")


def norm_key(k):
    return k.strip().lower().replace(" ", "_")


def fmt_date(v):
    """API dates look like 2024-03-07T00:00:00.000; website exports look like 03/07/2024. Output MM/DD/YYYY."""
    v = (v or "").strip()
    if not v:
        return ""
    for f in ("%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d", "%m/%d/%Y", "%m/%d/%Y %I:%M:%S %p"):
        try:
            return datetime.strptime(v, f).strftime("%m/%d/%Y")
        except ValueError:
            pass
    return v


def fmt_num(v, zero_blank=False):
    """Tidy numbers: 10036.0 -> 10036. With zero_blank, 0 becomes empty (0,0 coordinates mean "no location")."""
    v = (v or "").strip()
    try:
        f = float(v)
    except ValueError:
        return v
    if zero_blank and f == 0:
        return ""
    return str(int(f)) if f.is_integer() else v


def slim(rows):
    """rows: iterable of dicts with either API or website column names -> list of output rows, one per inspection."""
    seen, out = set(), []
    for r in rows:
        r = {norm_key(k): v for k, v in r.items()}
        key = (r.get("camis"), r.get("inspection_date"), r.get("inspection_type"))
        if key in seen:
            continue
        seen.add(key)
        out.append({
            "CAMIS": r.get("camis", ""), "DBA": r.get("dba", ""), "BUILDING": r.get("building", ""),
            "STREET": r.get("street", ""), "ZIPCODE": fmt_num(r.get("zipcode")),
            "CUISINE DESCRIPTION": r.get("cuisine_description", ""),
            "INSPECTION DATE": fmt_date(r.get("inspection_date")), "INSPECTION TYPE": r.get("inspection_type", ""),
            "SCORE": fmt_num(r.get("score")), "GRADE": r.get("grade", ""), "GRADE DATE": fmt_date(r.get("grade_date")),
            "Latitude": fmt_num(r.get("latitude"), True), "Longitude": fmt_num(r.get("longitude"), True),
        })
    return out


def download():
    rows, offset = [], 0
    while True:
        params = {"$select": ",".join(API_COLS), "$order": ":id", "$limit": PAGE, "$offset": offset}
        url = API + "?" + urllib.parse.urlencode(params)
        print(f"  fetching rows {offset:,}–{offset + PAGE:,} …", file=sys.stderr)
        with urllib.request.urlopen(url, timeout=120) as res:
            page = list(csv.DictReader(io.TextIOWrapper(res, encoding="utf-8")))
        rows.extend(page)
        if len(page) < PAGE:
            return rows
        offset += PAGE


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from-file", help="a CSV exported from the NYC Open Data website instead of the API")
    ap.add_argument("--out", default=OUT_PATH)
    a = ap.parse_args()
    if a.from_file:
        with open(a.from_file, newline="", encoding="utf-8-sig") as f:
            raw = list(csv.DictReader(f))
    else:
        raw = download()
    out = slim(raw)
    with open(a.out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=OUT_COLS)
        w.writeheader()
        w.writerows(out)
    print(f"{len(raw):,} violation rows -> {len(out):,} inspections written to {os.path.normpath(a.out)}", file=sys.stderr)


if __name__ == "__main__":
    main()
