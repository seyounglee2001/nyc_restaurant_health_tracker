# EDAV 19 and 20. Map the breadth of the comparison, then show the change in the gap.
source("graphs/style.R")
source("graphs/matched.R")
library(sf)
library(patchwork)

# The inspection snapshot uses four-character 2010 NTA codes.
areas <- st_transform(st_read("nta2010.geojson", quiet = TRUE), 2263)
stopifnot(nrow(areas) == 195, !anyDuplicated(areas$NTACode), all(cells$nta %in% areas$NTACode))
areas$n <- as.integer(table(factor(cells$nta, levels = areas$NTACode)))
stopifnot(sum(areas$n) == nrow(cells), sum(areas$n > 0) == 164)
write.csv(st_drop_geometry(areas)[c("NTACode", "NTAName", "n")], "map_counts.csv", row.names = FALSE)

# Positive counts have quartiles 2, 3, 5. Keep zero separate and group the upper tail.
areas$band <- cut(areas$n, c(-1, 0, 2, 3, 5, Inf), labels = c("0", "1–2", "3", "4–5", "6+"))
midtown <- areas[areas$NTACode == "MN17", ]
xy <- st_coordinates(st_point_on_surface(st_geometry(midtown)))
map <- ggplot(areas) + base +
  geom_sf(aes(fill = band), colour = paper, linewidth = .23) +
  scale_fill_manual(values = c("#DADCDD", "#B7DBF3", "#73B4EA", "#347AD2", "#103C9B")) +
  annotate("segment", x = 963000, y = 228000, xend = xy[1], yend = xy[2],
           colour = ink, linewidth = .55) +
  annotate("point", x = xy[1], y = xy[2], shape = 21, fill = ink, colour = paper, size = 3) +
  annotate("text", x = 911000, y = 246000,
           label = paste0("Midtown and\nMidtown South\n", midtown$n, " cuisines"),
           hjust = 0, family = font, fontface = "bold", colour = ink, size = label_size(14)) +
  coord_sf(datum = NA, expand = FALSE, xlim = c(911000, 1068000), ylim = c(119000, 274000)) +
  labs(title = "Cuisines with both groups in each area", fill = NULL) +
  theme(axis.text = element_blank(), axis.title = element_blank(), legend.position = "bottom",
        legend.text = element_text(size = 14, colour = ink),
        legend.key.width = unit(19, "pt"), legend.key.height = unit(14, "pt"),
        legend.spacing.x = unit(2, "pt"), legend.margin = margin(1, 0, 0, 0),
        legend.box.spacing = unit(5, "pt"), plot.margin = margin(4, 10, 0, 0))

# First restrict to shared cells, then change their weights. Use full precision.
scores <- read.csv("scores.csv")
raw <- function(d) 100 * sum(d$visits[d$score <= 13]) / sum(d$visits)
steps <- data.frame(
  stage = c("All visits", "Shared cuisines and areas only", "Same mix for both groups"),
  chain = c(raw(subset(scores, name != "Independent")),
            100 * sum(cells$chain_A) / sum(cells$chain_visits), rate(cells, "chain", "A")),
  independent = c(raw(subset(scores, name == "Independent")),
                  100 * sum(cells$independent_A) / sum(cells$independent_visits),
                  rate(cells, "independent", "A")),
  y = c(3, 2, 1))
steps$gap <- steps$chain - steps$independent
write.csv(steps, "comparison.csv", row.names = FALSE)
boot <- jsonlite::fromJSON("sensitivity.json")$bootstrap
interval <- sprintf("95%% of resampled gaps fell between %.1f and %.1f points", boot$p025, boot$p975)
bars <- ggplot(steps, aes(gap, y)) + base +
  geom_col(aes(fill = factor(y)), width = .32, orientation = "y") +
  scale_fill_manual(values = c(blue, "#8FADDC", "#8FADDC")) +
  geom_text(aes(x = 0, y = y + .33, label = stage), hjust = 0, family = font,
            colour = ink, size = label_size(16)) +
  geom_text(aes(label = points(gap)), hjust = -.15, family = font,
            fontface = "bold", colour = ink, size = label_size(18)) +
  scale_x_continuous(limits = c(0, 27), expand = c(0, 0)) +
  annotate("text", x = 0, y = .59, label = interval, hjust = 0, family = font,
           colour = muted, size = label_size(14)) +
  scale_y_continuous(limits = c(.38, 3.65), expand = c(0, 0)) +
  labs(title = "A-range gap in percentage points", x = NULL, y = NULL) +
  theme(axis.text = element_blank(), plot.margin = margin(4, 0, 0, 20))
combined <- map + bars + plot_layout(widths = c(1, 1.05)) +
  plot_annotation(theme = theme(plot.background = element_rect(fill = paper, colour = NA)))
save_plot(combined, "03_neighborhoods", 1152, 430)
