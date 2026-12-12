// route.js - "nearest restaurant" finder that animates breadth-first search on the real street grid.
//
// How it works
//   1. The user picks a start point (click the map, "use my location", or a neighborhood from the cartogram).
//   2. The street network within RADIUS metres is downloaded from OpenStreetMap (Overpass API) in the browser
//      and turned into a graph: nodes = intersections, edges = the street segments between them.
//   3. Every restaurant nearby is attached to its nearest intersection.
//   4. BFS runs outward from the start intersection one "ring" (one block) at a time. When a ring contains a
//      restaurant that passes the filters, BFS finishes that ring and stops; the cleanest match in it wins.
//   5. The search is replayed as an animation: the BFS tree grows as thin branches, gray "clouds" mark each ring,
//      and the final route is drawn as a double line (optionally compared with the true shortest walk).
window.Route = (function () {
  let M, C, tip, esc, fmt, fmt1;
  const W = 760, H = 640, PAD = 30;
  const RADIUS = 900;                 // metres of street network to download around the start
  const SNAP_MAX = 150;               // a restaurant further than this from any intersection is ignored
  const MAX_DEPTH = 80;               // safety stop (blocks)
  const ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
  const HIGHWAYS = "primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|residential|unclassified|living_street|pedestrian";
  const SPEEDS = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512];   // BFS events drawn per animation frame

  const state = {
    view: "city", start: null, startLabel: "", graph: null, center: null,
    grades: "A", type: "All", cuisine: "All", dijkstra: false,
    run: null, i: 0, playing: false, stepUntil: null, depth: 0, visited: 0, discovered: 0, raf: null
  };
  let svg, over, canvas, ctx, loadingEl, projection, gBase, gStreets, gClouds, gDots, gRoute, gPins, dpr = 1;

  // ---------------- geometry helpers ----------------
  const metres = (a, b) => {          // a, b = [lon, lat]; equirectangular is accurate at city scale
    const k = Math.cos((a[1] + b[1]) / 2 * Math.PI / 180);
    return Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
  };
  const toXY = (c, k) => [c[0] * 111320 * k, c[1] * 110540];

  // ---------------- OpenStreetMap -> graph ----------------
  const cache = new Map();
  async function fetchStreets(lon, lat) {
    const key = lon.toFixed(4) + "," + lat.toFixed(4);
    if (cache.has(key)) return cache.get(key);
    const q = `[out:json][timeout:25];way["highway"~"^(${HIGHWAYS})$"](around:${RADIUS + 150},${lat},${lon});(._;>;);out skel qt;`;
    let lastErr;
    for (const url of ENDPOINTS) {
      try {
        const res = await fetch(url, {method: "POST", body: "data=" + encodeURIComponent(q), headers: {"Content-Type": "application/x-www-form-urlencoded"}});
        if (!res.ok) throw new Error("HTTP " + res.status);
        const json = await res.json();
        cache.set(key, json);
        return json;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("Street data unavailable");
  }

  function buildGraph(osm) {
    const coord = new Map(), ways = [];
    for (const el of osm.elements || []) {
      if (el.type === "node") coord.set(el.id, [el.lon, el.lat]);
      else if (el.type === "way" && el.nodes && el.nodes.length > 1) ways.push(el.nodes);
    }
    // a node is an intersection if 2+ way-ends/way-passes touch it (way endpoints always count)
    const use = new Map();
    for (const w of ways) w.forEach((id, i) => use.set(id, (use.get(id) || 0) + (i === 0 || i === w.length - 1 ? 2 : 1)));
    const adj = new Map(), edges = new Map();
    const ekey = (a, b) => a < b ? a + "|" + b : b + "|" + a;
    const addEdge = seg => {
      const a = seg[0], b = seg[seg.length - 1];
      if (a === b) return;
      const coords = seg.map(id => coord.get(id));
      if (coords.some(c => !c)) return;
      let len = 0; for (let i = 1; i < coords.length; i++) len += metres(coords[i - 1], coords[i]);
      const k = ekey(a, b), old = edges.get(k);
      if (old && old.len <= len) return;
      edges.set(k, {a, b, coords, len});
      if (!adj.has(a)) adj.set(a, new Set()); if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b); adj.get(b).add(a);
    };
    for (const w of ways) {
      let seg = [w[0]];
      for (let i = 1; i < w.length; i++) { seg.push(w[i]); if (use.get(w[i]) >= 2) { addEdge(seg); seg = [w[i]]; } }
      if (seg.length > 1) addEdge(seg);
    }
    // keep only the largest connected piece so the start and the restaurants are always reachable
    const comp = new Map(); let bestId = -1, bestSize = 0, cid = 0;
    for (const s of adj.keys()) {
      if (comp.has(s)) continue;
      const q = [s]; comp.set(s, cid); let size = 0;
      for (let h = 0; h < q.length; h++) { size++; for (const v of adj.get(q[h])) if (!comp.has(v)) { comp.set(v, cid); q.push(v); } }
      if (size > bestSize) { bestSize = size; bestId = cid; }
      cid++;
    }
    for (const [id, c] of comp) if (c !== bestId) adj.delete(id);
    for (const [k, e] of edges) if (!adj.has(e.a) || !adj.has(e.b)) edges.delete(k);
    for (const [id, set] of adj) for (const v of set) if (!adj.has(v)) set.delete(v);
    const nodes = [...adj.keys()];
    return {coord, adj, edges, nodes, ekey};
  }

  // attach restaurants to intersections + find the start intersection
  function prepare(G, center) {
    const k = Math.cos(center[1] * Math.PI / 180);
    const pts = G.nodes.map(id => toXY(G.coord.get(id), k));
    const del = d3.Delaunay.from(pts);
    const nearest = c => { const p = toXY(c, k), i = del.find(p[0], p[1]); return {id: G.nodes[i], dist: Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1])}; };
    const nearby = M.restaurants.filter(r => r.lat && r.lon && metres(center, [r.lon, r.lat]) <= RADIUS);
    const nodeRest = new Map();
    for (const r of nearby) {
      const n = nearest([r.lon, r.lat]);
      if (n.dist > SNAP_MAX) continue;
      r._node = n.id;
      if (!nodeRest.has(n.id)) nodeRest.set(n.id, []);
      nodeRest.get(n.id).push(r);
    }
    Object.assign(G, {nearest, nearby: nearby.filter(r => r._node != null), nodeRest});
  }

  // ---------------- the algorithms ----------------
  const gradeRank = g => ({A: 0, B: 1, C: 2})[g] ?? 3;
  function matches(r) {
    const okGrade = state.grades === "A" ? r.grade === "A" : state.grades === "AB" ? r.grade === "A" || r.grade === "B" : true;
    return okGrade && (state.type === "All" || (state.type === "Chain") === r.chain) && (state.cuisine === "All" || r.cuisine === state.cuisine);
  }

  function bfs(G, start) {
    const depth = new Map([[start, 0]]), parent = new Map(), queue = [start], events = [], found = [];
    let head = 0, foundDepth = Infinity;
    while (head < queue.length) {
      const u = queue[head++], du = depth.get(u);
      if (du > foundDepth) break;                         // the ring that contained a match is finished
      events.push({t: "visit", u, d: du});
      for (const r of G.nodeRest.get(u) || []) if (matches(r)) { found.push({r, node: u, d: du}); foundDepth = du; }
      if (foundDepth < Infinity || du >= MAX_DEPTH) continue;   // no need to expand past the answer's ring
      for (const v of G.adj.get(u)) if (!depth.has(v)) {
        depth.set(v, du + 1); parent.set(v, u); queue.push(v);
        events.push({t: "discover", u, v, d: du + 1});
      }
    }
    found.sort((a, b) => (a.r.latestScore ?? 99) - (b.r.latestScore ?? 99) || gradeRank(a.r.grade) - gradeRank(b.r.grade) || a.r.name.localeCompare(b.r.name));
    const best = found[0] || null;
    const path = [];
    if (best) for (let n = best.node; n != null; n = parent.get(n)) path.unshift(n);
    return {events, found, best, path, visited: events.filter(e => e.t === "visit").length};
  }

  function dijkstra(G, start, target) {        // true shortest walk by street length (for comparison)
    const dist = new Map([[start, 0]]), prev = new Map(), heap = [[0, start]], done = new Set();
    const push = x => { heap.push(x); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [du, u] = pop();
      if (done.has(u)) continue; done.add(u);
      if (u === target) break;
      for (const v of G.adj.get(u)) {
        const nd = du + G.edges.get(G.ekey(u, v)).len;
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); push([nd, v]); }
      }
    }
    const path = []; for (let n = target; n != null; n = prev.get(n)) path.unshift(n);
    return path[0] === start ? path : null;
  }

  const pathCoords = (G, path) => {
    const out = [];
    for (let i = 1; i < path.length; i++) {
      const e = G.edges.get(G.ekey(path[i - 1], path[i]));
      const cs = e.a === path[i - 1] ? e.coords : [...e.coords].reverse();
      out.push(...(i === 1 ? cs : cs.slice(1)));
    }
    return out.length ? out : [G.coord.get(path[0])];
  };
  const pathLength = (G, path) => d3.sum(d3.pairs(path), ([a, b]) => G.edges.get(G.ekey(a, b)).len);

  // ---------------- layout ----------------
  function init(model) {
    M = model; ({C, tip, esc, fmt, fmt1} = UI);
    const side = d3.select("#route-side").html(`
      <div class="eyebrow">02 · Route finder</div>
      <h2>The nearest clean plate, found block by block</h2>
      <p class="lede">Pick a starting point. Breadth-first search spreads out from the nearest intersection one block at a time and stops at the first ring that holds a restaurant matching your filters, so the answer is the fewest blocks away.</p>
      <div class="block"><div class="label">1 · Start</div>
        <div class="row" style="margin-top:6px"><button class="link" id="r-loc">Use my location</button><span class="small">or click the map</span></div>
        <div class="small" id="r-start" style="margin-top:6px"></div>
        <button class="link" id="r-city" style="margin-top:6px;display:none;font-weight:500">← Back to the whole city</button></div>
      <div class="block"><div class="label">2 · Looking for</div>
        <select id="r-cuisine"><option value="All">Any cuisine</option>${M.cuisines.map(c => `<option>${esc(c)}</option>`).join("")}</select>
        <div class="seg" data-k="grades"><button data-v="A" class="on">A grade only</button><button data-v="AB">A or B</button><button data-v="any">Any grade</button></div>
        <div class="seg" data-k="type"><button data-v="All" class="on">Chains + independents</button><button data-v="Independent">Independent</button><button data-v="Chain">Chains</button></div></div>
      <div class="block"><div class="label">3 · Search</div>
        <div style="margin-top:6px"><button class="btn solid" id="r-go" disabled>Find nearest</button><button class="btn" id="r-play" disabled>Pause</button><button class="btn" id="r-step" disabled>Next ring</button><button class="btn" id="r-reset" disabled>Reset</button></div>
        <div class="row" style="margin-top:6px"><span class="small">Speed</span><input type="range" id="r-speed" min="1" max="10" value="5"></div>
        <label class="check"><input type="checkbox" id="r-dij"> Also draw the shortest walk (Dijkstra, by street length) to the same restaurant</label></div>
      <div class="block counters">
        <div><div class="label">Visited</div><div class="value num" id="c-vis">0</div></div>
        <div><div class="label">In queue</div><div class="value num" id="c-q">0</div></div>
        <div><div class="label">Ring</div><div class="value num" id="c-d">0</div></div></div>
      <div class="block result" id="r-result"><div class="small">The result appears here.</div></div>
      <p class="note">BFS counts blocks (intersections crossed), not metres, so its route has the fewest blocks but is not always the shortest walk. Streets © OpenStreetMap contributors, loaded live from the Overpass API.</p>`);

    const fig = d3.select("#route-map");
    const stack = fig.append("div").attr("class", "stack");
    svg = stack.append("svg").attr("class", "map").attr("viewBox", [0, 0, W, H]);
    canvas = stack.append("canvas").node();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx = canvas.getContext("2d");
    over = stack.append("svg").attr("class", "map over").attr("viewBox", [0, 0, W, H]).style("cursor", "crosshair");
    loadingEl = stack.append("div").attr("class", "loading").node();

    const defs = svg.append("defs");
    defs.append("filter").attr("id", "cloud-blur").attr("x", "-20%").attr("y", "-20%").attr("width", "140%").attr("height", "140%")
      .append("feGaussianBlur").attr("stdDeviation", 5);
    defs.append("clipPath").attr("id", "route-clip").append("rect").attr("x", PAD).attr("y", PAD).attr("width", W - 2 * PAD).attr("height", H - 2 * PAD);
    svg.append("rect").attr("width", W).attr("height", H).attr("fill", C.paper);
    gBase = svg.append("g");
    const clip = svg.append("g").attr("clip-path", "url(#route-clip)");
    gStreets = clip.append("g"); gClouds = clip.append("g").attr("filter", "url(#cloud-blur)");
    const oclip = over.append("g").attr("clip-path", "url(#route-clip)");
    gRoute = oclip.append("g"); gDots = oclip.append("g"); gPins = over.append("g").attr("pointer-events", "none");

    over.on("click", event => {
      const [x, y] = d3.pointer(event, over.node());
      if (x < PAD || x > W - PAD || y < PAD || y > H - PAD) return;
      const [lon, lat] = projection.invert([x, y]);
      setStart(lon, lat, "Point on the map");
    });

    // controls
    side.select("#r-loc").on("click", useLocation);
    side.select("#r-city").on("click", cityView);
    side.select("#r-cuisine").on("change", function () { state.cuisine = this.value; filtersChanged(); });
    side.selectAll(".seg").each(function () {
      const seg = d3.select(this), k = this.dataset.k;
      seg.selectAll("button").on("click", function () {
        seg.selectAll("button").classed("on", false); d3.select(this).classed("on", true);
        state[k] = this.dataset.v; filtersChanged();
      });
    });
    side.select("#r-go").on("click", run);
    side.select("#r-play").on("click", () => state.playing ? pause() : play());
    side.select("#r-step").on("click", () => { if (!state.run) return; state.stepUntil = state.depth; play(); });
    side.select("#r-reset").on("click", () => { clearRun(); drawDots(); });
    side.select("#r-dij").on("change", function () { state.dijkstra = this.checked; if (state.run && state.i >= state.run.events.length) finish(); });

    cityView();
  }

  // ---------------- views ----------------
  function frameGrid(step, fmtTick) {
    gBase.selectAll("*").remove();
    const [[lonA, latB], [lonB, latA]] = [projection.invert([PAD, H - PAD]), projection.invert([W - PAD, PAD])];
    const lons = d3.range(Math.ceil(lonA / step) * step, lonB, step), lats = d3.range(Math.ceil(latB / step) * step, latA, step);
    const g = gBase.append("g");
    g.selectAll(".x").data(lons).join("line").attr("x1", d => projection([d, latA])[0]).attr("x2", d => projection([d, latA])[0]).attr("y1", PAD).attr("y2", H - PAD);
    g.selectAll(".y").data(lats).join("line").attr("y1", d => projection([lonA, d])[1]).attr("y2", d => projection([lonA, d])[1]).attr("x1", PAD).attr("x2", W - PAD);
    g.selectAll("line").attr("stroke", C.hair).attr("stroke-width", .6);
    const t = gBase.append("g").attr("class", "grid-ticks").attr("font-size", 8.5).attr("fill", C.muted);
    t.selectAll(".tx").data(lons).join("text").attr("x", d => projection([d, latA])[0]).attr("y", PAD - 7).attr("text-anchor", "middle").text(d => fmtTick(Math.abs(d)) + "°W");
    t.selectAll(".ty").data(lats).join("text").attr("x", PAD + 4).attr("y", d => projection([lonA, d])[1] - 3).attr("text-anchor", "start").attr("stroke", C.paper).attr("stroke-width", 2.5).attr("paint-order", "stroke").text(d => fmtTick(d) + "°N");
    return g;
  }
  function frameRect() {
    gBase.append("rect").attr("x", PAD).attr("y", PAD).attr("width", W - 2 * PAD).attr("height", H - 2 * PAD).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .8);
  }

  function cityView() {
    clearRun(); state.view = "city"; state.graph = null; state.start = null; state.center = null; state.startNode = null;
    projection = d3.geoMercator().fitExtent([[PAD + 6, PAD + 6], [W - PAD - 6, H - PAD - 6]], {type: "FeatureCollection", features: M.hoods});
    frameGrid(.05, d => d.toFixed(2));
    gBase.append("g").selectAll("path").data(M.hoods).join("path").attr("d", d3.geoPath(projection))
      .attr("fill", d => d.residential ? C.base : C.base_2).attr("stroke", "#fff").attr("stroke-width", .5);
    frameRect(); gBase.select(".grid-ticks").raise();
    gBase.append("text").attr("x", W / 2).attr("y", H - PAD - 14).attr("text-anchor", "middle").attr("font-size", 11).attr("font-weight", 600)
      .attr("letter-spacing", ".1em").attr("fill", C.ink).text("CLICK ANYWHERE IN NYC TO SET A STARTING POINT");
    gStreets.selectAll("*").remove(); gDots.selectAll("*").remove(); gPins.selectAll("*").remove();
    d3.select("#r-start").text("No starting point yet.");
    d3.select("#r-city").style("display", "none");
    d3.select("#r-go").attr("disabled", true);
  }

  async function setStart(lon, lat, label) {
    const inNYC = lon > -74.27 && lon < -73.68 && lat > 40.49 && lat < 40.93;
    if (!inNYC) { d3.select("#r-start").text("That point is outside New York City."); return; }
    clearRun();
    state.start = [lon, lat]; state.startLabel = label;
    // reuse the loaded streets if the new start is well inside them
    if (state.graph && state.center && metres(state.center, state.start) < RADIUS * .6) { placeStart(); return; }
    loading(true, "Loading streets from OpenStreetMap…");
    try {
      const osm = await fetchStreets(lon, lat);
      const G = buildGraph(osm);
      if (G.nodes.length < 5) throw new Error("No streets found here");
      state.center = [lon, lat]; prepare(G, state.center); state.graph = G;
      localView(); placeStart();
    } catch (e) {
      d3.select("#r-start").html(`Couldn't load street data (${esc(e.message)}). The free Overpass service may be busy; try again in a minute.`);
    } finally { loading(false); }
  }

  function localView() {
    state.view = "local";
    const G = state.graph;
    const circle = d3.geoCircle().center(state.center).radius(RADIUS / 111320 * 1.02)();
    projection = d3.geoMercator().fitExtent([[PAD + 4, PAD + 4], [W - PAD - 4, H - PAD - 4]], circle);
    frameGrid(.005, d => d.toFixed(3));
    const p = d3.geoPath(projection);
    gBase.append("g").selectAll("path").data(M.hoods.filter(h => d3.geoDistance(h.centroid, state.center) < .002)).join("path").attr("d", p)
      .attr("fill", d => d.residential ? C.base : C.base_2).attr("stroke", "#fff").attr("stroke-width", 1.2).attr("clip-path", "url(#route-clip)");
    gBase.append("path").attr("d", p(circle)).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", .6).attr("stroke-dasharray", "2,3");
    frameRect(); gBase.select(".grid-ticks").raise();
    const line = d3.line(c => projection(c)[0], c => projection(c)[1]);
    gStreets.selectAll("*").remove();
    gStreets.append("path").attr("d", [...G.edges.values()].map(e => line(e.coords)).join(""))
      .attr("fill", "none").attr("stroke", C.street).attr("stroke-width", 1.1).attr("stroke-linecap", "round");
    // scale bar
    const s = gBase.append("g").attr("transform", `translate(${W - PAD - 120},${H - PAD - 16})`);
    const px = projection([state.center[0] + 200 / (111320 * Math.cos(state.center[1] * Math.PI / 180)), state.center[1]])[0] - projection(state.center)[0];
    s.append("rect").attr("x", -8).attr("y", -14).attr("width", px + 50).attr("height", 22).attr("fill", C.paper).attr("opacity", .85);
    s.append("path").attr("d", `M0,-4V0H${px}V-4`).attr("fill", "none").attr("stroke", C.ink);
    s.append("text").attr("x", px + 6).attr("y", 0).attr("font-size", 9).attr("fill", C.ink).text("200 m");
    drawDots();
    d3.select("#r-city").style("display", null);
  }

  function placeStart() {
    const G = state.graph;
    state.startNode = G.nearest(state.start).id;
    d3.select("#r-start").html(`<b>${esc(state.startLabel)}</b> · ${fmt(G.nearby.length)} restaurants and ${fmt(G.nodes.length)} intersections loaded within ${RADIUS} m. Click the map to move the start.`);
    d3.select("#r-go").attr("disabled", null);
    drawPins();
    drawDots();
  }

  function drawPins(dest) {
    gPins.selectAll("*").remove();
    if (!state.start || state.view !== "local") return;
    const [x, y] = projection(state.graph.coord.get(state.startNode));
    const s = gPins.append("g").attr("transform", `translate(${x},${y})`);
    s.append("circle").attr("r", 15).attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", 1.6);
    s.append("circle").attr("r", 9).attr("fill", C.paper).attr("stroke", C.ink).attr("stroke-width", 1.2);
    s.append("circle").attr("r", 4).attr("fill", C.ink);
    label(x, y, "START", state.startLabel === "Point on the map" ? "You are here" : state.startLabel, "good", -1);
    if (dest) {
      const [dx, dy] = projection(state.graph.coord.get(dest.node));
      const d = gPins.append("g").attr("transform", `translate(${dx},${dy})`);
      d.append("circle").attr("r", 13).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", 2.4);
      d.append("circle").attr("r", 7).attr("fill", UI.gradeColor(dest.r.grade)).attr("stroke", C.ink).attr("stroke-width", .8);
      label(dx, dy, `NEAREST · GRADE ${UI.gradeLabel(dest.r.grade).toUpperCase()} · SCORE ${dest.r.latestScore ?? "n/a"}`, dest.r.name, dest.r.grade === "A" ? "good" : "bad", 1);
    }
  }

  function label(x, y, l1, l2, kind, side) {
    const g = gPins.append("g");
    const t1 = g.append("text").attr("font-size", 8).attr("font-weight", 700).attr("letter-spacing", ".1em").attr("fill", kind === "good" ? C.good : C.bad).text(l1);
    const t2 = g.append("text").attr("font-size", 11).attr("font-weight", 500).attr("fill", C.ink).text(l2.length > 34 ? l2.slice(0, 33) + "…" : l2);
    const w = Math.max(t1.node().getComputedTextLength(), t2.node().getComputedTextLength()) + 14, h = 31;
    let tx = side > 0 ? x + 34 : x - 34 - w, ty = y - 48;
    if (tx < PAD + 4) tx = x + 34; if (tx + w > W - PAD - 4) tx = x - 34 - w;
    ty = Math.max(PAD + 4, Math.min(H - PAD - h - 4, ty));
    g.insert("rect", "text").attr("x", tx).attr("y", ty).attr("width", w).attr("height", h).attr("fill", kind === "good" ? C.tag_good : C.tag_bad).attr("stroke", C.ink).attr("stroke-width", .6);
    t1.attr("x", tx + 7).attr("y", ty + 12); t2.attr("x", tx + 7).attr("y", ty + 25);
    const ex = tx < x ? tx + w : tx;
    g.insert("line", "rect").attr("x1", x).attr("y1", y).attr("x2", ex).attr("y2", ty + h / 2).attr("stroke", C.ink).attr("stroke-width", .7);
  }

  function drawDots() {
    if (state.view !== "local" || !state.graph) return;
    const rs = state.graph.nearby.slice().sort((a, b) => matches(a) - matches(b));
    gDots.selectAll("circle").data(rs, r => r.camis).join("circle")
      .attr("cx", r => projection([r.lon, r.lat])[0]).attr("cy", r => projection([r.lon, r.lat])[1])
      .attr("r", r => matches(r) ? 2.4 : 1.4)
      .attr("fill", r => matches(r) ? UI.gradeColor(r.grade) : C.muted).attr("fill-opacity", r => matches(r) ? .8 : .3)
      .attr("stroke", r => matches(r) ? C.ink : "none").attr("stroke-width", .4)
      .on("pointermove", (event, r) => tip.show(event, `<div class="t">${esc(r.name)}</div><div class="m">${esc(r.cuisine)} · ${esc(r.address)}</div>
          <div style="margin-top:4px">${UI.badge(r.grade)} ${r.grade && "ABC".includes(r.grade) ? "Grade " + r.grade : UI.gradeLabel(r.grade)} · latest score <b>${r.latestScore ?? "n/a"}</b></div>
          ${r.lastDate ? `<div class="m">Last inspected ${UI.date(r.lastDate)}</div>` : ""}${matches(r) ? "" : `<div class="m">Doesn't match your filters</div>`}`))
      .on("pointerleave", tip.hide).on("click", e => e.stopPropagation());
    const n = rs.filter(matches).length;
    d3.select("#r-result").html(state.run ? d3.select("#r-result").html() : `<div class="small">${fmt(n)} restaurant${n === 1 ? "" : "s"} nearby match your filters (colored dots).</div>`);
  }

  function filtersChanged() { clearRun(); drawDots(); }

  async function useLocation() {
    if (!navigator.geolocation) { d3.select("#r-start").text("Your browser can't share its location."); return; }
    d3.select("#r-start").text("Asking for your location…");
    navigator.geolocation.getCurrentPosition(
      p => setStart(p.coords.longitude, p.coords.latitude, "Your location"),
      () => d3.select("#r-start").text("Location unavailable. Click the map instead."),
      {enableHighAccuracy: true, timeout: 10000});
  }

  function loading(on, text) { loadingEl.style.display = on ? "block" : "none"; if (text) loadingEl.textContent = text; }

  // ---------------- run + animation ----------------
  function clearRun() {
    pause(); state.run = null; state.i = 0; state.depth = 0; state.visited = 0; state.discovered = 0; state.stepUntil = null;
    if (ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); canvas.style.opacity = 1; }
    if (gClouds) { gClouds.selectAll("*").remove(); gRoute.selectAll("*").remove(); }
    if (gPins && state.graph && state.startNode != null) drawPins();
    d3.select("#r-play").attr("disabled", true).text("Pause"); d3.select("#r-step").attr("disabled", true); d3.select("#r-reset").attr("disabled", true);
    counters();
  }

  function run() {
    if (!state.graph || state.startNode == null) return;
    clearRun();
    state.run = bfs(state.graph, state.startNode);
    state.discoveredPts = [state.graph.coord.get(state.startNode)];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    d3.select("#r-reset").attr("disabled", null); d3.select("#r-step").attr("disabled", null);
    d3.select("#r-result").html(`<div class="small">Searching…</div>`);
    play();
  }
  function play() { if (!state.run || state.i >= state.run.events.length) return; state.playing = true; d3.select("#r-play").attr("disabled", null).text("Pause"); state.raf = requestAnimationFrame(frame); }
  function pause() { state.playing = false; if (state.raf) cancelAnimationFrame(state.raf); state.raf = null; if (state.run && state.i < state.run.events.length) d3.select("#r-play").text("Play"); }

  function frame() {
    const R = state.run, per = SPEEDS[+d3.select("#r-speed").property("value") - 1];
    for (let k = 0; k < per && state.i < R.events.length; k++) {
      const e = R.events[state.i];
      if (e.t === "visit" && state.stepUntil != null && e.d > state.stepUntil) { state.stepUntil = null; counters(); pause(); return; }
      apply(e); state.i++;
    }
    counters();
    if (state.i >= R.events.length) { finish(); return; }
    if (state.playing) state.raf = requestAnimationFrame(frame);
  }

  function apply(e) {
    const G = state.graph;
    if (e.t === "discover") {
      const a = projection(G.coord.get(e.u)), b = projection(G.coord.get(e.v));
      ctx.strokeStyle = C.ink; ctx.globalAlpha = .55; ctx.lineWidth = .8;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      ctx.globalAlpha = 1; ctx.strokeStyle = C.mid; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(b[0], b[1], 2.6, 0, 2 * Math.PI); ctx.stroke();
      state.discovered++; state.discoveredPts.push(G.coord.get(e.v));
    } else {
      if (e.d > state.depth) { state.depth = e.d; cloud(); }
      const p = projection(G.coord.get(e.u));
      ctx.globalAlpha = 1; ctx.fillStyle = C.paper; ctx.strokeStyle = C.ink; ctx.lineWidth = .8;
      ctx.beginPath(); ctx.arc(p[0], p[1], 2.8, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
      state.visited++;
    }
  }

  // soft gray cloud around everything reached so far; stacking them darkens the centre like the Baikal map
  function cloud() {
    const pts = state.discoveredPts.map(c => projection(c));
    if (pts.length < 3) return;
    const hull = d3.polygonHull(pts);
    if (!hull) return;
    const [cx, cy] = d3.polygonCentroid(hull);
    const grown = hull.map(([x, y]) => { const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1; return [x + dx / l * 10, y + dy / l * 10]; });
    gClouds.append("path").attr("d", d3.line().curve(d3.curveCatmullRomClosed.alpha(.5))(grown))
      .attr("fill", "#7d7871").attr("fill-opacity", 0).transition().duration(400).attr("fill-opacity", .09);
  }

  function counters() {
    d3.select("#c-vis").text(fmt(state.visited));
    d3.select("#c-q").text(fmt(Math.max(0, state.run ? 1 + state.discovered - state.visited : 0)));
    d3.select("#c-d").text(state.depth);
  }

  function finish() {
    pause();
    const R = state.run, G = state.graph;
    d3.select("#r-play").attr("disabled", true); d3.select("#r-step").attr("disabled", true);
    gRoute.selectAll("*").remove();
    if (!R.best) {
      canvas.style.opacity = .5; drawPins();
      d3.select("#r-result").html(`<div class="label">No match</div><p class="small">BFS reached every street within ${RADIUS} m (${fmt(R.visited)} intersections) without finding a restaurant that matches. Try loosening a filter or moving the start.</p>`);
      return;
    }
    canvas.style.opacity = .3;
    const line = d3.line(c => projection(c)[0], c => projection(c)[1]);
    const bfsLen = pathLength(G, R.path), blocks = R.path.length - 1;
    // double line = principal route (Central Place Theory style)
    const d = line(pathCoords(G, R.path));
    gRoute.append("path").attr("d", d).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", 5.5).attr("stroke-linejoin", "round").attr("stroke-linecap", "round");
    gRoute.append("path").attr("d", d).attr("fill", "none").attr("stroke", C.paper).attr("stroke-width", 2).attr("stroke-linejoin", "round").attr("stroke-linecap", "round");
    let dij = null;
    if (state.dijkstra) {
      const p = dijkstra(G, state.startNode, R.best.node);
      if (p) {
        dij = {path: p, len: pathLength(G, p), same: p.join() === R.path.join()};
        gRoute.append("path").attr("d", line(pathCoords(G, p))).attr("fill", "none").attr("stroke", C.halo).attr("stroke-width", 2.2).attr("stroke-dasharray", "6,4").attr("stroke-linecap", "round");
      }
    }
    // other matches in the same ring
    gRoute.selectAll("circle.alt").data(R.found.slice(1)).join("circle").attr("class", "alt")
      .attr("cx", f => projection(G.coord.get(f.node))[0]).attr("cy", f => projection(G.coord.get(f.node))[1])
      .attr("r", 7).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", 1);
    drawPins(R.best);

    const r = R.best.r;
    d3.select("#r-result").html(`<div class="label">Nearest match · ring ${blocks}</div>
      <div class="name">${esc(r.name)}</div>
      <div class="row small">${UI.badge(r.grade)} <span>${esc(r.cuisine)}${r.chain ? " · chain" : ""}</span></div>
      <dl>
        <dt>Address</dt><dd>${esc(r.address)}${r.zip ? ", " + r.zip : ""}</dd>
        <dt>Latest score</dt><dd class="num">${r.latestScore ?? "n/a"}${r.lastDate ? ` · ${UI.date(r.lastDate)}` : ""}</dd>
        <dt>BFS route</dt><dd class="num">${blocks} block${blocks === 1 ? "" : "s"} · ${fmt(Math.round(bfsLen))} m</dd>
        ${dij ? `<dt>Shortest walk</dt><dd class="num">${dij.path.length - 1} blocks · ${fmt(Math.round(dij.len))} m <span style="color:${C.halo}">(dashed${dij.same ? ", same route as BFS" : ""})</span></dd>` : ""}
        <dt>Searched</dt><dd class="num">${fmt(R.visited)} intersections</dd>
      </dl>
      ${R.found.length > 1 ? `<p class="small">${R.found.length - 1} other match${R.found.length > 2 ? "es" : ""} in the same ring (open circles); this one has the lowest latest score.</p>` : ""}
      <p class="small">Restaurant ID (CAMIS) ${esc(r.camis)} · <a href="https://www.nyc.gov/site/doh/services/restaurant-grades.page" target="_blank" rel="noopener">How NYC grades restaurants ↗</a></p>`);
  }

  return {init, setStart: (lon, lat, label) => { if (M) setStart(lon, lat, label); }, _debug: {buildGraph, bfs, state}};
})();
