# Who earns an A on the first visit?

Group 5, STAT GR5702. Chengshun Tan, Mingshen Liu and Seyoung Lee.

Do large chains still reach the A range more often than single-location restaurants when they serve the same cuisine in the same neighborhood? Which violations differ most? The chain lead falls from 22.0 to 15.8 percentage points after matching. Temperature citations show the largest difference among the five categories. This is a comparison of visits. Ownership, staffing and kitchen practices may all differ within a matched group.

## Graphs and code

| Slide and graph | Run from this folder | Values used |
| --- | --- | --- |
| 2 · [Cumulative score curves](figures/02_scores.png) | [`Rscript graphs/02_scores.R`](graphs/02_scores.R) | [Score counts](scores.csv) |
| 3 · [NYC choropleth and gap bars](figures/03_neighborhoods.png) | [`Rscript graphs/03_neighborhoods.R`](graphs/03_neighborhoods.R) | [Map counts](map_counts.csv), [three comparisons](comparison.csv), [resampling](sensitivity.json) |
| 4 · [Cuisine gaps and heatmap](figures/04_cuisines.png) | [`Rscript graphs/04_cuisines.R`](graphs/04_cuisines.R) | [Every cell](cuisine_rates.csv), [brand counts](brands_by_cuisine.csv) |
| 5 · [Temperature mosaic](figures/05_temperature.png) | [`Rscript graphs/05_temperature.R`](graphs/05_temperature.R) | [Widths, heights and areas](temperature_mosaic.csv) |

[analysis.py](analysis.py) cleans the inspection records and calculates the counts. [matched.R](graphs/matched.R) calculates the weighted rates from [matched_counts.csv](matched_counts.csv). [style.R](graphs/style.R) sets the palette, type and export size. The R scripts draw the graphs in the PowerPoint, PDF and HTML. Clicking a graph opens its script on GitHub. The downloaded HTML includes a copy of each script and its helpers for offline reading.

## Reproduce the graphs

Extract the ZIP and open a terminal in `supporting_work`. Use Python 3.9 or later and R. Install the R packages once if needed.

```sh
Rscript -e 'install.packages(c("ggplot2", "sf", "patchwork", "ragg", "jsonlite"), repos="https://cloud.r-project.org")'
python3 -B build.py
```

The build runs the Python analysis, the resampling check and all four R scripts. It then embeds the plots and scripts in `../NYC_inspections.html` and writes `../rehearsal.html`. No data downloads are needed. Each R command in the table also works on its own with the included counts. We tested with Python 3.13, R 4.6, ggplot2 4.0.3, sf 1.1.4, patchwork 1.3.2 and ragg 1.5.2. Type can vary if Arial is unavailable.

Use arrow keys in the downloaded HTML. Press **C** for code, **N** for notes, **F** for full screen, **?** for help and **Esc** to close a panel. To update only the HTML from the saved images and [slide text and notes](slides.json), run `python3 build.py --html-only`. Print in Chrome with backgrounds enabled, no margins and no browser headers or footers for a PDF copy.

The released PPTX contains editable text, native speaker notes and high-resolution R figures. The released PDF is its export. The build regenerates the analysis, figures and HTML only. To update a plot in PowerPoint, replace the corresponding picture from `figures/`. If the input data change, also review the written findings and notes in `slides.json` and the PowerPoint.

## Data and cleaning

