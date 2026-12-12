// data.js - loads the two data files ONCE and builds the shared model that every view uses.
//   window.NYC_FILES : Promise<[raw rows, neighborhoods GeoJSON]>  (also used by app.js, the timeline)
//   window.NYC       : Promise<model>  (restaurants, neighborhoods, citywide stats)
//   window.UI        : shared helpers (colors, tooltip, formatting, per-neighborhood stats)
(function () {
  const START_YEAR = 2022;           // inspections counted from Jan 1 of this year
  const CHAIN_MIN = 5;               // same rule as the timeline: 5+ NYC locations under one name = chain
  const INITIAL = "Cycle Inspection / Initial Inspection";

  const files = Promise.all([
    d3.csv("data/inspections.csv", d3.autoType),
    d3.json("data/neighborhoods.geojson")
  ]);
  window.NYC_FILES = files;
  window.NYC = files.then(([raw, geo]) => new Promise(res => setTimeout(() => res(build(raw, geo)), 0)));

  // ---------- helpers ----------
  const parse = d3.timeParse("%m/%d/%Y");
  const toDate = v => v instanceof Date ? v : parse(String(v ?? "").slice(0, 10));
  const okDate = d => d instanceof Date && !isNaN(d) && d.getFullYear() >= 2000;
  const clean = s => String(s ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  const title = s => String(s ?? "").toLowerCase().replace(/(^|[\s\-\/(&.'])([a-z])/g, (m, p, c) => p + c.toUpperCase()).replace(/\s+/g, " ").trim();

  function build(raw, geo) {
    // Neighborhoods (2020 NTAs). Fix ring winding so d3-geo fills the inside, not the whole globe.
    const fixPoly = rings => d3.geoArea({type: "Polygon", coordinates: rings}) > 2 * Math.PI ? rings.map(r => [...r].reverse()) : rings;
    const hoods = geo.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).map((f, i) => {
      const p = f.properties || {};
      const multi = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      const outer = multi.flatMap(poly => poly[0]);
      const feature = {type: "Feature", id: i, properties: {}, geometry: {type: "MultiPolygon", coordinates: multi.map(fixPoly)}};
      return Object.assign(feature, {
        name: String(p.ntaname ?? p.NTAName ?? ""), boro: String(p.boroname ?? p.BoroName ?? ""),
        residential: String(p.ntatype ?? "0") === "0",   // 0 = residential; others are parks, airports, cemeteries...
        centroid: d3.geoCentroid(feature), multi,
        x0: d3.min(outer, c => c[0]), x1: d3.max(outer, c => c[0]), y0: d3.min(outer, c => c[1]), y1: d3.max(outer, c => c[1])
      });
    });
    const hoodById = new Map(hoods.map(h => [h.id, h]));
    const locate = (lon, lat) => {
      for (const h of hoods) {
        if (lon < h.x0 || lon > h.x1 || lat < h.y0 || lat > h.y1) continue;
        for (const poly of h.multi) if (d3.polygonContains(poly[0], [lon, lat]) && !poly.slice(1).some(hole => d3.polygonContains(hole, [lon, lat]))) return h.id;
      }
      return null;
    };

    // One record per restaurant (CAMIS)
    const locCount = d3.rollup(raw, v => new Set(v.map(d => d.CAMIS)).size, d => clean(d.DBA));
    let inspections = 0;
    const restaurants = [];
    for (const [camis, rows] of d3.group(raw, d => d.CAMIS)) {
      const d0 = rows[0];
      const withLoc = rows.find(r => +r.Latitude && +r.Longitude);
      const lat = withLoc ? +withLoc.Latitude : null, lon = withLoc ? +withLoc.Longitude : null;
      const insp = rows.map(r => ({
        date: toDate(r["INSPECTION DATE"]), type: String(r["INSPECTION TYPE"] ?? ""),
        score: r.SCORE == null || r.SCORE === "" ? null : +r.SCORE,
        grade: r.GRADE ? String(r.GRADE) : null, gdate: r["GRADE DATE"] ? toDate(r["GRADE DATE"]) : null
      })).filter(x => okDate(x.date)).sort((a, b) => a.date - b.date);
      const recent = insp.filter(x => x.date.getFullYear() >= START_YEAR);
      inspections += recent.length;
      const scored = insp.filter(x => x.score != null);
      const graded = insp.filter(x => ["A", "B", "C", "Z", "P", "N"].includes(x.grade))
        .sort((a, b) => (a.gdate && okDate(a.gdate) ? a.gdate : a.date) - (b.gdate && okDate(b.gdate) ? b.gdate : b.date));
      const hood = lat && lon ? locate(lon, lat) : null;
      restaurants.push({
        camis, name: title(d0.DBA), rawName: String(d0.DBA ?? ""),
        address: title([d0.BUILDING, d0.STREET].filter(x => x != null && String(x).trim() && String(x) !== "N/A").join(" ")),
        zip: d0.ZIPCODE ?? "", cuisine: String(d0["CUISINE DESCRIPTION"] ?? "").trim() || "Other",
        lat, lon, hood, boro: hood != null ? hoodById.get(hood).boro : null,
        chain: locCount.get(clean(d0.DBA)) >= CHAIN_MIN,
        initial: recent.filter(x => x.type === INITIAL && x.score != null).map(x => x.score),
        latestScore: scored.length ? scored[scored.length - 1].score : null,
        lastDate: insp.length ? insp[insp.length - 1].date : null,
        grade: graded.length ? graded[graded.length - 1].grade : null,   // current posted grade (A/B/C) or pending (Z/P/N)
        closed: recent.some(x => /Reopening/i.test(x.type))            // a reopening inspection means DOHMH closed it
      });
    }
    restaurants.forEach(r => { if (r.grade === "N") r.grade = null; });

    const allInitial = restaurants.flatMap(r => r.initial);
    const lettered = restaurants.filter(r => ["A", "B", "C"].includes(r.grade));
    const cuisines = d3.rollups(restaurants.filter(r => r.hood != null), v => v.length, r => r.cuisine).sort((a, b) => b[1] - a[1]).map(d => d[0]);
    return {
      START_YEAR, hoods, hoodById, restaurants, cuisines,
      stats: {
        inspections, restaurants: restaurants.filter(r => r.lastDate && r.lastDate.getFullYear() >= START_YEAR).length,
        initialCount: allInitial.length, avgInitial: d3.mean(allInitial),
        pctA: lettered.length ? lettered.filter(r => r.grade === "A").length / lettered.length : null,
        lastDate: d3.max(restaurants, r => r.lastDate)
      }
    };
  }

  // ---------- shared UI helpers ----------
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const C = {};
  ["paper", "paper-2", "ink", "muted", "hair", "base", "base-2", "street", "good", "mid", "bad", "pending", "neutral", "halo", "tag-good", "tag-bad"]
    .forEach(k => Object.defineProperty(C, k.replace("-", "_"), {get: () => css("--" + k)}));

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
    badge: g => `<span class="badge" style="background:${({A: C.good, B: C.mid, C: C.bad})[g] || C.pending}">${["A", "B", "C"].includes(g) ? g : "?"}</span>`,
    shortName: n => String(n).split("-")[0].replace(/\s*\(.*\)/, "").trim(),
    // diverging teal -> cream -> red, centred on the citywide average initial score
    scoreScale(avg, spread = 7) {
      return d3.scaleDiverging(d3.piecewise(d3.interpolateLab, [C.good, C.neutral, C.bad])).domain([avg - spread, avg, avg + spread]).clamp(true);
    },
    // Per-neighborhood stats for any subset of restaurants
    hoodStats(rests) {
      const m = new Map();
      for (const r of rests) {
        if (r.hood == null) continue;
        let s = m.get(r.hood);
        if (!s) m.set(r.hood, s = {hood: r.hood, n: 0, initN: 0, initSum: 0, lettered: 0, a: 0, closed: 0});
        s.n++; s.initN += r.initial.length; s.initSum += d3.sum(r.initial);
        if (["A", "B", "C"].includes(r.grade)) { s.lettered++; if (r.grade === "A") s.a++; }
        if (r.closed) s.closed++;
      }
      for (const s of m.values()) { s.avg = s.initN ? s.initSum / s.initN : null; s.pctA = s.lettered ? s.a / s.lettered : null; s.closedRate = s.n ? s.closed / s.n : 0; }
      return m;
    },
    // Best / worst neighborhood: lowest / highest average initial score, residential NTAs only, enough inspections
    rankHoods(stats, hoodById, minInit = 30) {
      const ok = [...stats.values()].filter(s => s.initN >= minInit && s.avg != null && hoodById.get(s.hood).residential).sort((a, b) => a.avg - b.avg);
      return {best: ok[0] || null, worst: ok[ok.length - 1] || null, n: ok.length};
    }
  };
})();
