# Each row is one neighborhood and cuisine in which both groups appear.
cells <- read.csv("matched_counts.csv", check.names = FALSE)
stopifnot(nrow(cells) == 678, !anyDuplicated(cells[c("nta", "cuisine")]),
          all(cells$weight == pmin(cells$chain_visits, cells$independent_visits)))

# Both groups get the same mix of neighborhoods and cuisines.
# A cell with few visits on either side gets little influence.
rate <- function(d, group, metric) {
  hits <- d[[paste0(group, "_", metric)]]
  total <- d[[paste0(group, "_visits")]]
  100 * weighted.mean(hits / total, d$weight)
}

gap <- function(d, metric) rate(d, "chain", metric) - rate(d, "independent", metric)
