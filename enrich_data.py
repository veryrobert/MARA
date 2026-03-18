#!/usr/bin/env python3
"""
Enriches mara_applications.csv with per-application detail scraped from each
application page:
  - rfi_count  : number of RFI/further-information requests issued
  - rfi_issued : True/False
  - doc_sections: list of section names (for inspection)

Outputs mara_applications_enriched.csv
"""

import csv
import json
import time
import re
from concurrent.futures import ThreadPoolExecutor, as_completed

import requests
from bs4 import BeautifulSoup

INPUT  = "mara_applications.csv"
OUTPUT = "mara_applications_enriched.csv"
JSON_OUT = "dashboard/src/data.json"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    )
}

# Patterns that indicate an RFI was sent TO the applicant
RFI_PATTERNS = re.compile(
    r'request\s+for\s+(further|additional)\s+information'
    r'|s\.?\s*117\s*\(\s*3\s*\)\s+request'
    r'|rfi\b',
    re.IGNORECASE,
)


PUB_CONSULT_PATTERNS = re.compile(
    r's\.?\s*117\s*\(\s*6\s*\)\s*\(b\)'
    r'|public\s+consultation'
    r'|mara\s+public\s+notice',
    re.IGNORECASE,
)


def scrape_application(row):
    url = row.get("URL", "").strip()
    ref = row.get("Reference No.", "")
    if not url:
        return ref, {"rfi_count": 0, "rfi_issued": False, "had_public_consultation": False}

    try:
        resp = requests.get(url, headers=HEADERS, timeout=20)
        resp.raise_for_status()
    except Exception as e:
        print(f"  WARN {ref}: {e}")
        return ref, {"rfi_count": 0, "rfi_issued": False, "had_public_consultation": False, "error": str(e)}

    soup = BeautifulSoup(resp.text, "lxml")

    # Count RFI document rows
    rfi_doc_rows = 0
    had_public_consultation = False
    for tr in soup.select("table.documents-table tr"):
        td = tr.find("td")
        if not td:
            continue
        doc_text = td.get_text(strip=True)
        if RFI_PATTERNS.search(doc_text):
            rfi_doc_rows += 1
        if PUB_CONSULT_PATTERNS.search(doc_text):
            had_public_consultation = True

    return ref, {
        "rfi_count":              rfi_doc_rows,
        "rfi_issued":             rfi_doc_rows > 0,
        "had_public_consultation": had_public_consultation,
    }


def main():
    with open(INPUT, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    print(f"Scraping {len(rows)} application pages (parallel)…")

    results = {}
    with ThreadPoolExecutor(max_workers=10) as pool:
        futures = {pool.submit(scrape_application, row): row for row in rows}
        done = 0
        for future in as_completed(futures):
            ref, detail = future.result()
            results[ref] = detail
            done += 1
            if done % 20 == 0:
                print(f"  {done}/{len(rows)} done")

    print(f"Done scraping. Writing enriched CSV…")

    fieldnames = list(rows[0].keys()) + ["rfi_issued", "rfi_count", "had_public_consultation"]

    enriched_rows = []
    for row in rows:
        ref = row["Reference No."]
        detail = results.get(ref, {})
        row["rfi_issued"]              = detail.get("rfi_issued", False)
        row["rfi_count"]               = detail.get("rfi_count", 0)
        row["had_public_consultation"] = detail.get("had_public_consultation", False)
        enriched_rows.append(row)

    with open(OUTPUT, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(enriched_rows)

    # Also write JSON for the dashboard
    with open(JSON_OUT, "w", encoding="utf-8") as f:
        json.dump(enriched_rows, f, indent=2)

    # Summary
    total       = len(enriched_rows)
    with_rfi    = sum(1 for r in enriched_rows if r["rfi_issued"])
    with_consult= sum(1 for r in enriched_rows if r["had_public_consultation"])
    print(f"\nSummary:")
    print(f"  Total applications       : {total}")
    print(f"  With RFI                 : {with_rfi} ({100*with_rfi/total:.1f}%)")
    print(f"  Had public consultation  : {with_consult} ({100*with_consult/total:.1f}%)")

    # Processing times
    from datetime import datetime
    times = []
    for r in enriched_rows:
        if r["Status"] == "Determined" and r["Received"] not in ("-", "") and r["Determined Date"] not in ("-", ""):
            try:
                d1 = datetime.strptime(r["Received"],        "%d/%m/%Y")
                d2 = datetime.strptime(r["Determined Date"], "%d/%m/%Y")
                times.append((d2 - d1).days)
            except Exception:
                pass
    if times:
        print(f"  Determined apps    : {len(times)}")
        print(f"  Avg processing time: {sum(times)/len(times):.0f} days ({sum(times)/len(times)/30.4:.1f} months)")
        print(f"  Min / Max          : {min(times)} / {max(times)} days")


if __name__ == "__main__":
    main()
