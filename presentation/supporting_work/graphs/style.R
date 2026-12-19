# Run scripts from presentation/supporting_work. Charts use the slide's units at 3x resolution.
library(ggplot2)
blue <- "#174CC4"
rust <- "#BC4415"
ink <- "#102441"
muted <- "#435974"
paper <- "#FFFCF6"
font <- "Arial"
percent <- function(x) paste0(x, "%")
points <- function(x) sub("-", "−", sprintf("%+.1f", x))
label_size <- function(pt) pt / .pt

save_plot <- function(p, name, width, height) {
  dir.create("figures", showWarnings = FALSE)
  ragg::agg_png(file.path("figures", paste0(name, ".png")), width = width * 3,
                height = height * 3, res = 288, background = paper)
  print(p)
  invisible(dev.off())
}

base <- theme_minimal(base_size = 16, base_family = font) +
  theme(plot.background = element_rect(fill = paper, colour = NA),
        panel.grid = element_blank(), axis.ticks = element_blank(),
        axis.text = element_text(colour = muted, size = 14),
        axis.title = element_text(colour = ink, size = 15),
        plot.title = element_text(colour = ink, face = "bold", size = 17,
                                  margin = margin(b = 10)),
        plot.title.position = "plot", legend.position = "none",
        plot.margin = margin(4, 4, 4, 4))
