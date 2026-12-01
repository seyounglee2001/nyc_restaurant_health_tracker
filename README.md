# NYC Restaurant Inspections Over Time

An interactive D3.js dashboard of NYC restaurant inspection scores and letter grades by neighborhood, 2022 onward.

**[View the live dashboard](https://seyounglee2001.github.io/nyc_restaurant_health_tracker/)**

- Neighborhoods are colored by average initial inspection score (lower is better).
- Each dot is a restaurant, colored by its letter grade at that point in time.
- Filter by borough, cuisine, and independent vs. chain restaurants; press Play to animate quarter by quarter.

## Files

- `index.html` - the page
- `app.js` - the dashboard code
- `data/inspections.csv` - slimmed-down inspection data (one row per inspection)
- `data/neighborhoods.geojson` - NYC 2020 Neighborhood Tabulation Areas

## Data sources

- NYC DOHMH Restaurant Inspection Results (NYC Open Data, dataset 43nn-pn8j)
- NYC DCP 2020 Neighborhood Tabulation Areas (NYC Open Data, dataset 9nt8-h7nd)
