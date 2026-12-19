# EDAV 04 and 16. Read the two cumulative shares at the same score.
source("graphs/style.R")
scores <- read.csv("scores.csv")
scores$group <- ifelse(scores$name == "Independent", "Independents", "Large chains")

# Every score contributes to the denominator, including scores above the plot limit.
cdf <- do.call(rbind, lapply(split(scores, scores$group), function(d) {
  n <- sum(d$visits)
  at_score <- sapply(0:50, function(k) sum(d$visits[d$score <= k]))
  data.frame(group = d$group[1], score = 0:50, count = at_score,
             visits = n, share = 100 * at_score / n)
}))
cutoff <- subset(cdf, score == 13)
stopifnot(sum(cutoff$visits) == 36507, sum(cutoff$count) == 22097)

p <- ggplot(cdf, aes(score, share, colour = group)) + base +
  geom_hline(yintercept = seq(0, 100, 25), colour = "#CED7E0", linewidth = .32) +
  geom_vline(xintercept = 13, linewidth = .46, linetype = "dashed", colour = ink) +
  geom_step(linewidth = 1.2, direction = "hv", lineend = "round") +
  geom_point(data = cutoff, aes(shape = group, fill = group), size = 5,
             stroke = 1.2, colour = paper) +
  annotate("text", x = 11.9, y = 91, label = "A cutoff\n13 points", hjust = 1,
           colour = ink, family = font, fontface = "bold", lineheight = 1.1, size = label_size(14)) +
  scale_colour_manual(values = c("Independents" = rust, "Large chains" = blue),
                      aesthetics = c("colour", "fill")) +
  scale_shape_manual(values = c("Independents" = 23, "Large chains" = 21)) +
  scale_x_continuous(breaks = seq(0, 50, 10), expand = expansion(mult = c(0, .02))) +
  scale_y_continuous(breaks = seq(0, 100, 25), limits = c(0, 104),
                     expand = expansion(mult = c(.01, .015)), labels = percent) +
  labs(title = "Share of visits at or below each score", y = NULL,
       x = "Inspection score in points (lower is better)") +
  theme(axis.title.x = element_text(margin = margin(t = 9)), plot.margin = margin(4, 8, 3, 1))
save_plot(p, "02_scores", 744, 416)
