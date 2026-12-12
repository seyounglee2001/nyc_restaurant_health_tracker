// NYC restaurant inspections dashboard (D3.js)
// Loads two files from the data folder, then draws the dashboard into <div id="app">.
(async () => {
const app = document.getElementById("app");
const status = document.getElementById("status");
let raw, neighborhoods;
try {
// Reuse the files js/data.js already downloaded (falls back to loading them if data.js isn't on the page)
[raw, neighborhoods] = await (window.NYC_FILES || Promise.all([
d3.csv("data/inspections.csv", d3.autoType),
d3.json("data/neighborhoods.geojson")
]));
} catch (err) {
status.innerHTML = "Could not load the data files. Check that <b>data/inspections.csv</b> and <b>data/neighborhoods.geojson</b> are in the repository.<br><small>" + String(err) + "</small>";
return;
}
status.textContent = "Building the dashboard...";
await new Promise(r => setTimeout(r, 30));
const display = el => { status.remove(); app.replaceChildren(el); };

display((() => {
// Green/coral from your reference image, on white
// Palette matches css/style.css (teal = clean, amber = B, red = more violations, on cream paper)
const C = {bg: "#F4EFE6", card: "#FBF8F2", ink: "#1A1A1A", muted: "#8A847C", line: "#D8D2C8", soft: "#EDE7DC", green: "#2F7F86", coral: "#D2473C", amber: "#E8A33D", mid: "#EFE6D2", empty: "#E6E0D5", pending: "#A8A39C"};
const GRADE_COLOR = {A: C.green, B: C.amber, C: C.coral, Z: C.pending, P: C.pending};
const START_YEAR = 2022;  // timeline starts here
const DUR = 1000, STEP_MS = 1500; // animation: color fade length and time per quarter (ms)
const MIN_N = 5; // a neighborhood needs at least this many inspections in a quarter to be colored
const parseDate = d3.timeParse("%m/%d/%Y");
const toDate = v => v instanceof Date ? v : parseDate(String(v).slice(0, 10)) || new Date(v);
const okDate = d => d instanceof Date && !isNaN(d) && d.getFullYear() >= 2000;
const fmtDate = d3.timeFormat("%b %-d, %Y");
const prop = (f, keys) => { for (const k of keys) if (f.properties && f.properties[k] != null) return String(f.properties[k]); return ""; };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);
const gradeOf = s => s < 14 ? "A" : s < 28 ? "B" : "C";
const qKey = d => `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
const qEnd = k => { const [y, q] = k.split(" Q").map(Number); return new Date(y, q * 3, 1); };
const title = s => String(s ?? "").toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());

// 1. Neighborhoods (all five boroughs)
const fixPoly = rings => d3.geoArea({type: "Polygon", coordinates: rings}) > 2 * Math.PI ? rings.map(r => [...r].reverse()) : rings;
const hoods = neighborhoods.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).map((f, i) => {
const multi = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
const outer = multi.flatMap(p => p[0]);
return {type: "Feature", id: i, properties: {name: prop(f, ["ntaname", "NTAName", "nta_name", "ntaname2020"]), boro: prop(f, ["boroname", "BoroName", "boro_name"])},
geometry: {type: "MultiPolygon", coordinates: multi.map(fixPoly)},
multi, x0: d3.min(outer, c => c[0]), x1: d3.max(outer, c => c[0]), y0: d3.min(outer, c => c[1]), y1: d3.max(outer, c => c[1])};
});
const hoodById = new Map(hoods.map(h => [h.id, h]));
const locate = (lon, lat) => {
for (const h of hoods) {
if (lon < h.x0 || lon > h.x1 || lat < h.y0 || lat > h.y1) continue;
for (const poly of h.multi) if (d3.polygonContains(poly[0], [lon, lat]) && !poly.slice(1).some(hole => d3.polygonContains(hole, [lon, lat]))) return h.id;
}
return null;
};

// 2. One record per restaurant: address, cuisine, location, grade history and initial inspection scores
const clean = s => String(s ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
const locCount = d3.rollup(raw, v => new Set(v.map(d => d.CAMIS)).size, d => clean(d.DBA));
const restaurants = d3.rollups(raw, v => {
const d = v[0], lat = +d.Latitude, lon = +d.Longitude;
const visits = d3.groups(v, r => String(r["INSPECTION DATE"])).map(([k, rows]) => ({date: toDate(k), rows})).filter(x => okDate(x.date)).sort((a, b) => a.date - b.date);
const grades = d3.groups(v.filter(r => ["A", "B", "C", "Z", "P"].includes(r.GRADE) && r["GRADE DATE"]), r => String(r["GRADE DATE"]))
.map(([k, rows]) => ({date: toDate(k), g: rows[0].GRADE})).filter(x => okDate(x.date)).sort((a, b) => a.date - b.date);
const initial = visits.filter(x => x.rows[0]["INSPECTION TYPE"] === "Cycle Inspection / Initial Inspection" && x.rows[0].SCORE != null && x.rows[0].SCORE !== "").map(x => ({date: x.date, score: +x.rows[0].SCORE}));
return {
camis: d.CAMIS, name: String(d.DBA ?? "").trim(),
address: [d.BUILDING, d.STREET].filter(x => x != null && String(x).trim() !== "").join(" ").replace(/\s+/g, " ").trim(),
zip: d.ZIPCODE ?? "", cuisine: String(d["CUISINE DESCRIPTION"] ?? "").trim() || "Other",
lat, lon, hood: lat && lon ? locate(lon, lat) : null,
type: locCount.get(clean(d.DBA)) >= 5 ? "Chain" : "Independent",
grades, initial
};
}, d => d.CAMIS).map(([, r]) => r).filter(r => r.hood != null);
const restById = new Map(restaurants.map(r => [r.camis, r]));
const all = restaurants.flatMap(r => r.initial.filter(i => i.date.getFullYear() >= START_YEAR).map(i => ({camis: r.camis, name: r.name, address: r.address, cuisine: r.cuisine, date: i.date, q: qKey(i.date), score: i.score, hood: r.hood, type: r.type})));
const counts = d3.rollup(all, v => v.length, d => d.q);
const typical = d3.median([...counts.values()]) || 0;
const firstDate = d3.rollup(all, v => d3.min(v, d => d.date), d => d.q);
const periods = [...counts.keys()].filter(q => counts.get(q) >= typical * 0.15).sort((a, b) => firstDate.get(a) - firstDate.get(b));
const gradeAt = (r, end) => { let g = null; for (const x of r.grades) { if (x.date < end) g = x.g; else break; } return g; };
const cuisines = d3.rollups(restaurants, v => v.length, r => r.cuisine).sort((a, b) => b[1] - a[1]);

// 3. Styles + layout
const uid = "mh" + Math.random().toString(36).slice(2, 8);
const root = document.createElement("div");
root.className = uid;
root.innerHTML = `
<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
.${uid}{font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:13px;color:${C.ink};background:${C.bg};border-radius:22px;padding:26px;max-width:1120px;position:relative;box-sizing:border-box}
.${uid} *{box-sizing:border-box}
.${uid} h2{font-size:24px;font-weight:700;letter-spacing:-.02em;margin:0}
.${uid} .sub{color:${C.muted};margin-top:4px;font-size:14px}
.${uid} .bar{display:flex;flex-wrap:wrap;align-items:center;gap:12px;background:${C.soft};border-radius:16px;padding:10px 14px;margin:18px 0 14px}
.${uid} .btn{font:600 13px Inter,system-ui,sans-serif;border:0;border-radius:999px;padding:8px 18px;cursor:pointer;transition:transform .1s,opacity .2s}
.${uid} .btn:active{transform:scale(.97)}
.${uid} .play{background:${C.green};color:#fff;min-width:86px}
.${uid} .ghost{background:#fff;border:1px solid ${C.line};color:${C.ink}}
.${uid} .seg{display:inline-flex;background:#e9e9e9;border-radius:999px;padding:3px;gap:2px}
.${uid} .seg button{border:0;background:transparent;font:500 12px Inter,system-ui,sans-serif;padding:6px 12px;border-radius:999px;cursor:pointer;color:${C.muted}}
.${uid} .seg button.on{background:#fff;color:${C.ink};box-shadow:0 1px 3px rgba(0,0,0,.12)}
.${uid} .pickSel{font:500 12px Inter,system-ui,sans-serif;border:1px solid ${C.line};background:#fff;border-radius:999px;padding:7px 12px;color:${C.ink};cursor:pointer;max-width:220px}
.${uid} input[type=range]{flex:1;min-width:160px;accent-color:${C.green};cursor:pointer}
.${uid} .when{font-weight:700;font-size:16px;min-width:74px;text-align:right}
.${uid} .grid{display:grid;grid-template-columns:minmax(300px,1fr) minmax(320px,1fr);gap:16px;align-items:start}
@media (max-width:780px){.${uid} .grid{grid-template-columns:1fr}}
.${uid} .card{background:${C.card};border:1px solid ${C.line};border-radius:18px;padding:16px}
.${uid} .stack > .card + .card{margin-top:16px}
.${uid} .label{font-size:11px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:${C.muted}}
.${uid} .big{font-size:30px;font-weight:700;letter-spacing:-.02em;line-height:1.1}
.${uid} .caption{display:flex;flex-wrap:wrap;gap:22px;margin-bottom:14px}
.${uid} .caption > div{min-width:150px}
.${uid} .delta{font-size:12px;font-weight:600;margin-left:6px}
.${uid} .mapwrap{position:relative}
.${uid} .mapwrap canvas{position:absolute;left:0;top:0;pointer-events:none}
.${uid} .list{max-height:300px;overflow:auto;margin-top:10px}
.${uid} .row{display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;padding:8px 2px;border-bottom:1px solid ${C.line};cursor:pointer}
.${uid} .row:hover{background:#fafafa}
.${uid} .row.on{background:#f1f1f1;box-shadow:inset 3px 0 0 ${C.ink}}
.${uid} .row:last-child{border-bottom:0}
.${uid} .rname{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${uid} .rdate{color:${C.muted};font-size:12px}
.${uid} .score{font-variant-numeric:tabular-nums;font-weight:600;min-width:26px;text-align:right}
.${uid} .badge{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:8px;font-weight:700;font-size:12px;color:#fff;flex:none}
.${uid} .empty{color:${C.muted};padding:18px 0;text-align:center}
.${uid} .tip{position:absolute;pointer-events:none;display:none;background:#fff;border:1px solid ${C.line};border-radius:12px;padding:9px 12px;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:5;max-width:260px;line-height:1.5}
.${uid} .legend{display:flex;align-items:center;gap:8px;color:${C.muted};font-size:12px;margin-top:10px;flex-wrap:wrap}
.${uid} .ramp{width:90px;height:9px;border-radius:99px;background:linear-gradient(90deg,${C.green},${C.mid},${C.coral})}
.${uid} .sw{display:inline-block;width:12px;height:12px;border-radius:4px;vertical-align:middle}
.${uid} .gd{display:inline-block;width:8px;height:8px;border-radius:50%;vertical-align:middle;margin-right:3px}
.${uid} .note{color:${C.muted};font-size:12px;margin-top:14px;line-height:1.5}
.${uid} svg text{font-family:inherit}
</style>
<h2>NYC restaurant inspections over time</h2>
<div class="sub">Neighborhoods are colored by average initial inspection score; each dot is a restaurant colored by its letter grade at that point in time. ${START_YEAR} onward. Lower scores are better (0-13 = A, 14-27 = B, 28+ = C).</div>
<div class="bar">
<button class="btn play" data-k="play">&#9654; Play</button>
<input type="range" data-k="step" min="0" max="${Math.max(0, periods.length - 1)}" step="any" value="0">
<span class="when" data-k="when"></span>
<div class="seg" data-k="boro"><button data-v="All" class="on">All boroughs</button><button data-v="Manhattan">Manhattan</button><button data-v="Brooklyn">Brooklyn</button><button data-v="Queens">Queens</button><button data-v="Bronx">Bronx</button><button data-v="Staten Island">Staten Island</button></div>
<div class="seg" data-k="type"><button data-v="All" class="on">All</button><button data-v="Independent">Independent</button><button data-v="Chain">Chains</button></div>
<select class="pickSel" data-k="cuisine"><option value="All">Any cuisine</option>${cuisines.map(([c, n]) => `<option value="${esc(c)}">${esc(c)} (${n})</option>`).join("")}</select>
<div class="seg" data-k="dots"><button data-v="on" class="on">Dots on</button><button data-v="off">Dots off</button></div>
<button class="btn ghost" data-k="clear">Clear filters</button>
</div>
<div class="caption" data-k="caption"></div>
<div class="grid">
<div class="stack">
<div class="card"><div class="mapwrap"><svg data-k="map"></svg><canvas data-k="dotsCanvas"></canvas></div>
<div class="legend"><span>Neighborhood:</span><span>Better</span><span class="ramp"></span><span>Worse</span><span style="margin-left:4px"><span class="sw" style="background:${C.empty};border:1px solid ${C.line}"></span> Few inspections</span></div>
<div class="legend" data-k="dotLegend"><span>Restaurant grade:</span><span><span class="gd" style="background:${C.green}"></span>A</span><span><span class="gd" style="background:${C.amber}"></span>B</span><span><span class="gd" style="background:${C.coral}"></span>C</span><span><span class="gd" style="background:${C.pending}"></span>Pending</span><span data-k="dotCount"></span></div>
</div>
</div>
<div class="stack">
<div class="card"><div class="label">Trend</div><div data-k="lineLegend" style="margin:6px 0 2px;color:${C.muted};font-size:12px"></div><svg data-k="line"></svg></div>
<div class="card">
<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
<div><div class="label">Inspections</div><div data-k="listTitle" style="font-weight:700;font-size:16px;margin-top:2px">Click a neighborhood on the map</div><div data-k="listSub" class="rdate"></div></div>
<div style="display:flex;gap:8px;flex-wrap:wrap">
<div class="seg" data-k="scope"><button data-v="q" class="on">This quarter</button><button data-v="all">All quarters</button></div>
<div class="seg" data-k="sort"><button data-v="worst" class="on">Worst first</button><button data-v="best">Best first</button></div>
</div>
</div>
<div class="list" data-k="list"><div class="empty">Select a neighborhood to see each restaurant's inspection score.</div></div>
</div>
</div>
</div>
<div class="note">Neighborhoods: NYC 2020 Neighborhood Tabulation Areas. Neighborhood colors use all cuisines and only initial inspections from ${START_YEAR} on; neighborhoods with fewer than ${MIN_N} inspections in a quarter are blank. Dots show the letter grade each restaurant held at the end of the selected quarter ("Pending" = Grade Pending). Clicking a dot or a row in the list circles that restaurant on the map.</div>
<div class="tip" data-k="tip"></div>`;
const $ = k => root.querySelector(`[data-k="${k}"]`);
const tip = $("tip");
const showTip = (event, html) => {
const box = root.getBoundingClientRect();
tip.innerHTML = html; tip.style.display = "block";
let left = event.clientX - box.left + 16; if (left > box.width - 270) left -= 290;
tip.style.left = left + "px"; tip.style.top = (event.clientY - box.top + 16) + "px";
};
const hideTip = () => { tip.style.display = "none"; };
const badge = g => `<span class="badge" style="background:${GRADE_COLOR[g] || C.pending}">${g === "Z" || g === "P" ? "?" : g}</span>`;

// 4. State
const state = {boro: "All", type: "All", cuisine: "All", dots: "on", current: 0, selected: null, hovered: null, scope: "q", sort: "worst", pinned: null, hoverDot: null};
let timer = null, S = null, lastCur = null, lastBandX = null;
const MW = 500, LW = 600, LH = 210, lm = {t: 14, r: 16, b: 28, l: 40};
const matches = r => (state.type === "All" || r.type === state.type) && (state.cuisine === "All" || r.cuisine === state.cuisine);

function compute() {
const shownIds = new Set(hoods.filter(h => state.boro === "All" || h.properties.boro === state.boro).map(h => h.id));
const recs = all.filter(d => shownIds.has(d.hood) && (state.type === "All" || d.type === state.type));
const inRange = recs.filter(d => periods.includes(d.q));
const overall = d3.mean(inRange, d => d.score);
const byQ = d3.group(inRange, d => d.q);
const area = periods.map(q => byQ.has(q) ? d3.mean(byQ.get(q), d => d.score) : null);
const cells = new Map(periods.map(q => [q, new Map(d3.rollups(byQ.get(q) || [], v => ({n: v.length, value: v.length >= MIN_N ? d3.mean(v, d => d.score) : null}), d => d.hood))]));
const vals = [...cells.values()].flatMap(m => [...m.values()]).filter(c => c.value != null).map(c => c.value);
const spread = d3.quantile(vals.map(v => Math.abs(v - overall)), 0.95) || 1;
const interp = d3.piecewise(d3.interpolateLab, [C.green, C.mid, C.coral]);
const color = v => v == null ? C.empty : interp((Math.max(-1, Math.min(1, (v - overall) / spread)) + 1) / 2);
const series = id => periods.map(q => { const c = cells.get(q).get(id); return c && c.value != null ? c.value : null; });
S = {recs, area, cells, color, series, shownIds, shown: hoods.filter(h => shownIds.has(h.id)), areaName: state.boro === "All" ? "NYC" : state.boro};
if (state.selected != null && !shownIds.has(state.selected)) state.selected = null;
}

// ---------- Map: neighborhoods (SVG) + restaurant dots (canvas) ----------
let path = null, projection = null, shapes = null, rings = null, vb = [0, 0, 1, 1], dotPts = [], delaunay = null;
const svgEl = $("map"), canvas = $("dotsCanvas");
const map = d3.select(svgEl).attr("width", "100%").style("height", "auto").style("display", "block");
function drawMap() {
const fc = {type: "FeatureCollection", features: S.shown};
projection = d3.geoMercator().fitWidth(MW - 16, fc);
path = d3.geoPath(projection);
const [[x0, y0], [x1, y1]] = path.bounds(fc);
vb = [x0 - 8, y0 - 8, x1 - x0 + 16, y1 - y0 + 16];
map.attr("viewBox", vb.join(" "));
map.selectAll("*").remove();
shapes = map.append("g").selectAll("path").data(S.shown).join("path").attr("d", path)
.attr("stroke", "#fff").attr("stroke-width", .8).attr("stroke-linejoin", "round").style("cursor", "pointer");
map.append("path").datum(fc).attr("d", path).attr("fill", "none").attr("stroke", C.ink).attr("stroke-opacity", .55).attr("stroke-width", 1).attr("pointer-events", "none");
rings = map.append("g").attr("pointer-events", "none");
for (const r of restaurants) r.xy = S.shownIds.has(r.hood) && r.lat && r.lon ? projection([r.lon, r.lat]) : null;
}
const pxPerUnit = () => { const w = svgEl.getBoundingClientRect().width; return w ? w / vb[2] : 0; };
function drawDots() {
const k = pxPerUnit(), dpr = window.devicePixelRatio || 1;
const end = qEnd(periods[state.current]);
dotPts = state.dots === "on" ? restaurants.filter(r => r.xy && matches(r)).map(r => ({r, g: gradeAt(r, end)})).filter(d => d.g) : [];
delaunay = dotPts.length ? d3.Delaunay.from(dotPts, d => d.r.xy[0], d => d.r.xy[1]) : null;
const A = dotPts.filter(d => d.g === "A").length;
$("dotCount").textContent = state.dots === "on" ? `- ${d3.format(",")(dotPts.length)} restaurants shown, ${dotPts.length ? Math.round(A / dotPts.length * 100) : 0}% A` : "";
if (!k) return;
const w = vb[2] * k, h = vb[3] * k;
canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
canvas.style.width = w + "px"; canvas.style.height = h + "px";
const ctx = canvas.getContext && canvas.getContext("2d");
if (!ctx) return;
ctx.setTransform(dpr * k, 0, 0, dpr * k, -vb[0] * dpr * k, -vb[1] * dpr * k);
ctx.clearRect(vb[0], vb[1], vb[2], vb[3]);
const r = Math.max(1.4, Math.min(3, dotPts.length > 8000 ? 1.6 : dotPts.length > 2000 ? 2.2 : 3)) / k;
const order = ["A", "Z", "P", "B", "C"]; // draw worse grades on top
for (const g of order) {
ctx.fillStyle = GRADE_COLOR[g]; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = .6 / k;
ctx.beginPath();
for (const d of dotPts) if (d.g === g) { ctx.moveTo(d.r.xy[0] + r, d.r.xy[1]); ctx.arc(d.r.xy[0], d.r.xy[1], r, 0, 2 * Math.PI); }
ctx.fill(); ctx.stroke();
}
}
if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => drawDots()).observe(svgEl);
const nearestDot = (mx, my) => {
if (!delaunay) return null;
const i = delaunay.find(mx, my), d = dotPts[i], k = pxPerUnit() || 1;
return d && Math.hypot(d.r.xy[0] - mx, d.r.xy[1] - my) * k < 4.5 ? d : null;
};
map.on("pointermove", event => {
const [mx, my] = d3.pointer(event, svgEl);
const dot = nearestDot(mx, my);
if (dot) {
state.hoverDot = dot.r.camis; state.hovered = null;
showTip(event, `<div style="font-weight:700">${esc(dot.r.name)}</div><div style="color:${C.muted}">${esc(dot.r.address)} - ${esc(dot.r.cuisine)}</div><div style="margin-top:4px"><span class="badge" style="background:${GRADE_COLOR[dot.g]};width:20px;height:20px;font-size:11px;vertical-align:middle">${dot.g === "Z" || dot.g === "P" ? "?" : dot.g}</span> ${dot.g === "Z" || dot.g === "P" ? "Grade pending" : "Grade " + dot.g} at end of ${periods[state.current]}</div>${(() => { const c = S.cells.get(periods[state.current]).get(dot.r.hood); return `<div style="color:${C.muted};font-size:12px;margin-top:4px;border-top:1px solid ${C.line};padding-top:4px">${esc(hoodById.get(dot.r.hood).properties.name)}: neighborhood avg. ${c && c.value != null ? c.value.toFixed(1) : "n/a"}</div>`; })()}<div style="color:${C.muted};font-size:12px">Click for details</div>`);
} else {
state.hoverDot = null;
const h = event.target && event.target.__data__;
if (h && h.type === "Feature" && hoodById.has(h.id) && event.target.parentNode !== rings.node()) { state.hovered = h.id; showTip(event, hoodTip(h.id)); }
else { state.hovered = null; hideTip(); }
}
drawLine(); drawRings();
});
map.on("pointerleave", () => { state.hovered = null; state.hoverDot = null; hideTip(); drawLine(); drawRings(); });
map.on("click", event => {
const [mx, my] = d3.pointer(event, svgEl);
const dot = nearestDot(mx, my);
if (dot) { if (state.selected !== dot.r.hood) { state.selected = dot.r.hood; drawLine(); drawList(); } pin(dot.r.camis); return; }
const h = event.target && event.target.__data__;
if (h && h.type === "Feature" && hoodById.has(h.id)) { state.selected = state.selected === h.id ? null : h.id; drawLine(); drawRings(); drawList(); }
});

function hoodTip(id) {
const q = periods[state.current], c = S.cells.get(q).get(id);
const prev = state.current > 0 ? S.cells.get(periods[state.current - 1]).get(id) : null;
let html = `<div style="font-weight:700">${esc(hoodById.get(id).properties.name)}</div><div style="color:${C.muted}">${esc(hoodById.get(id).properties.boro)} - ${q}</div>`;
if (!c || c.value == null) return html + `<div>${c ? c.n : 0} inspection${c && c.n === 1 ? "" : "s"} - too few to color</div>`;
html += `<div>Average score <b>${c.value.toFixed(1)}</b> (${gradeOf(c.value)} range)</div><div style="color:${C.muted}">${c.n} inspections</div>`;
if (prev && prev.value != null) { const ch = c.value - prev.value; html += `<div style="color:${ch <= 0 ? C.green : C.coral};font-weight:600">${ch <= 0 ? "&#9660;" : "&#9650;"} ${Math.abs(ch).toFixed(1)} vs. ${periods[state.current - 1]}</div>`; }
return html + `<div style="color:${C.muted};font-size:12px;margin-top:2px">Click to see its restaurants</div>`;
}

function drawRings() {
const ids = [...new Set([state.selected, state.hovered].filter(v => v != null))];
rings.selectAll("path").data(ids, d => d).join("path").attr("d", id => path(hoodById.get(id))).attr("fill", "none")
.attr("stroke", C.ink).attr("stroke-width", id => id === state.selected ? 3 : 1.8);
const k = pxPerUnit() || 1;
const dots = [state.pinned, state.hoverDot].filter(v => v != null).map(id => restById.get(id)).filter(r => r && r.xy);
rings.selectAll("circle").data(dots, r => r.camis).join("circle").attr("cx", r => r.xy[0]).attr("cy", r => r.xy[1])
.attr("r", r => (r.camis === state.pinned ? 7 : 5) / k).attr("fill", "none").attr("stroke", C.ink).attr("stroke-width", r => (r.camis === state.pinned ? 2.2 : 1.5) / k);
}

// ---------- Trend chart ----------
function drawLine() {
const lines = [{name: S.areaName + " average", values: S.area, color: C.muted, width: 2, dash: "5 4"}];
if (state.selected != null) lines.push({name: hoodById.get(state.selected).properties.name, values: S.series(state.selected), color: C.ink, width: 2.5, dash: null, dots: true});
if (state.hovered != null && state.hovered !== state.selected) lines.push({name: hoodById.get(state.hovered).properties.name, values: S.series(state.hovered), color: C.ink, width: 1.5, dash: "2 3", opacity: .6});
const x = d3.scalePoint().domain(periods).range([lm.l, LW - lm.r]).padding(.4);
const vals = lines.flatMap(l => l.values).filter(v => v != null);
const [lo, hi] = d3.extent(vals);
const y = d3.scaleLinear().domain([Math.max(0, lo - Math.max(1, (hi - lo) * .15)), hi + Math.max(1, (hi - lo) * .15)]).nice().range([LH - lm.b, lm.t]);
const svg = d3.select($("line")).attr("viewBox", `0 0 ${LW} ${LH}`).attr("width", "100%").style("height", "auto").style("display", "block");
svg.selectAll("*").remove();
const every = Math.ceil(periods.length / 7);
svg.append("g").attr("transform", `translate(0,${LH - lm.b})`).attr("color", C.muted).attr("font-size", 11)
.call(d3.axisBottom(x).tickValues(periods.filter((p, i) => i % every === 0)).tickSize(0).tickPadding(10)).call(g => g.select(".domain").remove());
svg.append("g").attr("transform", `translate(${lm.l},0)`).attr("color", C.muted).attr("font-size", 11)
.call(d3.axisLeft(y).ticks(5).tickSize(-(LW - lm.l - lm.r)).tickPadding(8)).call(g => g.select(".domain").remove()).call(g => g.selectAll(".tick line").attr("stroke", C.line));
if (13.5 > y.domain()[0] && 13.5 < y.domain()[1]) {
svg.append("line").attr("x1", lm.l).attr("x2", LW - lm.r).attr("y1", y(13.5)).attr("y2", y(13.5)).attr("stroke", C.green).attr("stroke-opacity", .6).attr("stroke-dasharray", "2 4");
svg.append("text").attr("x", LW - lm.r).attr("y", y(13.5) - 5).attr("text-anchor", "end").attr("fill", C.green).attr("font-size", 11).attr("font-weight", 600).attr("stroke", "#fff").attr("stroke-width", 4).attr("paint-order", "stroke").text("A grade cutoff");
}
const bandX = x(periods[state.current]) - 12;
const band = svg.append("rect").attr("x", timer && lastBandX != null ? lastBandX : bandX).attr("y", lm.t).attr("width", 24).attr("height", LH - lm.t - lm.b).attr("rx", 8).attr("fill", C.line).attr("opacity", .8);
if (timer && lastBandX != null && lastBandX !== bandX) band.transition().duration(DUR).ease(d3.easeCubicInOut).attr("x", bandX);
lastBandX = bandX;
const gen = d3.line().defined(v => v != null).x((v, i) => x(periods[i])).y(v => y(v)).curve(d3.curveMonotoneX);
for (const l of lines) {
svg.append("path").attr("d", gen(l.values)).attr("fill", "none").attr("stroke", l.color).attr("stroke-width", l.width).attr("stroke-dasharray", l.dash).attr("stroke-opacity", l.opacity || 1).attr("stroke-linecap", "round");
if (l.dots) svg.append("g").selectAll("circle").data(l.values.map((v, i) => [v, i]).filter(([v]) => v != null)).join("circle")
.attr("cx", ([, i]) => x(periods[i])).attr("cy", ([v]) => y(v)).attr("r", ([, i]) => i === state.current ? 6 : 4).attr("fill", ([v]) => S.color(v)).attr("stroke", "#fff").attr("stroke-width", 2);
}
const cur = S.area[state.current];
if (cur != null) svg.append("circle").attr("cx", x(periods[state.current])).attr("cy", y(cur)).attr("r", 4).attr("fill", C.muted).attr("stroke", "#fff").attr("stroke-width", 2);
svg.append("g").selectAll("rect").data(periods).join("rect").attr("x", p => x(p) - x.step() / 2).attr("y", lm.t).attr("width", x.step()).attr("height", LH - lm.t - lm.b).attr("fill", "transparent").style("cursor", "pointer")
.on("pointermove", (event, p) => { const i = periods.indexOf(p); showTip(event, `<div style="font-weight:700">${p}</div>` + lines.map(l => `<div>${esc(l.name)}: <b>${l.values[i] == null ? "-" : l.values[i].toFixed(1)}</b></div>`).join("")); })
.on("pointerleave", hideTip)
.on("click", (event, p) => { stop(); state.current = periods.indexOf(p); drawStep(); });
$("lineLegend").innerHTML = lines.map(l => `<span style="margin-right:14px;white-space:nowrap"><svg width="22" height="8" style="vertical-align:middle"><line x1="1" x2="21" y1="4" y2="4" stroke="${l.color}" stroke-width="${l.width}" stroke-dasharray="${l.dash || ""}" stroke-linecap="round" stroke-opacity="${l.opacity || 1}"/></svg> ${esc(l.name)}</span>`).join("");
}

const keyOf = s => restById.has(s) ? s : restById.has(+s) ? +s : null; // CAMIS may be stored as text or number
function pin(camis) {
const key = keyOf(camis);
state.pinned = state.pinned === key ? null : key;
drawRings(); drawList();
}

// ---------- Inspection list for a neighborhood ----------
function drawList() {
root.querySelectorAll(`[data-k="scope"] button`).forEach(b => b.classList.toggle("on", b.dataset.v === state.scope));
root.querySelectorAll(`[data-k="sort"] button`).forEach(b => b.classList.toggle("on", b.dataset.v === state.sort));
if (state.selected == null) {
$("listTitle").textContent = "Click a neighborhood on the map"; $("listSub").textContent = "";
$("list").innerHTML = `<div class="empty">Select a neighborhood to see each restaurant's inspection score.</div>`; return;
}
const q = periods[state.current];
const rows = S.recs.filter(d => d.hood === state.selected && (state.cuisine === "All" || d.cuisine === state.cuisine) && (state.scope === "all" ? periods.includes(d.q) : d.q === q))
.sort((a, b) => state.sort === "worst" ? b.score - a.score || b.date - a.date : a.score - b.score || b.date - a.date);
$("listTitle").textContent = hoodById.get(state.selected).properties.name;
$("listSub").textContent = rows.length ? `${rows.length} initial inspection${rows.length === 1 ? "" : "s"} ${state.scope === "all" ? "across all quarters" : "in " + q} - average score ${d3.mean(rows, d => d.score).toFixed(1)}` : "";
$("list").innerHTML = rows.length
? rows.map(d => `<div class="row${keyOf(d.camis) === state.pinned ? " on" : ""}" data-camis="${esc(d.camis)}"><div style="min-width:0"><div class="rname" title="${esc(d.name)}">${esc(d.name)}</div><div class="rdate">${esc(title(d.address))} - ${esc(d.cuisine)} - ${fmtDate(d.date)}</div></div><div class="score">${d.score}</div>${badge(gradeOf(d.score))}</div>`).join("")
: `<div class="empty">No initial inspections here in ${q} for this selection. Try "All quarters".</div>`;
root.querySelectorAll(".row[data-camis]").forEach(el => { el.onclick = () => pin(el.dataset.camis); });
}

// ---------- One time step ----------
function drawStep() {
const q = periods[state.current], now = S.cells.get(q);
const target = h => { const c = now.get(h.id); return S.color(c ? c.value : null); };
$("when").textContent = q || "";
shapes.attr("fill-opacity", state.dots === "on" ? .55 : 1);
if (timer) {
const ease = d3.easeCubicInOut;
shapes.transition("fill").duration(DUR).ease(ease).attrTween("fill", function(h) { const a = this.getAttribute("fill") || target(h); return d3.interpolateLab(a, target(h)); });
const from = +$("step").value;
d3.select($("step")).transition("slide").duration(DUR).ease(ease).tween("value", function() { const i = d3.interpolateNumber(from, state.current); return t => { this.value = i(t); }; });
} else {
shapes.interrupt("fill").attr("fill", target);
d3.select($("step")).interrupt("slide");
$("step").value = state.current;
}
const cur = S.area[state.current], prev = state.current > 0 ? S.area[state.current - 1] : null;
const ranked = S.shown.map(h => ({h, c: now.get(h.id)})).filter(r => r.c && r.c.value != null).sort((a, b) => a.c.value - b.c.value);
const delta = prev != null && cur != null ? cur - prev : null;
const stat = (label, big, extra) => `<div><div class="label">${label}</div><div class="big">${big}</div>${extra ? `<div class="rdate">${extra}</div>` : ""}</div>`;
$("caption").innerHTML =
stat(`${S.areaName} avg. score, ${q}`, `<span data-k="capNum">${cur == null ? "-" : cur.toFixed(1)}</span>${delta == null ? "" : `<span class="delta" style="color:${delta <= 0 ? C.green : C.coral}">${delta <= 0 ? "&#9660;" : "&#9650;"} ${Math.abs(delta).toFixed(1)}</span>`}`, delta == null ? "First quarter shown" : `vs. ${periods[state.current - 1]} (${delta <= 0 ? "better" : "worse"})`) +
(ranked.length ? stat("Best neighborhood", `<span style="color:${C.green}">${ranked[0].c.value.toFixed(1)}</span>`, esc(ranked[0].h.properties.name) + (state.boro === "All" ? ", " + esc(ranked[0].h.properties.boro) : "")) + stat("Worst neighborhood", `<span style="color:${C.coral}">${ranked[ranked.length - 1].c.value.toFixed(1)}</span>`, esc(ranked[ranked.length - 1].h.properties.name) + (state.boro === "All" ? ", " + esc(ranked[ranked.length - 1].h.properties.boro) : "")) : "") +
stat("Inspections this quarter", d3.sum(ranked, r => r.c.n) || 0);
if (timer && cur != null && lastCur != null) { const i = d3.interpolateNumber(lastCur, cur); d3.select($("capNum")).text(lastCur.toFixed(1)).transition().duration(DUR).ease(d3.easeCubicInOut).tween("text", function() { return t => { this.textContent = i(t).toFixed(1); }; }); }
lastCur = cur;
drawDots(); drawLine(); drawRings(); drawList();
}

// ---------- Controls ----------
function stop() { if (timer) { clearInterval(timer); timer = null; } $("play").innerHTML = "&#9654; Play"; }
$("play").onclick = () => {
if (timer) { stop(); return; }
if (state.current >= periods.length - 1) state.current = 0;
$("play").innerHTML = "&#10074;&#10074; Pause"; drawStep();
timer = setInterval(() => { if (state.current >= periods.length - 1) { stop(); return; } state.current++; drawStep(); }, STEP_MS);
};
$("step").oninput = () => { stop(); const i = Math.round(+$("step").value); if (i !== state.current) { state.current = i; drawStep(); } };
$("step").onchange = () => { $("step").value = state.current; };
const segs = (k, apply) => root.querySelectorAll(`[data-k="${k}"] button`).forEach(b => b.onclick = () => {
root.querySelectorAll(`[data-k="${k}"] button`).forEach(x => x.classList.toggle("on", x === b)); apply(b.dataset.v);
});
segs("boro", v => { state.boro = v; state.hovered = null; compute(); drawMap(); drawStep(); });
segs("type", v => { state.type = v; compute(); drawStep(); });
segs("dots", v => { state.dots = v; drawStep(); });
segs("scope", v => { state.scope = v; drawList(); });
segs("sort", v => { state.sort = v; drawList(); });
$("cuisine").onchange = () => { state.cuisine = $("cuisine").value; drawDots(); drawRings(); drawList(); };
$("clear").onclick = () => {
stop();
Object.assign(state, {boro: "All", type: "All", cuisine: "All", dots: "on", current: 0, selected: null, hovered: null, scope: "q", sort: "worst", pinned: null, hoverDot: null});
["type", "boro"].forEach(k => root.querySelectorAll(`[data-k="${k}"] button`).forEach(x => x.classList.toggle("on", x.dataset.v === "All")));
root.querySelectorAll(`[data-k="dots"] button`).forEach(x => x.classList.toggle("on", x.dataset.v === "on"));
$("cuisine").value = "All";
compute(); drawMap(); drawStep();
};

if (!periods.length || !hoods.length) { root.querySelector(".grid").innerHTML = `<div class="card empty">No data found. Check that the neighborhood file loaded and that raw has Latitude/Longitude.</div>`; return root; }
compute();
drawMap();
drawStep();
requestAnimationFrame(() => drawDots());
return root;
})());

})();
