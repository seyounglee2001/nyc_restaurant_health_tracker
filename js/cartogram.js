// cartogram.js - proportional-circle cartogram of NYC neighborhoods.
//   circle size  = number of restaurants        fill    = average first-visit inspection score
//   double ring  = top 20% for share of A grades hatching = DOHMH closures well above the city rate
//   hollow       = too few inspections to color  orange halo = selected neighborhood
window.Cartogram = function (M) {
  const {C, tip, esc, fmt, fmt1, pct} = UI;
  const W = 760, H = 760, PAD = 36;
  const MIN_INIT = 10;          // first-visit inspections needed before a circle is colored
  const MIN_TAG = 30;           // ...and before a neighborhood can be tagged "cleanest" / "most violations"
  const R_MAX = 26;
  const BOROS = ["All", "Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
  const state = {boro: "All", type: "All", cuisine: "All", selected: null};
  const color = UI.scoreScale(M.stats.avgInitial);

  // ---------- filters (left column) ----------
  const filt = d3.select("#carto-filters").html(`
    <div class="label">Filter</div>
    <div class="seg" data-k="boro">${BOROS.map(b => `<button data-v="${b}" class="${b === "All" ? "on" : ""}">${b === "All" ? "All boroughs" : b}</button>`).join("")}</div>
    <div class="seg" data-k="type"><button data-v="All" class="on">All restaurants</button><button data-v="Independent">Independent</button><button data-v="Chain">Chains</button></div>
    <select data-k="cuisine"><option value="All">All cuisines</option>${M.cuisines.map(c => `<option>${esc(c)}</option>`).join("")}</select>`);
  filt.selectAll(".seg").each(function () {
    const seg = d3.select(this), k = this.dataset.k;
    seg.selectAll("button").on("click", function () {
      seg.selectAll("button").classed("on", false); d3.select(this).classed("on", true);
      state[k] = this.dataset.v; update();
    });
  });
  filt.select("select").on("change", function () { state.cuisine = this.value; update(); });

  // ---------- svg scaffold ----------
  const svg = d3.select("#cartogram").append("svg").attr("class", "map").attr("viewBox", [0, 0, W, H])
    .attr("role", "img").attr("aria-label", "Cartogram of NYC neighborhoods sized by number of restaurants and colored by average inspection score");
  const defs = svg.append("defs");
  defs.append("pattern").attr("id", "hatch").attr("patternUnits", "userSpaceOnUse").attr("width", 4.5).attr("height", 4.5).attr("patternTransform", "rotate(45)")
    .append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 4.5).attr("stroke", C.bad).attr("stroke-width", 1.3);
  defs.append("clipPath").attr("id", "frame-clip").append("rect").attr("x", PAD).attr("y", PAD).attr("width", W - 2 * PAD).attr("height", H - 2 * PAD);

  const fc = {type: "FeatureCollection", features: M.hoods};
  const projection = d3.geoMercator().fitExtent([[PAD + 6, PAD + 6], [W - PAD - 6, H - PAD - 6]], fc);
  const path = d3.geoPath(projection);

  // coordinate grid (Baikal-style frame with ticks)
  const grid = svg.append("g").attr("class", "grid-layer");
  const [[lonA, latB], [lonB, latA]] = [projection.invert([PAD, H - PAD]), projection.invert([W - PAD, PAD])];
  const step = .05;
  const lons = d3.range(Math.ceil(lonA / step) * step, lonB, step), lats = d3.range(Math.ceil(latB / step) * step, latA, step);
  grid.selectAll(".gx").data(lons).join("line").attr("x1", d => projection([d, latA])[0]).attr("x2", d => projection([d, latA])[0]).attr("y1", PAD).attr("y2", H - PAD);
  grid.selectAll(".gy").data(lats).join("line").attr("y1", d => projection([lonA, d])[1]).attr("y2", d => projection([lonA, d])[1]).attr("x1", PAD).attr("x2", W - PAD);
  grid.selectAll("line").attr("stroke", C.hair).attr("stroke-width", .6);
  grid.append("rect").attr("x", PAD).attr("y", PAD).attr("width", W - 2 * PAD).attr("height", H - 2 * PAD).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .8);
  const ticks = grid.append("g").attr("class", "grid-ticks").attr("font-size", 8.5).attr("fill", C.muted).attr("letter-spacing", ".04em");
  ticks.selectAll(".tx").data(lons).join("text").attr("x", d => projection([d, latA])[0]).attr("y", PAD - 7).attr("text-anchor", "middle").text(d => Math.abs(d).toFixed(2) + "°W");
  ticks.selectAll(".ty").data(lats).join("text").attr("x", PAD + 4).attr("y", d => projection([lonA, d])[1] - 3).attr("text-anchor", "start").attr("stroke", C.paper).attr("stroke-width", 2.5).attr("paint-order", "stroke").text(d => d.toFixed(2) + "°N");

  // base map
  const base = svg.append("g").attr("clip-path", "url(#frame-clip)");
  const shapes = base.selectAll("path").data(M.hoods).join("path").attr("d", path)
    .attr("fill", d => d.residential ? C.base : C.base_2).attr("stroke", "#fff").attr("stroke-width", .6);
  svg.append(() => ticks.node());   // keep the latitude labels above the base map
  const gCircles = svg.append("g");
  const gLabels = svg.append("g").attr("pointer-events", "none");
  const gTags = svg.append("g").attr("pointer-events", "none");
  svg.on("click", () => select(null));

  const radius = d3.scaleSqrt().range([0, R_MAX]);
  let nodes = new Map();   // hood id -> node, kept between updates so circles glide instead of jumping

  function filtered() {
    return M.restaurants.filter(r => r.hood != null && r.lastDate && r.lastDate.getFullYear() >= M.START_YEAR
      && (state.boro === "All" || r.boro === state.boro)
      && (state.type === "All" || (state.type === "Chain") === r.chain)
      && (state.cuisine === "All" || r.cuisine === state.cuisine));
  }

  function update() {
    const rests = filtered();
    const stats = UI.hoodStats(rests);
    const list = [...stats.values()];
    radius.domain([0, d3.max(list, s => s.n) || 1]);
    const colored = list.filter(s => s.initN >= MIN_INIT);
    const aCut = d3.quantile(colored.map(s => s.pctA).filter(v => v != null).sort(d3.ascending), .8) ?? 1;
    const cityClosed = rests.length ? d3.mean(rests, r => r.closed ? 1 : 0) : 0;

    const next = new Map();
    for (const s of list) {
      const h = M.hoodById.get(s.hood);
      const [x0, y0] = projection(h.centroid);
      const old = nodes.get(s.hood);
      next.set(s.hood, Object.assign(old || {x: x0, y: y0}, s, {
        id: s.hood, h, x0, y0, r: Math.max(2, radius(s.n)),
        colored: s.initN >= MIN_INIT,
        double: s.initN >= MIN_INIT && s.lettered >= 10 && s.pctA >= aCut,
        hatch: s.n >= 10 && cityClosed > 0 && s.closedRate >= 1.5 * cityClosed
      }));
    }
    nodes = next;
    const arr = [...nodes.values()];
    // gentle Dorling relaxation: circles stay near their neighborhood but stop overlapping
    const sim = d3.forceSimulation(arr)
      .force("x", d3.forceX(d => d.x0).strength(.22)).force("y", d3.forceY(d => d.y0).strength(.22))
      .force("collide", d3.forceCollide(d => d.r + (d.double ? 3.5 : 1.2)).strength(.85).iterations(2)).stop();
    for (let i = 0; i < 240; i++) sim.tick();
    arr.forEach(d => { d.x = Math.max(PAD + d.r, Math.min(W - PAD - d.r, d.x)); d.y = Math.max(PAD + d.r, Math.min(H - PAD - d.r, d.y)); });

    shapes.transition().duration(500).attr("opacity", d => state.boro === "All" || d.boro === state.boro ? 1 : .35);

    const t = svg.transition().duration(750).ease(d3.easeCubicInOut);
    const g = gCircles.selectAll("g.node").data(arr, d => d.id).join(enter => {
      const e = enter.append("g").attr("class", "node").attr("transform", d => `translate(${d.x},${d.y})`).style("cursor", "pointer");
      e.append("circle").attr("class", "halo").attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", 1.6).attr("opacity", 0);
      e.append("circle").attr("class", "halo2").attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", .7).attr("opacity", 0);
      e.append("circle").attr("class", "ring").attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .7);
      e.append("circle").attr("class", "dot").attr("r", 0);
      e.append("circle").attr("class", "hatch").attr("fill", "url(#hatch)").attr("pointer-events", "none");
      return e;
    }, upd => upd, exit => exit.transition(t).attr("opacity", 0).remove());

    g.on("pointermove", (event, d) => tip.show(event, tipHtml(d))).on("pointerleave", tip.hide)
      .on("click", (event, d) => { event.stopPropagation(); select(d.id); });
    g.transition(t).attr("opacity", 1).attr("transform", d => `translate(${d.x},${d.y})`);
    g.select(".dot").transition(t).attr("r", d => d.r)
      .attr("fill", d => d.colored ? color(d.avg) : C.paper).attr("fill-opacity", d => d.colored ? .9 : 1)
      .attr("stroke", C.ink).attr("stroke-width", d => d.colored ? .6 : .9);
    g.select(".ring").transition(t).attr("r", d => d.r + 2.6).attr("opacity", d => d.double ? 1 : 0);
    g.select(".hatch").transition(t).attr("r", d => d.r).attr("opacity", d => d.hatch ? .85 : 0);
    g.select(".halo").attr("r", d => d.r + 6);
    g.select(".halo2").attr("r", d => d.r + 10);
    g.selectAll(".halo,.halo2").attr("opacity", d => d.id === state.selected ? 1 : 0);

    // labels: the 8 biggest circles, uppercase like the reference maps
    const big = arr.slice().sort((a, b) => b.n - a.n).slice(0, 8);
    gLabels.selectAll("text").data(big, d => d.id).join("text")
      .attr("font-size", 8.5).attr("font-weight", 600).attr("letter-spacing", ".08em").attr("fill", C.ink)
      .attr("stroke", C.paper).attr("stroke-width", 3).attr("paint-order", "stroke")
      .text(d => UI.shortName(d.h.name).toUpperCase())
      .transition(t).attr("x", d => d.x + d.r + 4).attr("y", d => d.y + 3);

    drawTags(arr);
    drawLegend(arr, aCut, cityClosed);
    d3.select("#carto-count").text(`${fmt(rests.length)} restaurants · ${fmt(arr.length)} neighborhoods`);
    if (state.selected != null && !nodes.has(state.selected)) select(null); else showDetail();
  }

  function tipHtml(d) {
    return `<div class="t">${esc(d.h.name)}</div><div class="m">${esc(d.h.boro)}</div>
      <div style="margin-top:4px"><b class="num">${fmt(d.n)}</b> restaurants</div>
      <div>Avg. first-visit score <b class="num">${d.avg == null ? "n/a" : fmt1(d.avg)}</b> <span class="m">(${fmt(d.initN)} inspections)</span></div>
      <div>${d.pctA == null ? "No letter grades yet" : `<b>${pct(d.pctA)}</b> graded A`} · <b>${fmt(d.closed)}</b> closure${d.closed === 1 ? "" : "s"}</div>
      ${d.colored ? "" : `<div class="m">Too few inspections to color</div>`}`;
  }

  // "Cleanest" / "Most violations" tags with leader lines (Baikal-style callouts)
  function drawTags(arr) {
    const ok = arr.filter(d => d.initN >= MIN_TAG && d.avg != null && d.h.residential).sort((a, b) => a.avg - b.avg);
    const tags = ok.length >= 2 ? [{d: ok[0], kind: "good", head: "Cleanest"}, {d: ok[ok.length - 1], kind: "bad", head: "Most violations"}] : [];
    const sel = gTags.selectAll("g.tag").data(tags, t => t.kind).join(enter => {
      const e = enter.append("g").attr("class", "tag");
      e.append("line").attr("stroke", C.ink).attr("stroke-width", .7);
      e.append("rect").attr("stroke", C.ink).attr("stroke-width", .6);
      e.append("text").attr("class", "l1").attr("font-size", 8).attr("font-weight", 700).attr("letter-spacing", ".1em");
      e.append("text").attr("class", "l2").attr("font-size", 10.5).attr("font-weight", 500);
      return e;
    });
    sel.each(function (t) {
      const g = d3.select(this), d = t.d;
      g.select("rect").attr("fill", t.kind === "good" ? C.tag_good : C.tag_bad);
      g.select(".l1").attr("fill", t.kind === "good" ? C.good : C.bad).text(`${t.head.toUpperCase()} · ${fmt1(d.avg)}`);
      g.select(".l2").attr("fill", C.ink).text(UI.shortName(d.h.name));
      const w = Math.max(g.select(".l1").node().getComputedTextLength(), g.select(".l2").node().getComputedTextLength()) + 14, h = 30;
      const left = d.x > W / 2;
      let tx = left ? d.x - d.r - 46 - w : d.x + d.r + 46, ty = d.y - (t.kind === "good" ? 44 : -14);
      tx = Math.max(PAD + 4, Math.min(W - PAD - 4 - w, tx)); ty = Math.max(PAD + 4, Math.min(H - PAD - 4 - h, ty));
      g.select("rect").attr("x", tx).attr("y", ty).attr("width", w).attr("height", h);
      g.select(".l1").attr("x", tx + 7).attr("y", ty + 12);
      g.select(".l2").attr("x", tx + 7).attr("y", ty + 24);
      const ex = left ? tx + w : tx, ey = ty + h / 2, ang = Math.atan2(ey - d.y, ex - d.x);
      g.select("line").attr("x1", d.x + Math.cos(ang) * (d.r + 1)).attr("y1", d.y + Math.sin(ang) * (d.r + 1)).attr("x2", ex).attr("y2", ey);
    });
  }

  // "How to read it" legend in the left column
  function drawLegend(arr, aCut, cityClosed) {
    const L = d3.select("#legend").attr("viewBox", [0, 0, 300, 268]);
    L.selectAll("*").remove();
    const max = radius.domain()[1];
    const nice = v => v >= 100 ? Math.round(v / 50) * 50 : v >= 20 ? Math.round(v / 10) * 10 : Math.max(1, Math.round(v));
    const vals = [...new Set([nice(max), nice(max / 3), nice(max / 10)])].filter(v => v > 0).sort((a, b) => b - a);
    const cx = 34, by = 62;
    vals.forEach((v, i) => {
      const r = radius(v);
      L.append("circle").attr("cx", cx).attr("cy", by - r).attr("r", r).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .7);
      L.append("line").attr("x1", cx).attr("x2", 82).attr("y1", by - 2 * r).attr("y2", by - 2 * r).attr("stroke", C.hair).attr("stroke-dasharray", "2,2");
      L.append("text").attr("x", 86).attr("y", by - 2 * r + 3.5).attr("class", "num").text(fmt(v) + (i === 0 ? " restaurants" : ""));
    });
    L.append("text").attr("x", 0).attr("y", 80).attr("class", "muted").text("Circle size: restaurants in the neighborhood");

    const gw = 236, gx = 0, gy = 96;
    const grad = L.append("defs").append("linearGradient").attr("id", "lg-score");
    d3.range(0, 1.0001, .1).forEach(t => grad.append("stop").attr("offset", t).attr("stop-color", color(color.domain()[0] + t * (color.domain()[2] - color.domain()[0]))));
    L.append("rect").attr("x", gx).attr("y", gy).attr("width", gw).attr("height", 9).attr("fill", "url(#lg-score)").attr("stroke", C.ink).attr("stroke-width", .5);
    L.append("line").attr("x1", gx + gw / 2).attr("x2", gx + gw / 2).attr("y1", gy - 3).attr("y2", gy + 12).attr("stroke", C.ink).attr("stroke-width", .7);
    L.append("text").attr("x", gx).attr("y", gy + 23).text(`≤${fmt1(color.domain()[0])} cleaner`);
    L.append("text").attr("x", gx + gw / 2).attr("y", gy + 23).attr("text-anchor", "middle").text(`${fmt1(color.domain()[1])} city avg.`);
    L.append("text").attr("x", gx + gw).attr("y", gy + 23).attr("text-anchor", "end").text(`${fmt1(color.domain()[2])}+ worse`);
    L.append("text").attr("x", 0).attr("y", gy + 38).attr("class", "muted").text("Color: average first-visit inspection score");

    const items = [
      {y: 160, draw: g => { g.append("circle").attr("r", 7).attr("fill", color(M.stats.avgInitial - 4)).attr("stroke", C.ink).attr("stroke-width", .6); g.append("circle").attr("r", 9.6).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .7); }, text: `Double ring: top 20% for share of A grades (≥${pct(aCut)})`},
      {y: 186, draw: g => { g.append("circle").attr("r", 7).attr("fill", color(M.stats.avgInitial + 3)).attr("stroke", C.ink).attr("stroke-width", .6); g.append("circle").attr("r", 7).attr("fill", "url(#hatch)"); }, text: `Hatched: closures ≥1.5× the city rate (${pct(cityClosed * 1.5)}+)`},
      {y: 212, draw: g => g.append("circle").attr("r", 7).attr("fill", C.paper).attr("stroke", C.ink).attr("stroke-width", .9), text: `Hollow: fewer than ${MIN_INIT} first-visit inspections`},
      {y: 240, draw: g => { g.append("circle").attr("r", 5).attr("fill", C.neutral).attr("stroke", C.ink).attr("stroke-width", .6); g.append("circle").attr("r", 9).attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", 1.4); g.append("circle").attr("r", 12.5).attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", .6); }, text: "Orange halo: selected (click a circle)"}
    ];
    items.forEach(it => {
      const g = L.append("g").attr("transform", `translate(12,${it.y})`); it.draw(g);
      L.append("text").attr("x", 32).attr("y", it.y + 3.5).text(it.text);
    });
  }

  function select(id) {
    state.selected = id;
    gCircles.selectAll("g.node").selectAll(".halo,.halo2").attr("opacity", d => d.id === id ? 1 : 0);
    showDetail();
  }

  function showDetail() {
    const box = d3.select("#carto-detail");
    const d = state.selected != null ? nodes.get(state.selected) : null;
    if (!d) { box.html(`<div class="label">Selected neighborhood</div><div class="small" style="margin-top:6px">Click a circle to see its numbers and search for a restaurant from there.</div>`); return; }
    box.html(`<div class="label">Selected neighborhood</div>
      <div style="font:400 22px/1.2 var(--serif);margin:6px 0 2px">${esc(d.h.name)}</div>
      <div class="small">${esc(d.h.boro)}</div>
      <div class="result"><dl>
        <dt>Restaurants</dt><dd class="num">${fmt(d.n)}</dd>
        <dt>Avg. first-visit score</dt><dd class="num"><span class="swatch" style="background:${d.avg == null ? C.paper : color(d.avg)}"></span> ${d.avg == null ? "n/a" : fmt1(d.avg)} <span class="small">(${fmt(d.initN)} inspections)</span></dd>
        <dt>Graded A</dt><dd class="num">${d.pctA == null ? "n/a" : pct(d.pctA)}</dd>
        <dt>Closed by DOHMH</dt><dd class="num">${fmt(d.closed)} (${pct(d.closedRate)})</dd>
      </dl></div>
      <button class="btn solid" id="carto-route" style="margin-top:12px">Find nearest restaurant from here →</button>`);
    box.select("#carto-route").on("click", () => {
      if (window.Route) window.Route.setStart(d.h.centroid[0], d.h.centroid[1], d.h.name);
      document.getElementById("route").scrollIntoView({behavior: "smooth"});
    });
  }

  update();
};
