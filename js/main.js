// main.js - waits for the shared data, then draws the summary, the cartogram and the route finder.
// (app.js draws the "over time" timeline from the same downloaded files.)
(async () => {
  const status = document.getElementById("status");
  let M;
  try {
    M = await window.NYC;
  } catch (err) {
    if (status) status.innerHTML = "Could not load the data files. Check that <b>data/inspections.csv</b> and <b>data/neighborhoods.geojson</b> are in the repository.<br><small>" + String(err) + "</small>";
    return;
  }
  const safely = (name, fn) => { try { fn(); } catch (e) { console.error(name, e); } };
  safely("summary", () => renderSummary(M));
  safely("cartogram", () => Cartogram(M));
  safely("route", () => Route.init(M));
  document.getElementById("dash").classList.add("ready");
})();
