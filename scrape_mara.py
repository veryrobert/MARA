#!/usr/bin/env python3
"""
Scraper for MARA (Maritime Area Regulatory Authority) applications page.
Outputs a CSV with all application data.
"""

import csv
import sys
import requests
from bs4 import BeautifulSoup

URL = "https://www.maritimeregulator.ie/our-work/maritime-usage-licences/applications-determinations/"
OUTPUT = "mara_applications.csv"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    )
}


def scrape():
    print(f"Fetching {URL} ...")
    resp = requests.get(URL, headers=HEADERS, timeout=30)
    resp.raise_for_status()

    soup = BeautifulSoup(resp.text, "lxml")

    # Find all application tables (there may be more than one shortcode table)
    tables = soup.select("table.mara-applications-table")
    if not tables:
        print("ERROR: No application table found on page.", file=sys.stderr)
        sys.exit(1)

    # Use the table in the scroll-body (the one with actual data rows)
    # The page renders duplicate thead for sticky headers — pick the table with tbody
    table = None
    for t in tables:
        if t.find("tbody"):
            table = t
            break

    if not table:
        print("ERROR: Could not find table with data rows.", file=sys.stderr)
        sys.exit(1)

    rows = table.select("tbody tr")
    print(f"Found {len(rows)} rows.")

    records = []
    for row in rows:
        cells = row.find_all("td")
        if not cells:
            continue

        # Reference No. + URL
        ref_cell = cells[0]
        link = ref_cell.find("a")
        ref_no = link.get_text(strip=True) if link else ref_cell.get_text(strip=True)
        ref_url = link["href"] if link else ""

        # Applicant
        applicant = cells[1].get_text(strip=True)

        # County
        county = cells[2].get_text(strip=True)

        # Activity — full text is in the title attribute of the inner span
        activity_cell = cells[3]
        activity_span = activity_cell.find("span", class_="mara-activity-cell")
        if activity_span:
            activity = activity_span.get("title", "").strip()
            if not activity:
                activity = activity_span.get_text(strip=True)
        else:
            activity = activity_cell.get_text(strip=True)

        # Received date
        received = cells[4].get_text(strip=True)

        # Status — text inside the badge span
        status_cell = cells[5]
        status_badge = status_cell.find("span", class_="badge")
        status = status_badge.get_text(strip=True) if status_badge else status_cell.get_text(strip=True)

        # Determined Date
        determined = cells[6].get_text(strip=True)

        # Schedule 7 entries — collect all badge numbers
        sched_cell = cells[7]
        sched_badges = sched_cell.find_all("span", class_="schedule-7-badge")
        schedule_7 = ", ".join(b.get_text(strip=True) for b in sched_badges)

        # Categories from data attribute on the row
        categories = row.get("data-categories", "")

        records.append({
            "Reference No.": ref_no,
            "URL": ref_url,
            "Applicant": applicant,
            "County": county,
            "Activity": activity,
            "Received": received,
            "Status": status,
            "Determined Date": determined,
            "Schedule 7": schedule_7,
            "Categories": categories,
        })

    fieldnames = [
        "Reference No.", "URL", "Applicant", "County", "Activity",
        "Received", "Status", "Determined Date", "Schedule 7", "Categories",
    ]

    with open(OUTPUT, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(records)

    print(f"Saved {len(records)} records to {OUTPUT}")


if __name__ == "__main__":
    scrape()
