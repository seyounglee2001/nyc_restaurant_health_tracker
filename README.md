# NYC Restaurant Health Tracker

An interactive D3.js dashboard of NYC restaurant health inspections, 2022 onward.

**[View the live dashboard](https://seyounglee2001.github.io/nyc_restaurant_health_tracker/)**

## Group 5 presentation

[PowerPoint with speaker notes](presentation/NYC_inspections.pptx) · [PDF slides](presentation/NYC_inspections.pdf) · [Offline HTML](presentation/NYC_inspections.html) · [Rehearsal and Q&A](presentation/rehearsal.pdf) · [Proposal](project_proposal.pdf)

The slides compare restaurant names at 20 or more NYC locations with names at just one. The dashboard below uses five locations and a separate export. The presentation uses the November 20, 2026 inspection snapshot and 2010 neighborhood codes.

| Slide | R code | Graph |
| --- | --- | --- |
| 2 | [Cumulative scores](presentation/supporting_work/graphs/02_scores.R) | [First-visit scores and the A cutoff](presentation/supporting_work/figures/02_scores.png) |
| 3 | [Neighborhood map and gap calculation](presentation/supporting_work/graphs/03_neighborhoods.R) | [Coverage and matching](presentation/supporting_work/figures/03_neighborhoods.png) |
| 4 | [Cuisine bars and citation heatmap](presentation/supporting_work/graphs/04_cuisines.R) | [Differences by cuisine and violation](presentation/supporting_work/figures/04_cuisines.png) |
| 5 | [Temperature mosaic](presentation/supporting_work/graphs/05_temperature.R) | [Citations and A-range scores](presentation/supporting_work/figures/05_temperature.png) |

[Reproduction instructions and cleaning notes](presentation/supporting_work/README.md) · [Python analysis](presentation/supporting_work/analysis.py) · [Download all supporting work](presentation/supporting_work.zip)

After installing the [R packages](presentation/supporting_work/README.md#reproduce-the-graphs), run `python3 presentation/supporting_work/build.py`. The downloaded HTML works offline. Use the arrow keys to navigate, **C** for the current graph’s R code and **N** for speaker notes.

## Dashboard

**Tab 1 · Neighborhood map**
- **Filters:** play through time quarter by quarter, choose a quarter on the slider, a borough (the map zooms to it), all / independent / chain restaurants, a cuisine, and the period: one quarter, 12 months or all years. Turn the restaurant dots and the neighborhood circles on or off, or clear all filters.
- **Headline numbers:** inspections, average first-visit score, and the best and worst neighborhoods for the current filters and period.
- **Map:** neighborhoods are drawn in light gray with thin black borders. One circle per neighborhood is sized by restaurants inspected and colored blue to red by average first-visit score. The scale is diverging and centered on the period's average (blue = cleaner than average, red = more violations), and was chosen to be readable with color blindness. Double rings mark the top 20% for share of A grades, and hatching marks closure rates 1.5× the city's or higher. Dots show each restaurant's grade at the end of the period. The circles and dots can each be turned off.
- **Trend:** average first-visit score by quarter for the city (or borough), plus the selected neighborhood. Click a quarter to show it on the map.
- **Inspections:** click a neighborhood to list every first-visit inspection, worst or best first. Click a row to mark that restaurant on the map.

**Tab 2 · Nearest restaurant (BFS)**
- Pick a starting point and the dashboard downloads the street network around it from OpenStreetMap. It then animates **breadth-first search** outward one block at a time until it reaches a restaurant matching your cuisine, grade and chain filters. Optionally compare BFS with the shortest walk (Dijkstra).

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout and tabs |
| `css/style.css` | Colors, fonts and shared styles (edit the variables at the top to restyle everything) |
| `js/data.js` | Loads the data once; builds each restaurant's inspection and grade history |
| `js/dashboard.js` | Tab 1: filters, headline numbers, map, legend, trend chart, inspection list |
| `js/route.js` | Tab 2: street download, graph building, BFS, Dijkstra, animation |
| `js/main.js` | Starts everything and switches tabs |
| `data/inspections.csv` | Inspection data, one row per inspection |
| `data/neighborhoods.geojson` | NYC 2020 Neighborhood Tabulation Areas |
| `data/boroughs.geojson` | Borough outlines (the neighborhoods merged by borough) |
| `pipeline/refresh_inspections.py` | Rebuilds `data/inspections.csv` from NYC Open Data |

## Definitions

- **Score**: DOHMH inspection points; lower is better (0–13 = A, 14–27 = B, 28+ = C). Averages use initial cycle inspections only, because re-inspections are announced and score lower.
- **Best / worst neighborhood**: lowest / highest average initial score among residential neighborhoods with enough initial inspections in the period (30 for all years, 20 for 12 months, 10 for a quarter).
- **Chain**: a restaurant name (after removing punctuation) that appears at 5 or more NYC locations.
- **Closure**: a restaurant that needed a DOHMH reopening inspection, meaning the Health Department closed it.
- **BFS distance**: number of intersections crossed ("blocks"), not metres.

## Updating the data

```
python pipeline/refresh_inspections.py
```

The script downloads the latest data from NYC Open Data and rewrites `data/inspections.csv`. You can also export the dataset as CSV from the Open Data website and run `python pipeline/refresh_inspections.py --from-file path/to/export.csv`. Commit the new file and push. Everything on the page is calculated from it in the browser.

## Running locally

Browsers block data loading from `file://` pages, so serve the folder:

```
python -m http.server 8000
```

Then open http://localhost:8000.

## Data sources

- NYC DOHMH Restaurant Inspection Results (NYC Open Data, dataset 43nn-pn8j)
- NYC DCP 2020 Neighborhood Tabulation Areas (NYC Open Data, dataset 9nt8-h7nd)
- Streets © OpenStreetMap contributors, loaded live from the Overpass API
