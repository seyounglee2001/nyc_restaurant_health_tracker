// main.js - waits for the data, draws both tabs, and switches between them.
(async () => {
  const status = document.getElementById("status");

  // tabs (also reachable as #map / #route in the address bar)
  const tabs = document.querySelectorAll(".tabs button");
  window.showTab = name => {
    tabs.forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".tab").forEach(s => { s.hidden = s.id !== "tab-" + name; });
    if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
    window.scrollTo({top: 0, behavior: "smooth"});
  };
  tabs.forEach(b => b.addEventListener("click", () => window.showTab(b.dataset.tab)));

  let M;
  try {
    M = await window.NYC;
  } catch (err) {
    status.innerHTML = "Could not load the data files. Check that <b>data/inspections.csv</b>, <b>data/neighborhoods.geojson</b> and <b>data/boroughs.geojson</b> are in the repository.<br><small>" + String(err) + "</small>";
    return;
  }
  status.remove();
  document.getElementById("asof").textContent =
    `NYC Department of Health restaurant inspections · ${M.START_YEAR} – ${d3.timeFormat("%B %-d, %Y")(M.lastDate)}`;
  const safely = (name, fn) => { try { fn(); } catch (e) { console.error(name, e); } };
  safely("dashboard", () => Dashboard(M));
  safely("route", () => Route.init(M));
  if (location.hash === "#route") window.showTab("route");
})();
