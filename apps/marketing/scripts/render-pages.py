"""Generate public static information routes from the same content as Next.js."""
import html
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
content = json.loads((root.parent / "web/lib/marketing-content.json").read_text(encoding="utf-8"))
for kind, examples in {
    "hardware": "tools, fasteners, pipes and fittings",
    "electrical": "wires, switches, fans and lighting",
    "sanitary": "plumbing accessories and bathroom fittings",
    "paint": "paint products, packaging and accessories",
}.items():
    content[f"{kind}-shop-billing-software"] = {
        "title": f"{kind.title()} shop billing software",
        "description": f"Manage {examples} with MyPilot POS.",
        "sections": [
            {"heading": "Organize day-to-day operations", "body": "Maintain product records, record purchases and monitor stock movements."},
            {"heading": "Billing and customer records", "body": "Create shop bills, maintain customer records, review sales and assign staff permissions. Confirm supported billing units, taxes and plan features before onboarding."},
        ],
    }

esc = html.escape
links = '<a href="/pricing">Pricing</a><a href="/privacy">Privacy</a><a href="/terms">Service terms</a><a href="/refunds">Refunds &amp; cancellations</a><a href="https://app.mypilot.in/support">Support</a>'
for route, page in content.items():
    title = f"{page['title']} | MyPilot"
    url = f"https://mypilot.in/{route}"
    sections = "".join(f"<section><h2>{esc(section['heading'])}</h2><p>{esc(section['body'])}</p></section>" for section in page["sections"])
    out = root / route / "index.html"
    out.parent.mkdir(exist_ok=True)
    out.write_text(f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{esc(title)}</title><meta name="description" content="{esc(page['description'], quote=True)}"><link rel="canonical" href="{url}"><meta property="og:type" content="website"><meta property="og:title" content="{esc(title, quote=True)}"><meta property="og:description" content="{esc(page['description'], quote=True)}"><meta property="og:url" content="{url}"><link rel="stylesheet" href="/styles.css"></head>
<body><header><nav class="wrap" aria-label="Main navigation"><a class="brand" href="/"><span class="mark">P</span>MyPilot</a><div class="navlinks"><a href="/pricing">Pricing</a><a href="https://app.mypilot.in/login">Sign in</a></div></nav></header>
<main class="wrap info"><h1>{esc(page['title'])}</h1><p>{esc(page['description'])}</p>{sections}<p class="infolinks"><a class="btn" href="https://app.mypilot.in/support">Contact support</a><a class="btn alt" href="https://app.mypilot.in/demo">Try a sample bill</a></p></main>
<footer><div class="wrap foot"><span>MyPilot · A product by Koushiva Solutions</span><nav aria-label="MyPilot information">{links}</nav></div></footer></body></html>
''', encoding='utf-8')
(root / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(f"<url><loc>https://mypilot.in/{route}</loc></url>" for route in ["", *content]) + "</urlset>\n", encoding="utf-8")
