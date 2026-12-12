// dashboard.js - the "Neighborhood map" tab:
//   filter bar (play, quarter slider, borough, chain/independent, cuisine, period, dots, clear),
//   headline numbers, the neighborhood circle map, the trend chart and the inspection list.
window.Dashboard = function (M) {
  const {C, tip, esc, fmt, fmt1, pct} = UI;
  let color = UI.scoreColor(17.5, 5);
  const Q = M.quarters, LAST = Q.length - 1;
  const W = 760, H = 760, PAD = 12, R_MAX = 26;
  const MIN_COLOR = {q: 5, y: 10, all: 10};    // first-visit inspections needed to color a circle
  const MIN_RANK = {q: 10, y: 20, all: 30};    // ...and to be named best / worst neighborhood
  const BOROS = ["All", "Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];
  const STEP_MS = 1300;
  const DEFAULTS = {qi: LAST, win: "all", boro: "All", type: "All", cuisine: "All", dots: true, circles: true};
  const state = {...DEFAULTS, selected: null, scope: "period", order: "worst", playing: false, timer: null, hl: null};
  let F = [], series = null, current = null;

  // =============== filter bar ===============
  const bar = d3.select("#filters").html(`
    <div class="frow">
      <button class="play" id="f-play">▶ Play</button>
      <div class="slider"><input type="range" id="f-q" min="0" max="${LAST}" value="${LAST}" aria-label="Quarter"></div>
      <div class="period" id="f-period"></div>
      <div class="seg" data-k="boro">${BOROS.map(b => `<button data-v="${b}">${b === "All" ? "All boroughs" : b}</button>`).join("")}</div>
    </div>
    <div class="frow">
      <div class="seg" data-k="type"><button data-v="All">All</button><button data-v="Independent">Independent</button><button data-v="Chain">Chains</button></div>
      <select id="f-cuisine" aria-label="Cuisine"><option value="All">Any cuisine</option>${M.cuisines.map(c => `<option>${esc(c)}</option>`).join("")}</select>
      <div class="seg" data-k="win"><button data-v="q">Quarter</button><button data-v="y">12 months</button><button data-v="all">All years</button></div>
      <div class="seg" data-k="dots" title="Restaurant dots"><button data-v="on">Dots on</button><button data-v="off">Dots off</button></div>
      <div class="seg" data-k="circles" title="Neighborhood circles"><button data-v="on">Circles on</button><button data-v="off">Circles off</button></div>
      <button class="btn" id="f-clear">Clear filters</button>
    </div>`);
  const syncControls = () => {
    bar.selectAll(".seg").each(function () {
      const k = this.dataset.k, v = k === "dots" || k === "circles" ? (state[k] ? "on" : "off") : state[k];
      d3.select(this).selectAll("button").classed("on", function () { return this.dataset.v === v; });
    });
    bar.select("#f-q").property("value", state.qi);
    bar.select("#f-cuisine").property("value", state.cuisine);
    bar.select("#f-play").html(state.playing ? "❚❚ Pause" : "▶ Play");
    bar.select("#f-period").text(periodLabel());
  };
  bar.selectAll(".seg button").on("click", function () {
    const k = this.parentNode.dataset.k, v = this.dataset.v;
    if (k === "dots") { state.dots = v === "on"; syncControls(); drawDots(); return; }
    if (k === "circles") { state.circles = v === "on"; syncControls(); showCircles(); return; }
    state[k] = v;
    if (k === "win") { syncControls(); updatePeriod(); return; }
    onFilter();
  });
  bar.select("#f-cuisine").on("change", function () { state.cuisine = this.value; onFilter(); });
  bar.select("#f-q").on("input", function () { const v = +this.value; stop(); setQuarter(v); });
  bar.select("#f-play").on("click", () => state.playing ? stop() : play());
  bar.select("#f-clear").on("click", () => { stop(); Object.assign(state, DEFAULTS, {selected: null, hl: null}); onFilter(); });

  function setQuarter(i) {
    state.qi = Math.max(0, Math.min(LAST, i));
    if (state.win === "all") state.win = "q";      // moving through time = one quarter at a time
    syncControls(); updatePeriod();
  }
  function play() {
    if (state.qi >= LAST || state.win === "all") state.qi = 0;
    if (state.win === "all") state.win = "q";
    state.playing = true; syncControls(); updatePeriod();
    state.timer = setInterval(() => { if (state.qi >= LAST) stop(); else setQuarter(state.qi + 1); }, STEP_MS);
  }
  function stop() { state.playing = false; clearInterval(state.timer); syncControls(); }

  function bounds() {
    const q = Q[state.qi];
    if (state.win === "all") return [M.START, +M.lastDate + 864e5];
    if (state.win === "q") return [q.start, q.end];
    const e = new Date(q.end); return [+new Date(e.getFullYear() - 1, e.getMonth(), 1), q.end];
  }
  function periodLabel() {
    const q = Q[state.qi];
    if (state.win === "all") return `${M.START_YEAR} – ${d3.timeFormat("%b %Y")(M.lastDate)}`;
    if (state.win === "q") return q.key;
    return `12 mo. to ${q.key}`;
  }
  const periodWords = () => state.win === "all" ? `since ${M.START_YEAR}` : state.win === "q" ? `in ${Q[state.qi].key}` : `in the 12 months to ${Q[state.qi].key}`;

  // =============== map scaffold ===============
  const stack = d3.select("#map").append("div").attr("class", "stack");
  const svg = stack.append("svg").attr("class", "map").attr("viewBox", [0, 0, W, H]);
  const canvas = stack.append("canvas").node();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  const over = stack.append("svg").attr("class", "map over").attr("viewBox", [0, 0, W, H])
    .attr("role", "img").attr("aria-label", "Map of NYC neighborhoods: circle size is restaurants inspected, color is average first-visit inspection score");
  const defs = over.append("defs");
  defs.append("pattern").attr("id", "hatch").attr("patternUnits", "userSpaceOnUse").attr("width", 4.5).attr("height", 4.5).attr("patternTransform", "rotate(45)")
    .append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 4.5).attr("stroke", C.bad).attr("stroke-width", 1.4);

  const projection = d3.geoMercator();
  const path = d3.geoPath(projection);
  const shapes = svg.append("g").selectAll("path").data(M.hoods).join("path")
    .attr("fill", d => d.residential ? C.base : C.base_2).attr("stroke", C.nta_line).attr("stroke-width", .3).attr("stroke-linejoin", "round");
  const boroLines = svg.append("g").selectAll("path").data(M.boroughs).join("path")
    .attr("fill", "none").attr("stroke", C.boro_line).attr("stroke-width", .7).attr("stroke-linejoin", "round");
  let fittedTo = null;
  // zoom the map to the chosen borough (or the whole city)
  function fitMap() {
    if (fittedTo === state.boro) return;
    fittedTo = state.boro;
    const feats = state.boro === "All" ? M.hoods : M.boroughs.filter(b => b.name === state.boro);
    projection.fitExtent([[PAD, PAD], [W - PAD, H - PAD]], {type: "FeatureCollection", features: feats});
    shapes.attr("d", path); boroLines.attr("d", path); hit.attr("d", path);
    nodes = new Map();                         // circles restart from their new centres
    gCircles.selectAll("g.node").remove();
  }

  const gCircles = over.append("g"), gLabels = over.append("g").attr("pointer-events", "none");
  const gTags = over.append("g").attr("pointer-events", "none"), gHl = over.append("g").attr("pointer-events", "none");
  over.insert("rect", "g").attr("width", W).attr("height", H).attr("fill", "transparent").on("click", () => select(null));
  const hit = over.insert("g", "g:not(defs)").selectAll("path").data(M.hoods).join("path").attr("fill", "transparent").attr("stroke", "none")
    .style("cursor", "pointer")
    .on("pointermove", (event, h) => { const s = current && current.hood.get(h.id); tip.show(event, s ? tipHtml(nodeFor(s)) : `<div class="t">${esc(h.name)}</div><div class="m">${esc(h.boro)} · no inspections for this selection</div>`); })
    .on("pointerleave", tip.hide)
    .on("click", (event, h) => { event.stopPropagation(); if (current && current.hood.has(h.id)) select(h.id === state.selected ? null : h.id); });
  const nodeFor = s => nodes.get(s.hood) || Object.assign({h: M.hoodById.get(s.hood), colored: s.initN >= MIN_COLOR[state.win]}, s);
  function showCircles() {
    gCircles.style("display", state.circles ? null : "none");
    gLabels.style("display", state.circles ? null : "none");
  }
  const radius = d3.scaleSqrt().range([0, R_MAX]);
  let nodes = new Map();

  // =============== data for the current filters / period ===============
  function filtered() {
    return M.restaurants.filter(r => (state.boro === "All" || r.boro === state.boro)
      && (state.type === "All" || (state.type === "Chain") === r.chain)
      && (state.cuisine === "All" || r.cuisine === state.cuisine));
  }

  function windowStats(t0, t1) {
    const hood = new Map(), total = {insp: 0, initN: 0, initSum: 0, n: 0, closed: 0};
    for (const r of F) {
      let inW = 0, initN = 0, initSum = 0, reopen = false;
      for (const x of r.insp) {
        if (x.t < t0) continue; if (x.t >= t1) break;
        inW++; if (x.initial) { initN++; initSum += x.score; } if (x.reopen) reopen = true;
      }
      if (!inW) continue;
      total.insp += inW; total.initN += initN; total.initSum += initSum; total.n++; if (reopen) total.closed++;
      if (r.hood == null) continue;
      let s = hood.get(r.hood);
      if (!s) hood.set(r.hood, s = {hood: r.hood, n: 0, insp: 0, initN: 0, initSum: 0, lettered: 0, a: 0, closed: 0});
      s.n++; s.insp += inW; s.initN += initN; s.initSum += initSum; if (reopen) s.closed++;
      const g = UI.gradeAt(r, t1 - 1);
      if (g === "A" || g === "B" || g === "C") { s.lettered++; if (g === "A") s.a++; }
    }
    for (const s of hood.values()) { s.avg = s.initN ? s.initSum / s.initN : null; s.pctA = s.lettered ? s.a / s.lettered : null; s.closedRate = s.closed / s.n; }
    total.avg = total.initN ? total.initSum / total.initN : null;
    total.closedRate = total.n ? total.closed / total.n : 0;
    return {hood, total};
  }

  // quarterly averages for the trend chart (area = city or chosen borough; plus each neighborhood)
  function computeSeries() {
    const area = Q.map(() => ({s: 0, n: 0})), byHood = new Map();
    for (const r of F) for (const x of r.insp) {
      if (!x.initial || x.t < Q[0].start) continue;
      const i = qIndex(x.t); if (i < 0) continue;
      area[i].s += x.score; area[i].n++;
      if (r.hood != null) {
        if (!byHood.has(r.hood)) byHood.set(r.hood, Q.map(() => ({s: 0, n: 0})));
        const b = byHood.get(r.hood)[i]; b.s += x.score; b.n++;
      }
    }
    return {area: area.map(d => d.n ? d.s / d.n : null), areaN: area.map(d => d.n), byHood};
  }
  const qIndex = t => { const d = new Date(t), i = (d.getFullYear() - 2022) * 4 + Math.floor(d.getMonth() / 3) - 3; return i >= 0 && i <= LAST ? i : -1; };

  function onFilter() {
    F = filtered();
    series = computeSeries();
    fitMap();
    shapes.attr("opacity", d => state.boro === "All" || d.boro === state.boro ? 1 : .45);
    syncControls(); updatePeriod();
  }

  // =============== everything that depends on the period ===============
  function updatePeriod() {
    const [t0, t1] = bounds();
    current = windowStats(t0, t1);
    const avg = current.total.avg ?? 17.5;
    const devs = [...current.hood.values()].filter(s => s.initN >= MIN_COLOR[state.win] && s.avg != null).map(s => Math.abs(s.avg - avg)).sort(d3.ascending);
    color = UI.scoreColor(avg, Math.max(1, d3.quantile(devs, .95) || 1));
    shapes.transition("fill").duration(state.playing ? 700 : 500).attr("fill", h => {
      const s = current.hood.get(h.id);
      return s && s.initN >= MIN_COLOR[state.win] ? color(s.avg) : (h.residential ? C.base : C.base_2);
    });
    drawStats(); drawMap(); drawDots(); drawLegend(); drawTrend(); drawList();
  }

  function rankHoods(stats) {
    const ok = [...stats.values()].filter(s => s.initN >= MIN_RANK[state.win] && s.avg != null && M.hoodById.get(s.hood).residential).sort((a, b) => a.avg - b.avg);
    return {best: ok[0] || null, worst: ok.length > 1 ? ok[ok.length - 1] : null};
  }

  function drawStats() {
    const T = current.total, {best, worst} = rankHoods(current.hood);
    const hoodCell = (s, word) => s
      ? `<div class="value name">${esc(M.hoodById.get(s.hood).name)}</div><div class="sub">${esc(M.hoodById.get(s.hood).boro)} · avg. ${fmt1(s.avg)} over ${fmt(s.initN)} inspections</div>`
      : `<div class="value name">–</div><div class="sub">Not enough inspections ${periodWords()} for a ${word}</div>`;
    d3.select("#stats").html(`
      <div class="stat"><div class="label">Inspections</div><div class="value">${fmt(T.insp)}</div><div class="sub">at ${fmt(T.n)} restaurants ${periodWords()}</div></div>
      <div class="stat"><div class="label">Average score</div><div class="value">${T.avg == null ? "–" : fmt1(T.avg)}</div><div class="sub">first visits ${periodWords()} · lower is better</div></div>
      <div class="stat"><div class="label">Best neighborhood</div>${hoodCell(best, "best neighborhood")}</div>
      <div class="stat"><div class="label">Worst neighborhood</div>${hoodCell(worst, "worst neighborhood")}</div>`);
  }

  // ---------- circles ----------
  function drawMap() {
    const list = [...current.hood.values()];
    radius.domain([0, d3.max(list, s => s.n) || 1]);
    const minC = MIN_COLOR[state.win];
    const colored = list.filter(s => s.initN >= minC && s.pctA != null);
    const aCut = colored.length >= 5 ? d3.quantile(colored.map(s => s.pctA).sort(d3.ascending), .8) : Infinity;
    const cityClosed = current.total.closedRate;
    state.aCut = aCut; state.cityClosed = cityClosed;

    const next = new Map();
    for (const s of list) {
      const h = M.hoodById.get(s.hood), [x0, y0] = projection(h.centroid), old = nodes.get(s.hood);
      next.set(s.hood, Object.assign(old || {x: x0, y: y0}, s, {
        id: s.hood, h, x0, y0, r: Math.max(2, radius(s.n)), colored: s.initN >= minC,
        double: s.initN >= minC && s.lettered >= 5 && s.pctA >= aCut,
        hatch: s.n >= 10 && cityClosed > 0 && s.closedRate >= 1.5 * cityClosed
      }));
    }
    nodes = next;
    const arr = [...nodes.values()];
    const sim = d3.forceSimulation(arr)
      .force("x", d3.forceX(d => d.x0).strength(.25)).force("y", d3.forceY(d => d.y0).strength(.25))
      .force("collide", d3.forceCollide(d => d.r + (d.double ? 3.2 : 1)).strength(.8).iterations(2)).stop();
    for (let i = 0; i < 200; i++) sim.tick();
    arr.forEach(d => { d.x = Math.max(PAD + d.r, Math.min(W - PAD - d.r, d.x)); d.y = Math.max(PAD + d.r, Math.min(H - PAD - d.r, d.y)); });

    const t = over.transition().duration(state.playing ? 700 : 600).ease(d3.easeCubicInOut);
    const g = gCircles.selectAll("g.node").data(arr, d => d.id).join(enter => {
      const e = enter.append("g").attr("class", "node").attr("transform", d => `translate(${d.x},${d.y})`).style("cursor", "pointer").attr("opacity", 0);
      e.append("circle").attr("class", "halo").attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", 2);
      e.append("circle").attr("class", "halo2").attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", .8);
      e.append("circle").attr("class", "ring").attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .8);
      e.append("circle").attr("class", "dot").attr("r", 0);
      e.append("circle").attr("class", "hatch").attr("fill", "url(#hatch)").attr("pointer-events", "none");
      return e;
    }, upd => upd, exit => exit.transition(t).attr("opacity", 0).remove());
    g.on("pointermove", (event, d) => tip.show(event, tipHtml(d))).on("pointerleave", tip.hide)
      .on("click", (event, d) => { event.stopPropagation(); select(d.id === state.selected ? null : d.id); });
    g.transition(t).attr("opacity", 1).attr("transform", d => `translate(${d.x},${d.y})`);
    g.select(".dot").transition(t).attr("r", d => d.r)
      .attr("fill", d => d.colored ? color(d.avg) : "#fff").attr("fill-opacity", d => d.colored ? .9 : .6)
      .attr("stroke", C.ink).attr("stroke-width", .5);
    g.select(".ring").attr("stroke-width", .5).transition(t).attr("r", d => d.r + 2.4).attr("opacity", d => d.double ? 1 : 0);
    g.select(".hatch").transition(t).attr("r", d => d.r).attr("opacity", d => d.hatch ? .9 : 0);
    g.select(".halo").attr("r", d => d.r + 5.5);
    g.select(".halo2").attr("r", d => d.r + 9);
    g.selectAll(".halo,.halo2").attr("opacity", d => d.id === state.selected ? 1 : 0);

    const big = arr.slice().sort((a, b) => b.n - a.n).slice(0, 8);
    gLabels.selectAll("text").data(big, d => d.id).join("text")
      .attr("font-size", 9).attr("font-weight", 600).attr("letter-spacing", ".08em").attr("fill", C.ink)
      .attr("stroke", "#fff").attr("stroke-width", 3).attr("stroke-linejoin", "round").attr("paint-order", "stroke")
      .text(d => UI.shortName(d.h.name).toUpperCase())
      .transition(t).attr("x", d => d.x + d.r + 4).attr("y", d => d.y + 3);
    drawTags(arr);
    drawHighlight();
    if (state.selected != null && !nodes.has(state.selected)) select(null);
  }

  function tipHtml(d) {
    return `<div class="t">${esc(d.h.name)}</div><div class="m">${esc(d.h.boro)} · ${periodLabel()}</div>
      <div style="margin-top:5px"><b>${fmt(d.n)}</b> restaurants inspected (${fmt(d.insp)} inspections)</div>
      <div>Avg. first-visit score <b>${d.avg == null ? "n/a" : fmt1(d.avg)}</b> <span class="m">(${fmt(d.initN)} first visits)</span></div>
      <div>${d.pctA == null ? "No letter grades" : `<b>${pct(d.pctA)}</b> graded A`} · <b>${fmt(d.closed)}</b> closed by DOHMH</div>
      ${d.colored ? "" : `<div class="m">Too few first visits to color</div>`}`;
  }

  function drawTags(arr) {
    const ok = arr.filter(d => d.initN >= MIN_RANK[state.win] && d.avg != null && d.h.residential).sort((a, b) => a.avg - b.avg);
    const tags = ok.length >= 2 ? [{d: ok[0], kind: "good", head: "Cleanest"}, {d: ok[ok.length - 1], kind: "bad", head: "Most violations"}] : [];
    const sel = gTags.selectAll("g.tag").data(tags, t => t.kind).join(enter => {
      const e = enter.append("g").attr("class", "tag");
      e.append("line").attr("stroke", C.ink).attr("stroke-width", .7);
      e.append("rect").attr("stroke", C.ink).attr("stroke-width", .6);
      e.append("text").attr("class", "l1").attr("font-size", 9).attr("font-weight", 700).attr("letter-spacing", ".1em");
      e.append("text").attr("class", "l2").attr("font-size", 12.5).attr("font-weight", 500).attr("fill", C.ink);
      return e;
    });
    sel.each(function (t) {
      const g = d3.select(this), d = t.d;
      g.select("rect").attr("fill", t.kind === "good" ? C.tag_good : C.tag_bad);
      g.select(".l1").attr("fill", t.kind === "good" ? C.good : C.bad).text(`${t.head.toUpperCase()} · ${fmt1(d.avg)}`);
      g.select(".l2").text(UI.shortName(d.h.name));
      const w = Math.max(g.select(".l1").node().getComputedTextLength(), g.select(".l2").node().getComputedTextLength()) + 18, h = 38;
      const left = d.x > W / 2;
      let tx = left ? d.x - d.r - 44 - w : d.x + d.r + 44, ty = d.y - (t.kind === "good" ? 46 : -12);
      tx = Math.max(PAD + 2, Math.min(W - PAD - 2 - w, tx)); ty = Math.max(PAD + 2, Math.min(H - PAD - 2 - h, ty));
      g.select("rect").attr("x", tx).attr("y", ty).attr("width", w).attr("height", h);
      g.select(".l1").attr("x", tx + 9).attr("y", ty + 14);
      g.select(".l2").attr("x", tx + 9).attr("y", ty + 30);
      const ex = left ? tx + w : tx, ey = ty + h / 2, ang = Math.atan2(ey - d.y, ex - d.x);
      g.select("line").attr("x1", d.x + Math.cos(ang) * (d.r + 1)).attr("y1", d.y + Math.sin(ang) * (d.r + 1)).attr("x2", ex).attr("y2", ey);
    });
  }

  // ---------- restaurant dots (canvas, under the circles) ----------
  function drawDots() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!state.dots) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t1 = bounds()[1] - 1, order = {P: 0, Z: 0, A: 1, B: 2, C: 3};
    const pts = [];
    for (const r of F) {
      if (!r.lat || r.first == null || r.first > t1) continue;
      const g = UI.gradeAt(r, t1);
      pts.push([projection([r.lon, r.lat]), g, order[g] ?? 0]);
    }
    pts.sort((a, b) => a[2] - b[2]);
    ctx.globalAlpha = .9;
    for (const [[x, y], g] of pts) {
      ctx.fillStyle = UI.gradeColor(g);
      ctx.beginPath(); ctx.arc(x, y, g === "B" || g === "C" ? 1.6 : 1.2, 0, 2 * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ---------- legend ----------
  function drawLegend() {
    const L = d3.select("#legend").html("");
    // blue-to-red bar, centred on this period's average
    const bar = L.append("div").attr("class", "item").append("svg").attr("width", 260).attr("height", 40);
    const lo = color.avg - color.spread, hi = color.avg + color.spread;
    const grad = bar.append("defs").append("linearGradient").attr("id", "lg");
    d3.range(0, 1.0001, .05).forEach(t => grad.append("stop").attr("offset", t).attr("stop-color", color(lo + t * (hi - lo))));
    bar.append("text").attr("x", 2).attr("y", 10).attr("font-size", 10.5).attr("fill", C.muted).text("Color: avg. first-visit score vs. the period average");
    bar.append("rect").attr("x", 2).attr("y", 15).attr("width", 250).attr("height", 9).attr("fill", "url(#lg)").attr("stroke", C.ink).attr("stroke-width", .3);
    bar.append("line").attr("x1", 127).attr("x2", 127).attr("y1", 13).attr("y2", 26).attr("stroke", C.ink).attr("stroke-width", .6);
    [[`≤${fmt1(lo)} cleaner`, 2, "start"], [`${fmt1(color.avg)} avg.`, 127, "middle"], [`${fmt1(hi)}+ worse`, 252, "end"]]
      .forEach(([s, px, a]) => bar.append("text").attr("x", px).attr("y", 37).attr("text-anchor", a).attr("font-size", 10.5).attr("fill", C.ink).text(s));
    // size
    const max = radius.domain()[1];
    const nice = v => v >= 100 ? Math.round(v / 50) * 50 : v >= 20 ? Math.round(v / 10) * 10 : Math.max(1, Math.round(v));
    const vals = [...new Set([nice(max), nice(max / 4)])].filter(v => v > 0);
    const s = L.append("div").attr("class", "item").append("svg").attr("width", 160).attr("height", 2 * R_MAX + 14);
    const by = 2 * R_MAX + 8;
    vals.forEach(v => {
      const r = radius(v);
      s.append("circle").attr("cx", 28).attr("cy", by - r).attr("r", r).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .7);
      s.append("line").attr("x1", 28).attr("x2", 62).attr("y1", by - 2 * r).attr("y2", by - 2 * r).attr("stroke", C.ink).attr("stroke-width", .4).attr("stroke-dasharray", "2,2");
      s.append("text").attr("x", 65).attr("y", by - 2 * r + 4).attr("font-size", 10.5).attr("fill", C.ink).text(fmt(v));
    });
    s.append("text").attr("x", 65).attr("y", by - 2).attr("font-size", 10.5).attr("fill", C.muted).text("restaurants");
    // symbols
    const sym = (draw, text) => { const it = L.append("div").attr("class", "item"); const v = it.append("svg").attr("width", 24).attr("height", 24); draw(v.append("g").attr("transform", "translate(12,12)")); it.append("span").text(text); };
    sym(g => [["A", C.good], ["B", C.mid], ["C", C.bad], ["P", C.pending]].forEach(([k, c], i) => g.append("circle").attr("cx", -8 + i * 5.5).attr("r", 2.3).attr("fill", c)), "Restaurant dots: grade A · B · C · pending");
    sym(g => { g.append("circle").attr("r", 7).attr("fill", color(color.avg - color.spread / 2)).attr("stroke", C.ink).attr("stroke-width", .5); g.append("circle").attr("r", 9.4).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .5); },
      `Double ring: top 20% for share of A grades${isFinite(state.aCut) && state.aCut < .995 ? ` (≥${pct(state.aCut)})` : ""}`);
    sym(g => { g.append("circle").attr("r", 8).attr("fill", color(color.avg + color.spread / 2)).attr("stroke", C.ink).attr("stroke-width", .5); g.append("circle").attr("r", 8).attr("fill", "url(#hatch-l)"); },
      `Hatched: closures ≥1.5× the city rate`);
    sym(g => g.append("circle").attr("r", 7).attr("fill", "#fff").attr("stroke", C.ink).attr("stroke-width", .5), "Hollow circle / white area: too few first visits");
    // legend needs its own copy of the hatch pattern
    L.select("svg").select("defs").append("pattern").attr("id", "hatch-l").attr("patternUnits", "userSpaceOnUse").attr("width", 4.5).attr("height", 4.5).attr("patternTransform", "rotate(45)")
      .append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 4.5).attr("stroke", C.bad).attr("stroke-width", 1.4);
    d3.select("#map-count").text(`${fmt(current.total.n)} restaurants · ${fmt(current.hood.size)} neighborhoods · ${periodLabel()}`);
  }

  // =============== selection ===============
  function select(id) {
    state.selected = id; state.hl = null;
    gCircles.selectAll("g.node").selectAll(".halo,.halo2").attr("opacity", d => d.id === id ? 1 : 0);
    hit.attr("stroke", h => h.id === id ? C.ink : "none").attr("stroke-width", 1.6);
    drawHighlight(); drawTrend(); drawList();
  }

  function drawHighlight() {
    const r = state.hl;
    gHl.selectAll("*").remove();
    if (!r || !r.lat) return;
    const [x, y] = projection([r.lon, r.lat]);
    gHl.append("circle").attr("cx", x).attr("cy", y).attr("r", 9).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", 2.2);
    gHl.append("circle").attr("cx", x).attr("cy", y).attr("r", 3).attr("fill", C.ink);
    gHl.append("text").attr("x", x + 13).attr("y", y + 4).attr("font-size", 11.5).attr("font-weight", 500).attr("fill", C.ink)
      .attr("stroke", "#fff").attr("stroke-width", 3.5).attr("stroke-linejoin", "round").attr("paint-order", "stroke").text(r.name);
  }

  // =============== trend chart ===============
  const TW = 480, TH = 230, tm = {t: 12, r: 14, b: 26, l: 30};
  const tsvg = d3.select("#trend").attr("viewBox", [0, 0, TW, TH]);
  const tx = d3.scalePoint().domain(d3.range(Q.length)).range([tm.l + 6, TW - tm.r]);
  const ty = d3.scaleLinear().range([TH - tm.b, tm.t]);
  function drawTrend() {
    if (!series) return;
    const hoodS = state.selected != null && series.byHood.get(state.selected)
      ? series.byHood.get(state.selected).map(d => d.n >= 3 ? d.s / d.n : null) : null;
    const areaName = state.boro === "All" ? "NYC" : state.boro;
    d3.select("#t-key").html(`<span><i></i>${areaName} average</span>${hoodS ? `<span><i class="solid"></i>${esc(UI.shortName(M.hoodById.get(state.selected).name))}</span>` : ""}`);
    const vals = [...series.area, ...(hoodS || [])].filter(v => v != null);
    const lo = Math.min(12, d3.min(vals) ?? 12), hi = Math.max(22, d3.max(vals) ?? 22);
    ty.domain([Math.floor(lo - 1), Math.ceil(hi + 1)]).nice();
    tsvg.selectAll("*").remove();
    // period band
    if (state.win !== "all") {
      const i1 = state.qi, i0 = state.win === "q" ? i1 : Math.max(0, i1 - 3), step = tx.step();
      tsvg.append("rect").attr("x", tx(i0) - step / 2).attr("width", tx(i1) - tx(i0) + step).attr("y", tm.t - 4).attr("height", TH - tm.b - tm.t + 8).attr("rx", 7).attr("fill", "#EDEDED");
    }
    tsvg.append("g").selectAll("line").data(ty.ticks(5)).join("line").attr("x1", tm.l).attr("x2", TW - tm.r).attr("y1", ty).attr("y2", ty).attr("stroke", C.hair);
    tsvg.append("g").selectAll("text").data(ty.ticks(5)).join("text").attr("x", tm.l - 6).attr("y", d => ty(d) + 3.5).attr("text-anchor", "end").attr("font-size", 10).attr("fill", C.muted).text(d => d);
    if (13.5 > ty.domain()[0]) {
      tsvg.append("line").attr("x1", tm.l).attr("x2", TW - tm.r).attr("y1", ty(13.5)).attr("y2", ty(13.5)).attr("stroke", C.ink).attr("stroke-width", .6).attr("stroke-dasharray", "1,3");
      tsvg.append("text").attr("x", TW - tm.r).attr("y", ty(13.5) - 4).attr("text-anchor", "end").attr("font-size", 9.5).attr("fill", C.muted).text("A cutoff (13)");
    }
    const every = Math.ceil(Q.length / 6);
    tsvg.append("g").selectAll("text").data(Q.filter((q, i) => i % every === 0)).join("text").attr("x", q => tx(q.i)).attr("y", TH - 8).attr("text-anchor", "middle").attr("font-size", 10).attr("fill", C.muted).text(q => q.key);
    const line = d3.line().defined(d => d != null).x((d, i) => tx(i)).y(d => ty(d)).curve(d3.curveMonotoneX);
    tsvg.append("path").attr("d", line(series.area)).attr("fill", "none").attr("stroke", C.muted).attr("stroke-width", 1.8).attr("stroke-dasharray", "4,3");
    if (hoodS) {
      tsvg.append("path").attr("d", line(hoodS)).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", 2.4);
      tsvg.append("g").selectAll("circle").data(hoodS.map((v, i) => [v, i]).filter(d => d[0] != null)).join("circle")
        .attr("cx", d => tx(d[1])).attr("cy", d => ty(d[0])).attr("r", 2.6).attr("fill", C.ink);
    }
    if (state.win !== "all" && series.area[state.qi] != null)
      tsvg.append("circle").attr("cx", tx(state.qi)).attr("cy", ty(series.area[state.qi])).attr("r", 4).attr("fill", "#fff").attr("stroke", C.muted).attr("stroke-width", 1.8);
    // hover + click to choose a quarter
    const hover = tsvg.append("line").attr("y1", tm.t).attr("y2", TH - tm.b).attr("stroke", C.ink).attr("stroke-width", .6).attr("opacity", 0);
    tsvg.append("rect").attr("x", tm.l).attr("y", 0).attr("width", TW - tm.l).attr("height", TH).attr("fill", "transparent").style("cursor", "pointer")
      .on("pointermove", event => {
        const [mx] = d3.pointer(event, tsvg.node()), i = Math.max(0, Math.min(LAST, Math.round((mx - tx(0)) / tx.step())));
        hover.attr("x1", tx(i)).attr("x2", tx(i)).attr("opacity", 1);
        tip.show(event, `<div class="t">${Q[i].key}</div><div>${areaName}: <b>${series.area[i] == null ? "n/a" : fmt1(series.area[i])}</b> <span class="m">(${fmt(series.areaN[i])} first visits)</span></div>
          ${hoodS ? `<div>${esc(UI.shortName(M.hoodById.get(state.selected).name))}: <b>${hoodS[i] == null ? "n/a" : fmt1(hoodS[i])}</b></div>` : ""}<div class="m">Click to show this quarter</div>`);
      })
      .on("pointerleave", () => { hover.attr("opacity", 0); tip.hide(); })
      .on("click", event => { const [mx] = d3.pointer(event, tsvg.node()); stop(); state.win = "q"; setQuarter(Math.round((mx - tx(0)) / tx.step())); });
  }

  // =============== inspection list ===============
  const card = d3.select("#list-card").html(`
    <div class="label">Inspections</div>
    <h3 id="l-title">Click a neighborhood on the map</h3>
    <div class="row"><div class="seg" data-k="scope"><button data-v="period" class="on">This period</button><button data-v="all">All quarters</button></div>
      <div class="seg" data-k="order"><button data-v="worst" class="on">Worst first</button><button data-v="best">Best first</button></div></div>
    <div class="small" id="l-sub" style="margin-top:10px"></div>
    <div class="list" id="l-list"></div>
    <div id="l-route"></div>`);
  card.selectAll(".seg button").on("click", function () {
    const seg = d3.select(this.parentNode); seg.selectAll("button").classed("on", false); d3.select(this).classed("on", true);
    state[this.parentNode.dataset.k] = this.dataset.v; drawList();
  });

  function drawList() {
    const box = d3.select("#l-list"), sub = d3.select("#l-sub"), routeBox = d3.select("#l-route");
    if (state.selected == null) {
      d3.select("#l-title").text("Click a neighborhood on the map");
      sub.text(""); routeBox.html("");
      box.html(`<div class="empty">Select a neighborhood to see each restaurant's inspection score.</div>`);
      return;
    }
    const h = M.hoodById.get(state.selected);
    d3.select("#l-title").text(h.name);
    const [t0, t1] = state.scope === "all" ? [M.START, Infinity] : bounds();
    const rows = [];
    for (const r of F) if (r.hood === state.selected) for (const x of r.insp) if (x.initial && x.t >= t0 && x.t < t1) rows.push({r, x});
    rows.sort((a, b) => state.order === "worst" ? b.x.score - a.x.score : a.x.score - b.x.score);
    const shown = rows.slice(0, 150);
    sub.html(rows.length
      ? `${fmt(rows.length)} first-visit inspection${rows.length === 1 ? "" : "s"} ${state.scope === "all" ? `since ${M.START_YEAR}` : periodWords()} · average score <b>${fmt1(d3.mean(rows, d => d.x.score))}</b>${rows.length > shown.length ? ` · showing the ${state.order} ${shown.length}` : ""}`
      : "");
    box.selectAll("*").remove();
    if (!rows.length) box.html(`<div class="empty">No first-visit inspections here ${state.scope === "all" ? "" : periodWords()} for this selection. Try "All quarters".</div>`);
    box.selectAll(".lrow").data(shown).join("div").attr("class", "lrow").classed("on", d => state.hl === d.r)
      .html(d => `<div><div class="n">${esc(d.r.name)}</div><div class="m">${esc(d.r.cuisine)} · ${UI.date(d.x.date)}${d.r.chain ? " · chain" : ""}</div></div>
        <div class="s">${d.x.score}</div>${UI.badge(UI.gradeOf(d.x.score))}`)
      .on("click", function (event, d) {
        state.hl = state.hl === d.r ? null : d.r;
        box.selectAll(".lrow").classed("on", e => state.hl === e.r);
        drawHighlight();
      });
    routeBox.html(`<button class="btn solid" style="margin-top:14px">Find nearest restaurant from here →</button>`)
      .select("button").on("click", () => { window.showTab && window.showTab("route"); window.Route && window.Route.setStart(h.centroid[0], h.centroid[1], h.name); });
  }

  onFilter();
};
