// data.js - loads the data files ONCE and builds the shared model used by both tabs.
//   window.NYC : Promise<model>  (restaurants with their inspection histories, neighborhoods, boroughs, quarters)
//   window.UI  : shared helpers (colors, tooltip, formatting)
(function () {
  const START_YEAR = 2022;           // inspections counted from Jan 1 of this year
  const FIRST_QUARTER = [2022, 4];   // first quarter on the time slider (earlier quarters have very few inspections)
  const CHAIN_MIN = 5;               // a name with 5+ NYC locations counts as a chain
  const INITIAL = "Cycle Inspection / Initial Inspection";

  window.NYC = Promise.all([
    d3.csv("data/inspections.csv", d3.autoType),
    d3.json("data/neighborhoods.geojson"),
    d3.json("data/boroughs.geojson")
  ]).then(([raw, geo, boros]) => new Promise(res => setTimeout(() => res(build(raw, geo, boros)), 0)));

  const parse = d3.timeParse("%m/%d/%Y");
  const toDate = v => v instanceof Date ? v : parse(String(v ?? "").slice(0, 10));
  const okDate = d => d instanceof Date && !isNaN(d) && d.getFullYear() >= 2000;
  const clean = s => String(s ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const title = s => String(s ?? "").toLowerCase().replace(/(^|[\s\-\/(&.'])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/\s+/g, " ").trim();
  const fixPoly = rings => d3.geoArea({type: "Polygon", coordinates: rings}) > 2 * Math.PI ? rings.map(r => [...r].reverse()) : rings;
  const fixFeature = f => {
    const multi = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    return {multi, feature: {type: "Feature", properties: {}, geometry: {type: "MultiPolygon", coordinates: multi.map(fixPoly)}}};
  };

  function build(raw, geo, boros) {
    // ----- neighborhoods (2020 NTAs) -----
    const hoods = geo.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).map((f, i) => {
      const p = f.properties || {}, {multi, feature} = fixFeature(f);
      const outer = multi.flatMap(poly => poly[0]);
      return Object.assign(feature, {
        id: i, name: String(p.ntaname ?? ""), boro: String(p.boroname ?? ""),
        residential: String(p.ntatype ?? "0") === "0",   // 0 = residential; others are parks, airports, cemeteries...
        centroid: d3.geoCentroid(feature), multi,
        x0: d3.min(outer, c => c[0]), x1: d3.max(outer, c => c[0]), y0: d3.min(outer, c => c[1]), y1: d3.max(outer, c => c[1])
      });
    });
    const hoodById = new Map(hoods.map(h => [h.id, h]));
    const boroughs = boros.features.map(f => Object.assign(fixFeature(f).feature, {name: f.properties.boroname}));
    const locate = (lon, lat) => {
      for (const h of hoods) {
        if (lon < h.x0 || lon > h.x1 || lat < h.y0 || lat > h.y1) continue;
        for (const poly of h.multi) if (d3.polygonContains(poly[0], [lon, lat]) && !poly.slice(1).some(hole => d3.polygonContains(hole, [lon, lat]))) return h.id;
      }
      return null;
    };

    // ----- one record per restaurant, with its full inspection and grade history -----
    const locCount = d3.rollup(raw, v => new Set(v.map(d => d.CAMIS)).size, d => clean(d.DBA));
    const restaurants = [];
    for (const [camis, rows] of d3.group(raw, d => d.CAMIS)) {
      const d0 = rows[0];
      const withLoc = rows.find(r => +r.Latitude && +r.Longitude);
      const lat = withLoc ? +withLoc.Latitude : null, lon = withLoc ? +withLoc.Longitude : null;
      const all = rows.map(r => ({
        date: toDate(r["INSPECTION DATE"]), type: String(r["INSPECTION TYPE"] ?? ""),
        score: r.SCORE == null || r.SCORE === "" ? null : +r.SCORE,
        grade: r.GRADE ? String(r.GRADE) : null, gdate: r["GRADE DATE"] ? toDate(r["GRADE DATE"]) : null
      })).filter(x => okDate(x.date)).sort((a, b) => a.date - b.date);
      const insp = all.map(x => ({t: +x.date, date: x.date, score: x.score, initial: x.type === INITIAL && x.score != null, reopen: /Reopening/i.test(x.type)}));
      // grade history: when each posted grade (or pending status) took effect
      const grades = all.filter(x => ["A", "B", "C", "Z", "P"].includes(x.grade))
        .map(x => ({t: +(x.gdate && okDate(x.gdate) ? x.gdate : x.date), g: x.grade})).sort((a, b) => a.t - b.t);
      const scored = all.filter(x => x.score != null);
      const hood = lat && lon ? locate(lon, lat) : null;
      restaurants.push({
        camis, name: title(d0.DBA),
        address: title([d0.BUILDING, d0.STREET].filter(x => x != null && String(x).trim() && String(x) !== "N/A").join(" ")),
        zip: d0.ZIPCODE ?? "", cuisine: String(d0["CUISINE DESCRIPTION"] ?? "").trim() || "Other",
        lat, lon, hood, boro: hood != null ? hoodById.get(hood).boro : null,
        chain: locCount.get(clean(d0.DBA)) >= CHAIN_MIN,
        insp, grades,
        first: insp.length ? insp[0].t : null,
        latestScore: scored.length ? scored[scored.length - 1].score : null,
        lastDate: all.length ? all[all.length - 1].date : null,
        grade: grades.length ? grades[grades.length - 1].g : null
      });
    }

    // ----- quarters for the time slider -----
    const last = d3.max(restaurants, r => r.lastDate);
    const quarters = [];
    for (let y = FIRST_QUARTER[0], q = FIRST_QUARTER[1]; ; ) {
      const start = new Date(y, (q - 1) * 3, 1), end = new Date(y, q * 3, 1);
      if (start > last) break;
      quarters.push({key: `${y} Q${q}`, start: +start, end: +end, i: quarters.length});
      if (++q > 4) { q = 1; y++; }
    }
    const cuisines = d3.rollups(restaurants.filter(r => r.hood != null), v => v.length, r => r.cuisine).sort((a, b) => b[1] - a[1]).map(d => d[0]);
    return {START_YEAR, START: +new Date(START_YEAR, 0, 1), hoods, hoodById, boroughs, restaurants, quarters, cuisines, lastDate: last};
  }

  // ---------- shared UI helpers ----------
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const C = {};
  ["paper", "paper-2", "ink", "muted", "hair", "base", "base-2", "nta-line", "boro-line", "street", "good", "mid", "bad", "pending", "neutral", "halo", "tag-good", "tag-bad"]
    .forEach(k => Object.defineProperty(C, k.replace(/-/g, "_"), {get: () => css("--" + k)}));

  const tipEl = document.createElement("div");
  tipEl.className = "tip";
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tipEl));
  const tip = {
    show(event, html) {
      tipEl.innerHTML = html; tipEl.style.opacity = 1;
      const pad = 14, w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      let x = event.clientX + pad, y = event.clientY + pad;
      if (x + w > innerWidth - 8) x = event.clientX - w - pad;
      if (y + h > innerHeight - 8) y = event.clientY - h - pad;
      tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
    },
    hide() { tipEl.style.opacity = 0; }
  };

  window.UI = {
    C, tip, title,
    esc: s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]),
    fmt: d3.format(","), fmt1: d3.format(".1f"), pct: d3.format(".0%"),
    date: d3.timeFormat("%b %-d, %Y"),
    gradeOf: s => s == null ? null : s < 14 ? "A" : s < 28 ? "B" : "C",
    gradeColor: g => ({A: C.good, B: C.mid, C: C.bad})[g] || C.pending,
    gradeLabel: g => ({A: "A", B: "B", C: "C", Z: "Pending", P: "Pending"})[g] || "Not graded",
    // black-and-white letter badge for the interface
    badge: g => `<span class="badge ${["A", "B", "C"].includes(g) ? g : ""}">${["A", "B", "C"].includes(g) ? g : "–"}</span>`,
    shortName: n => String(n).split("-")[0].replace(/\s*\(.*\)/, "").trim(),
    // blue -> gray -> red, centred on the average for the current period:
    // blue = cleaner than average, red = more violations. spread = how far from average the scale reaches.
    scoreColor(avg, spread) {
      const interp = d3.piecewise(d3.interpolateLab, [C.good, C.neutral, C.bad]);
      const f = v => v == null ? C.base : interp((Math.max(-1, Math.min(1, (v - avg) / spread)) + 1) / 2);
      f.avg = avg; f.spread = spread; return f;
    },
    // grade in effect at time t
    gradeAt(r, t) { let g = null; for (const x of r.grades) { if (x.t > t) break; g = x.g; } return g; }
  };
})();
