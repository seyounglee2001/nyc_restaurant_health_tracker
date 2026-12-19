"""Recreate the data tables, R graphs and offline presentation and rehearsal HTML."""
import base64
import json
import os
import subprocess
import sys
from html import escape
from pathlib import Path

os.chdir(Path(__file__).resolve().parent)
slides = json.loads(Path("slides.json").read_text(encoding="utf-8"))


def image(path, alt):
    encoded = base64.b64encode(path.read_bytes()).decode()
    return f'<img alt="{escape(alt)}" src="data:image/png;base64,{encoded}">'


def section(i, s):
    title = escape(s["title"])
    if i == 1:
        return f"""<section class="cover"><p class="tag">{s['tag']}</p>
        <h1>{title}</h1><p class="sub">{s['sub']}</p><p class="team">{s['team']}</p>
        {image(Path(s['art']), s['alt'])}</section>"""
    if i == 6:
        links = "".join(f'<a href="{url}">{name}</a>' for name, url in s["links"])
        return f"""<section class="closing"><h2>{title}</h2>
        <p>{s['body'][0]}</p><p>{s['body'][1]}</p>
        <p class="line">{s['line']}</p><nav>{links}</nav></section>"""
    chart = image(Path("figures") / (s["art"] + ".png"), s["alt"])
    rates = "".join(f'<div class="rate"><strong>{group}</strong><span>{size}</span>'
                    f'<b>{pct}</b><small>{count}</small></div>'
                    for group, size, pct, count in s.get("rates", []))
    return f"""<section class="s{i}"><h2>{title}</h2><p class="sub">{s['sub']}</p>
    <a class="figure" href="{s['href']}" target="_blank" rel="noopener"
       title="Open R script on GitHub or press C to read it offline">{chart}</a>
    <div class="rates">{rates}</div><p class="line">{s['line']}</p>
    <footer><span>{s['footer']}</span><b>{i}</b></footer></section>"""


def offline_code(s):
    if "href" not in s:
        return ""
    files = [s["art"] + ".R", "style.R"]
    if s["art"] != "02_scores":
        files.append("matched.R")
    return "\n\n".join("# graphs/" + name + "\n" + Path("graphs", name).read_text(encoding="utf-8")
                       for name in files)


def render_html():
    deck = Path("slides.template.html").read_text(encoding="utf-8")
    pages = [section(i, s) for i, s in enumerate(slides, 1)]
    notes = [s["time"] + "   " + s["speaker"] + "\n\n" + "\n\n".join(s["talk"]) for s in slides]
    deck = deck.replace("@@SLIDES@@", "\n".join(pages)).replace("@@NOTES@@", json.dumps(notes))
    deck = deck.replace("@@SCRIPTS@@", json.dumps([offline_code(s) for s in slides]))
    Path("../NYC_inspections.html").write_text(deck, encoding="utf-8")

    guide = Path("rehearsal.template.html").read_text(encoding="utf-8")
    cues = []
    for i, s in enumerate(slides, 1):
        cues.append(f"<h2>{s['time']} &nbsp; {s['speaker']} &nbsp; / &nbsp; {i}. {s['topic']}</h2>")
        cues.extend(f"<p>{escape(p)}</p>" for p in s["talk"])
    Path("../rehearsal.html").write_text(guide.replace("@@TALK@@", "\n".join(cues)), encoding="utf-8")


if __name__ == "__main__":
    if "--html-only" not in sys.argv:
        subprocess.run([sys.executable, "-B", "analysis.py"], check=True)
        subprocess.run([sys.executable, "-B", "sensitivity.py"], check=True)
        for script in sorted(Path("graphs").glob("0*.R")):
            subprocess.run(["Rscript", str(script)], check=True)
    render_html()
