# Who earns an A on the first visit?

Group 5, STAT GR5702. Chengshun Tan, Mingshen Liu and Seyoung Lee.

[NYC Open Data, DOHMH New York City Restaurant Inspection Results](https://data.cityofnewyork.us/Health/DOHMH-New-York-City-Restaurant-Inspection-Results/43nn-pn8j) provides the violation records. We used the November 20, 2026 snapshot from our proposal. [NYC Health](https://www.nyc.gov/site/doh/business/food-operators/letter-grading-for-restaurants.page) defines the A range as 0 to 13 points. A restaurant can earn an A at reinspection, so we measure the score at the start of each routine cycle.

In brief, we combined repeated violation rows into one record per routine initial visit. We compared restaurants whose names appeared at just one NYC location with those whose names appeared at 20 or more. We then repeated the comparison within each cuisine and neighborhood. Run `analysis.py` to calculate the numbers and build all four graphs from `slides.template.html`.

## Reproduce the slides

Unzip this folder, open a terminal in it, and run `python3 analysis.py` with Python 3.9 or newer. No downloads or extra packages are necessary. The script writes the offline presentation `NYC_inspections.html` one level above this folder. Use the arrow keys to navigate, F for full screen and Home to return to the cover. For the PDF, print the HTML from Chrome with background graphics on, margins set to none and browser headers and footers off.

The included compressed CSV keeps all 295,671 rows and the nine source columns used here. To recreate that extract from the original November 20 export, use `python3 analysis.py /path/to/original.csv`. The city updates the live data, so a current download will differ. The SHA-256 of the original export is `e9e5de2e0a9086a9001c208b8f5bf2151f7adbc4ed72de5cf572cbef5026fba2`.

## How the graphs work

- **Slide 2.** `read_visits` keeps Cycle Inspection / Initial Inspection and combines violations for the same CAMIS and date. The score repeats across those rows. We checked that each visit had a consistent score, cuisine and neighborhood. Of 46,947 initial visits, 45,561 occurred from January 2023 through November 2026. The two groups cover 36,507 visits from January 3, 2023 through November 18, 2026. `summary` calculates the share at or below each score using all visits, even those above the graph’s limit of 50.
- **Slide 3.** `compare` keeps the 678 combinations of cuisine and Neighborhood Tabulation Area (NTA) where both groups appear. It calculates each group's A-range share within each combination, then weights both shares by the smaller of the two visit counts. For example, coffee and tea in MN17 had 110 of 124 chain visits and 76 of 96 independent visits in range. Both rates get weight 96 out of 2,729. We use every visit within these combinations. For a separate sensitivity check we also require the same year. That leaves 3,264 chain and 8,422 independent visits in 1,561 combinations.
- **Slide 4.** `codes` in the script gives the complete project grouping. Cooking, holding, cooling and thawing go under temperature. We count each category at most once per visit and apply the slide 3 weights without year. Five categories appear on the slide. The remaining code, 07A (obstructing an inspector), stays in the denominators. Categories can overlap at a visit. The data give a total score, so these rates cannot assign points or explain a causal share of the grade gap.
- **Slide 5.** Each dot represents one name with 20 or more NYC locations and at least 50 initial visits in the period. This display includes 32 of 44 large names, covering 6,613 of 6,948 chain visits. Horizontal position gives the raw A-range share. Vertical spacing separates dots and labels. The line uses the same independent rate as slide 2. These rates do not adjust for cuisine or neighborhood. The 50-visit threshold limits small samples, but the dots still vary in precision.

`analysis.py` writes the chart values in `results.json` (chains first, independents second), counts by matched combination in `matched_counts.csv`, and all large names in `chains.csv`. In the latter file, `size` counts locations in the snapshot, `sites` counts locations with eligible visits, and `passed` counts visits in the A range. The JavaScript in `slides.template.html` draws the graphs from the results. The slides subtract the full rates before rounding. A positive gap means the chain rate was higher.

## Definitions and limits

We count distinct CAMIS identifiers for each name across all 31,582 establishments. `name_key` removes punctuation, spaces and case distinctions. Its prefix list combines common variants and assigns a co-branded location to the first listed name when recognized. Names are a proxy for ownership. A large chain has at least 20 NYC locations, an independent has one, and we leave out 9,054 visits to names with 2 to 19 locations. The final period removes sparse older records included in the preliminary proposal.

The matched analysis includes 4,004 chain and 10,521 independent visits. Of the citywide sample, 758 lack neighborhood information and 21,224 have no counterpart within the same cuisine and neighborhood. These visits stay in the citywide results. Among the 14,525 visits with a comparison group (39.8% of the citywide sample), the gap before weighting is 18.2 percentage points. Divide the column totals in `matched_counts.csv` to get 3,110 / 4,004 for chains and 6,260 / 10,521 for independents. With common weights, the gap is 15.8 percentage points. Matching changes the sample and the weights. It cannot isolate an effect of ownership. The additional checks in `results.json` vary the naming rule, size threshold, timing and minimum visits, retain only the latest visit at each site, or omit Dunkin’ and Starbucks.

## Optional checks for questions

Run `python3 -B sensitivity.py` to regenerate `sensitivity.json`. Giving each combination its chain visit count as weight yields a 16.2 percentage point gap. Weighting by independent visits gives 17.8 points. We chose the smaller count so a combination with few visits on one side has limited influence.

To check sensitivity to the sample, the script draws 44 large names and 15,103 independent sites with replacement, separately, keeping all visits together for each draw. It repeats the comparison in each resample, dropping combinations without both groups and recomputing the smaller-count weights. The 2.5th and 97.5th percentiles across 2,000 repetitions are 9.6 and 20.3 percentage points (seed 5702). This describes variation when resampling observed businesses. The set of comparable combinations can change in each draw. The range cannot account for classification errors or unobserved factors.

The [public dashboard](https://seyounglee2001.github.io/nyc_restaurant_health_tracker/) explores a broader sample using a five-location threshold and a different export. Use this folder to reproduce the presentation.

Codex helped with analysis, interpretation, code, slides and presentation preparation. OpenAI ImageGen created the fictional storefronts on the cover. Claude reviewed the presentation.
