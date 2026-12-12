// summary.js - the stats rule at the top and the one-sentence summary.
window.renderSummary = function (M) {
  const {fmt, fmt1, pct, esc, C} = UI;
  const S = M.stats;
  const hs = UI.hoodStats(M.restaurants);
  const {best, worst} = UI.rankHoods(hs, M.hoodById, 30);
  const color = UI.scoreScale(S.avgInitial);
  const hoodName = s => s ? M.hoodById.get(s.hood).name : "n/a";
  const hoodSub = s => s ? `<span class="swatch" style="background:${color(s.avg)}"></span>${esc(M.hoodById.get(s.hood).boro)} · avg. ${fmt1(s.avg)} over ${fmt(s.initN)} inspections` : "";
  const avgGrade = UI.gradeOf(S.avgInitial);

  d3.select("#asof").text(`DOHMH inspections · ${M.START_YEAR} – ${d3.timeFormat("%b %Y")(S.lastDate)}`);
  d3.select("#stats").html(`
    <div class="stat"><div class="label">Inspections</div><div class="value num">${fmt(S.inspections)}</div>
      <div class="sub">at ${fmt(S.restaurants)} restaurants since Jan ${M.START_YEAR}</div></div>
    <div class="stat"><div class="label">Average score</div><div class="value num">${fmt1(S.avgInitial)}</div>
      <div class="sub"><span class="swatch" style="background:${UI.gradeColor(avgGrade)}"></span>first-visit score · lower is better</div></div>
    <div class="stat"><div class="label">Best neighborhood</div><div class="value name">${esc(hoodName(best))}</div>
      <div class="sub">${hoodSub(best)}</div></div>
    <div class="stat"><div class="label">Worst neighborhood</div><div class="value name">${esc(hoodName(worst))}</div>
      <div class="sub">${hoodSub(worst)}</div></div>`);

  d3.select("#lede").html(
    `Since ${M.START_YEAR}, city inspectors have made ${fmt(S.inspections)} restaurant inspections; ` +
    `first visits average ${fmt1(S.avgInitial)} points, which is ${avgGrade === "A" ? "within" : "above"} the 13-point A cutoff, ` +
    `yet ${pct(S.pctA)} of graded restaurants now post an A, and neighborhood averages range from ` +
    `${best ? fmt1(best.avg) : "?"} in ${esc(hoodName(best))} to ${worst ? fmt1(worst.avg) : "?"} in ${esc(hoodName(worst))}.`);
};
