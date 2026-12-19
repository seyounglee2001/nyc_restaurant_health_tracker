# EDAV 07, 10 and 16. Align ordered differences with a zero-centered heatmap.
source("graphs/style.R")
source("graphs/matched.R")
types <- c("Food temperature", "Food handling and hygiene", "Pests and prevention",
           "Records and notices", "Facilities and equipment")

# Keep a full table for audit. The NYC row includes every matched cuisine.
groups <- c(list("All cuisines" = cells), split(cells, cells$cuisine))
estimates <- do.call(rbind, lapply(names(groups), function(k) {
  d <- groups[[k]]
  m <- c("A", types)
  data.frame(cuisine = k, measure = m, weight = sum(d$weight),
             chain_n = sum(d$chain_visits), independent_n = sum(d$independent_visits),
             chain = sapply(m, function(x) rate(d, "chain", x)),
             independent = sapply(m, function(x) rate(d, "independent", x)))
}))
estimates$gap <- estimates$chain - estimates$independent
# Both displays compare favorable outcomes. For each violation use the complement
# (no citation in this category), keeping the original rates in the audit table.
estimates$display_gap <- ifelse(estimates$measure == "A", estimates$gap, -estimates$gap)
write.csv(estimates, "cuisine_rates.csv", row.names = FALSE)

# Show 12 cuisines with the greatest overlap. Select before looking at outcomes.
weights <- sort(tapply(cells$weight, cells$cuisine, sum), decreasing = TRUE)
keep <- names(head(weights, 12))
a <- subset(estimates, measure == "A" & cuisine %in% keep)
order_top <- c("All cuisines", a$cuisine[order(-a$gap)])
d <- subset(estimates, cuisine %in% order_top)
d$y <- 14 - match(d$cuisine, order_top)
d$y[d$y == 13] <- 13.3
d$short <- d$cuisine
d$short[d$cuisine == "Juice, Smoothies, Fruit Salads"] <- "Juice & smoothies"
d$short[d$cuisine == "Bakery Products/Desserts"] <- "Bakery & desserts"
d$short[d$cuisine == "Coffee/Tea"] <- "Coffee & tea"
d$face <- ifelse(d$cuisine == "All cuisines", "bold", "plain")
rows <- subset(d, measure == "A")
tiles <- subset(d, measure != "A")
tiles$x <- 52 + 12 * (match(tiles$measure, types) - 1)
tiles$label <- ifelse(abs(tiles$display_gap) < .05, "0.0", points(tiles$display_gap))
labels <- subset(tiles, cuisine == "All cuisines" | x == 52)

# All units are percentage points. A blue bar means a higher A share at chains.
# Blue in the heatmap means a higher share of visits without a citation at chains. Label the column discussed in the talk.
p <- ggplot() + base +
  geom_segment(data = rows, aes(x = -21, xend = 32, y = y, yend = y),
               colour = "#D7DEE7", linewidth = .28) +
  annotate("segment", x = 0, xend = 0, y = .56, yend = 13.8, colour = muted, linewidth = .42) +
  geom_col(data = rows, aes(x = gap, y = y), orientation = "y", width = .57,
           fill = ifelse(rows$gap > 0, blue, rust)) +
  geom_text(data = rows, aes(x = -23, y = y, label = short, fontface = face), hjust = 1,
            colour = ink, size = label_size(14), family = font) +
  geom_text(data = rows, aes(x = 41.5, y = y, label = points(gap), fontface = face), hjust = 1,
            colour = ink, family = font, size = label_size(14)) +
  geom_tile(data = tiles, aes(x = x, y = y, fill = display_gap), width = 11.7, height = .935) +
  scale_fill_gradientn(colours = c(rust, "#F19A62", "#F7F4ED", "#79B3F2", blue), limits = c(-36, 36)) +
  geom_text(data = labels, aes(x = x, y = y, label = label, fontface = face), family = font,
            colour = ifelse(labels$display_gap >= 25, "white", ink), size = label_size(13.5)) +
  annotate("text", x = -23, y = 14.6, label = "Cuisine", hjust = 1,
           family = font, fontface = "bold", colour = ink, size = label_size(15)) +
  annotate("text", x = 7, y = 14.6, label = "Visits in the A range",
           family = font, fontface = "bold", colour = ink, size = label_size(15)) +
  annotate("text", x = 76, y = 15.53, label = "Visits without each type of citation",
           family = font, fontface = "bold", colour = ink, size = label_size(15)) +
  annotate("text", x = seq(52, 100, 12), y = 14.6,
           label = c("Temp.", "Handling", "Pests", "Records", "Facilities"),
           family = font, colour = ink, size = label_size(13.5)) +
  scale_x_continuous(limits = c(-50, 106), expand = c(0, 0)) +
  scale_y_continuous(limits = c(.45, 16.15), expand = c(0, 0)) +
  theme(axis.text = element_blank(), axis.title = element_blank(), plot.margin = margin(0,0,0,0))
save_plot(p, "04_cuisines", 1152, 446)
