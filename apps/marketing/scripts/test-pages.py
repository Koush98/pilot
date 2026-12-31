"""HTTP and SEO regression checks, no web dependencies or production writes."""
from functools import partial
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.request import urlopen
from urllib.error import HTTPError
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parents[1]

class Page(HTMLParser):
    def __init__(self, body):
        super().__init__()
        self.title = ""
        self.in_title = False
        self.canonical = ""
        self.links = []
        self.description = ""
        self.headings = 0
        self.feed(body)
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == "title":
            self.in_title = True
        if tag == "link" and values.get("rel") == "canonical":
            self.canonical = values.get("href", "")
        if tag == "meta" and values.get("name") == "description":
            self.description = values.get("content", "")
        if tag == "a":
            self.links.append(values.get("href", ""))
        if tag == "h1":
            self.headings += 1
    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
    def handle_data(self, data):
        if self.in_title:
            self.title += data

with ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(root))) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    def get(path):
        with urlopen(base + path, timeout=5) as response:
            assert response.status == 200
            return response.read().decode()
    try:
        sitemap = ET.fromstring(get("/sitemap.xml"))
        urls = {url.text for url in sitemap.findall(".//{*}loc")}
        assert len(urls) == 9
        titles = set()
        for url in urls:
            path = urlsplit(url).path
            page = Page(get(path))
            assert page.title and page.title not in titles, path
            assert page.canonical == url and page.description and page.headings == 1, path
            assert "/pricing" in page.links and "/privacy" in page.links
            for href in page.links:
                if href.startswith("/") and not href.startswith("//"):
                    get(href)
            titles.add(page.title)
        assert "Sitemap: https://mypilot.in/sitemap.xml" in get("/robots.txt")
        assert ".hero" in get("/styles.css")
        try:
            get("/nonexistent-page")
        except HTTPError as exc:
            assert exc.code == 404
        else:
            raise AssertionError("Unknown path returned success")
        print(f"PASS: {len(urls)} unique canonical pages, descriptions, headings, sitemap, internal links, CSS and 404.")
    finally:
        server.shutdown()
