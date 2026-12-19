# EDAV 12, pp. 29–35. A three-variable mosaic with the outcome split last.
source("graphs/style.R")
source("graphs/matched.R")

# Each panel has the same total weight. Within it, areas are joint probabilities.
# Compute conditional rates AFTER averaging the joint shares with the common weights.
panel <- function(group, label) {
  t <- rate(cells, group, "Food temperature")
  a <- rate(cells, group, "A")
  both <- rate(cells, group, "A_with_temperature")
  width <- c(t, 100 - t)
  height <- 100 * c(both, a - both) / width
  stopifnot(all(height >= 0 & height <= 100), abs(sum(width * height / 100) - a) < 1e-8)
  data.frame(group = label, cited = c("Cited", "No citation"),
             x0 = c(0, t), x1 = c(t, 100), width = width, a_rate = height,
             a_joint = c(both, a - both), above_joint = width - c(both, a - both))
}
m <- rbind(panel("chain", "Large chains"), panel("independent", "Independents"))
write.csv(m, "temperature_mosaic.csv", row.names = FALSE)
m$group <- factor(m$group, levels = c("Large chains", "Independents"))
m$mid <- (m$x0 + m$x1) / 2
m$heading <- paste0(m$cited, "\n", sprintf("%.1f%%", m$width))
m$share <- sprintf("%.1f%%", m$a_rate)

p <- ggplot(m) + base +
  facet_wrap(~ group, nrow = 1) +
  geom_rect(aes(xmin = x0, xmax = x1, ymin = a_rate, ymax = 100, fill = group),
            alpha = .14, colour = paper, linewidth = .65) +
  geom_rect(aes(xmin = x0, xmax = x1, ymin = 0, ymax = a_rate, fill = group),
            colour = paper, linewidth = .65) +
  scale_fill_manual(values = c("Large chains" = blue, "Independents" = rust)) +
  geom_text(aes(x = mid, y = 112, label = heading), family = font, lineheight = 1.01,
            colour = ink, size = label_size(15)) +
  geom_text(aes(x = mid, y = a_rate / 2, label = share), family = font,
            size = label_size(20), fontface = "bold", colour = "white") +
  scale_x_continuous(limits = c(0, 100), expand = c(0, 0), breaks = NULL) +
  scale_y_continuous(limits = c(0, 123), breaks = seq(0, 100, 25), labels = percent, expand = c(0, 0)) +
  labs(x = NULL, y = "Share in the A range") +
  theme(panel.spacing.x = unit(28, "pt"), strip.text = element_text(size = 18, face = "bold", colour = ink),
        plot.margin = margin(0, 1, 9, 1), axis.title.y = element_text(margin = margin(r = 11)))
save_plot(p, "05_temperature", 1152, 417)
