# NYC Restaurant Health Tracker

An interactive D3.js dashboard of NYC restaurant health inspections, 2022 onward.

**[View the live dashboard](https://seyounglee2001.github.io/nyc_restaurant_health_tracker/)**

1. **Headline numbers**: total inspections, average first-visit score, and the best and worst neighborhoods.
2. **Neighborhood cartogram**: one circle per neighborhood. Size = number of restaurants, color = average first-visit inspection score (teal = cleaner, red = more violations). Double rings mark the top 20% for share of A grades, hatching marks closure rates well above the city's, and clicking a circle selects it. Filter by borough, chain vs. independent, and cuisine.
3. **Route finder**: pick a starting point and the dashboard downloads the street network around it from OpenStreetMap, then animates **breadth-first search** outward one block at a time until it reaches a restaurant that matches your cuisine, grade and chain filters. Optionally compare BFS with the shortest walk (Dijkstra).
4. **Over time**: neighborhoods colored by average score, quarter by quarter, with a play button.

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout |
| `css/style.css` | Colors, fonts and shared styles (edit the variables at the top to restyle everything) |
| `js/data.js` | Loads the data once; builds one record per restaurant and per neighborhood |
| `js/summary.js` | Headline numbers and the one-sentence summary |
| `js/cartogram.js` | The neighborhood cartogram, legend and filters |
| `js/route.js` | The BFS route finder (street download, graph building, BFS, Dijkstra, animation) |
| `js/main.js` | Starts everything once the data is loaded |
| `app.js` | The "over time" timeline |
| `data/inspections.csv` | Inspection data, one row per inspection |
| `data/neighborhoods.geojson` | NYC 2020 Neighborhood Tabulation Areas |
| `pipeline/refresh_inspections.py` | Rebuilds `data/inspections.csv` from NYC Open Data |

## Definitions

- **Score**: DOHMH inspection points; lower is better (0–13 = A, 14–27 = B, 28+ = C). Averages use initial cycle inspections only, because re-inspections are announced and score lower.
- **Best / worst neighborhood**: lowest / highest average initial score among residential neighborhoods with at least 30 initial inspections.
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