- [NYC Health inspection results](https://data.cityofnewyork.us/Health/DOHMH-New-York-City-Restaurant-Inspection-Results/43nn-pn8j) supply all 295,671 rows in the proposal’s November 20, 2026 snapshot. `inspections_2026-11-20.csv.gz` keeps nine fields in source order. To recreate it from that exact export, run `python3 analysis.py /path/to/original.csv`. Original CSV SHA-256 is `e9e5de2e0a9086a9001c208b8f5bf2151f7adbc4ed72de5cf572cbef5026fba2`. A fresh download can differ.
- [NYC Health grading rules](https://www.nyc.gov/site/doh/business/food-operators/letter-grading-for-restaurants.page) set the A range at 0–13 points. We use each routine cycle’s initial score because the posted grade can reflect a later visit. In `read_visits`, one CAMIS and date count once after checking that score, neighborhood and cuisine agree across rows. A site can appear in multiple cycles.
- `name_key` counts distinct CAMIS identifiers across all 31,582 sites after removing spaces, punctuation and case differences and merging common variants. Co-branded names use the first matching prefix. Name alone cannot confirm ownership. Single-location names form one group and names with at least 20 NYC locations form the other.
- Of 46,947 initial visits, 45,561 occurred from January 2023 onward. Excluding 9,054 visits to names with 2–19 sites leaves 36,507 visits through November 18, 2026. Another 758 lack neighborhood information and 21,224 have no matching group. Both remain in the citywide comparison. The [public dashboard](https://seyounglee2001.github.io/nyc_restaurant_health_tracker/) uses a separate extract, 2020 areas and a five-site cutoff.
- [NYC Planning’s 2010 Neighborhood Tabulation Areas](https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/NYC_Neighborhood_Tabulation_Areas_2010/FeatureServer/0) match the four-character inspection codes. [The original GeoJSON query](https://services5.arcgis.com/GfwWNkhOj9bNBqoJ/arcgis/rest/services/NYC_Neighborhood_Tabulation_Areas_2010/FeatureServer/0/query?where=1%3D1&outFields=*&geometryPrecision=5&outSR=4326&f=geojson) is saved as `nta2010.geojson`. The script checks the join and uses State Plane Long Island (EPSG 2263) for display. The map covers all 195 areas, with at least one shared cuisine in 164 of them.

## Reading the graphs

**2 · Cumulative shares.** Following EDAV 04, p. 20 and 16, pp. 29–34, the steps accumulate the share of visits at or below each integer score. The plotted range stops at 50. The denominator includes larger scores. At 13 the shares are 5,441 / 6,948 and 16,656 / 29,559.

**3 · Geographic coverage and matching.** EDAV 19 Spatial Data, pp. 11–17 and 23, and 20, pp. 16–27 motivate the boundary check, sequential colors and paired display. Each area’s color encodes how many cuisines have both groups. Gray means none. Quartiles of the positive counts are 2, 3 and 5. Sparse local A rates would be unstable, so the bars summarize NYC.

There are 678 shared cuisine and area combinations covering 14,525 visits. Pooling them gives 3,110 / 4,004 and 6,260 / 10,521, a gap of 18.2 points. Within each combination, compute each rate using every visit. Weight both rates by the smaller visit count so a sparse side limits that combination’s influence. Coffee and tea in MN17 contributes 110 / 124 and 76 / 96, each weighted by 96 / 2,729. Across combinations the rates are 77.258% and 61.447%. Subtract before rounding to get 15.8 percentage points.

**4 · Cuisines and violations.** EDAV 07, pp. 33–39, 10a, pp. 21–29, 16, pp. 4–6 and 28, pp. 17–22 inform the ordered comparisons, common zero and selective labels. The top row includes all 29 cuisines. The next 12 have the greatest total matching weight, 2,513 / 2,729. Within a cuisine the weights sum over its neighborhoods only. The bakery row includes 64 Paris Baguette visits out of 84 chain visits before weighting. The 44 citywide chain names are in [chains.csv](chains.csv).

Both displays subtract the independent share from the chain share. The bars show the A-range difference. Tiles compare visits **without** each type of citation, so blue consistently favors chains. For temperature, (100 − 24.852) − (100 − 39.061) gives +14.2 points. For facilities it gives −9.5 points. In `cuisine_rates.csv`, `chain` and `independent` store the original rates, `gap` their difference and `display_gap` the plotted value. All tiles share a scale from −36 to +36 points. Only the overall row and temperature column have numeric labels.

**5 · Mosaic.** EDAV 12, pp. 29–35 and 13, pp. 7–11 split the outcome last and anchor it at the bottom. Both panels have weight 2,729. Column width gives the share with or without a temperature citation. The dark height is the A-range share within the column. Dark area gives the joint share. For chains, 12.261% of visits had both a citation and an A-range score. Dividing by the 24.852% cited gives 49.3%. Adding the two dark areas recovers each group’s slide 3 rate.

The `codes` dictionary in [analysis.py](analysis.py) assigns violations to project categories. Temperature includes cooking, holding, cooling and thawing. A visit can have several categories, each counted at most once. Code 07A remains in denominators under Other. A visit has one total score, so these comparisons cannot attribute points to a particular code or establish causality.

## Sensitivity and AI use

[sensitivity.py](sensitivity.py) draws 44 chain names and 15,103 independent sites with replacement, keeping each unit’s visits together. It recomputes eligible combinations and weights in 2,000 draws with seed 5702. The middle 95% of gaps ran from 9.6 to 20.3 points. This describes sensitivity to the observed businesses. It cannot correct name errors or unobserved differences.

Weighting by chain or independent visit counts gives 16.2 or 17.8 points. [results.json](results.json) also records sensitivity to matching year, requiring five visits per group, dropping the two largest coffee brands, using one visit per site and changing the naming or size rules.

OpenAI Codex assisted with analysis, code, graphics, interpretation, slides and speaker notes. Claude advised on chart design and reviewed the analysis and presentation. OpenAI ImageGen created the fictional storefronts on the cover.
