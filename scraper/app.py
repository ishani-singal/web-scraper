"""
scraper/app.py

Minimal Flask HTTP API wrapping a Scrapy-based HTML fetcher.
Exposes:  POST /scrape  { "url": "https://..." }
Returns:  { "html": "<html>...</html>", "error": null }
          { "html": null, "error": "reason" }
"""

import os
import threading
import requests
from flask import Flask, request, jsonify

app = Flask(__name__)

SCRAPY_TIMEOUT = int(os.environ.get("SCRAPY_TIMEOUT", "15"))

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Cache-Control": "no-cache",
    "Pragma": "no-cache",
}


def scrapy_fetch(url: str) -> tuple[str | None, str | None]:
    """
    Use Scrapy's built-in downloader middleware stack via a one-shot Spider
    running in a subprocess (avoids Twisted reactor restart issues).
    Falls back to requests if the subprocess approach fails.
    """
    import subprocess, sys, json, tempfile, os

    script = """
import sys, json
import scrapy
from scrapy.crawler import CrawlerProcess
from scrapy.utils.project import get_project_settings

results = {}

class OneShotSpider(scrapy.Spider):
    name = "oneshot"
    custom_settings = {
        "ROBOTSTXT_OBEY": False,
        "DOWNLOAD_TIMEOUT": 15,
        "RETRY_TIMES": 2,
        "LOG_ENABLED": False,
        "DEFAULT_REQUEST_HEADERS": {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/124.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    }

    def __init__(self, url, **kwargs):
        super().__init__(**kwargs)
        self.start_urls = [url]

    def parse(self, response):
        results["html"] = response.text

process = CrawlerProcess()
url = sys.argv[1]
process.crawl(OneShotSpider, url=url)
process.start()

if "html" in results:
    print(json.dumps({"html": results["html"], "error": None}))
else:
    print(json.dumps({"html": None, "error": "spider returned no content"}))
"""

    with tempfile.NamedTemporaryFile(mode="w", suffix=".py", delete=False) as f:
        f.write(script)
        tmp = f.name

    try:
        result = subprocess.run(
            [sys.executable, tmp, url],
            capture_output=True, text=True, timeout=SCRAPY_TIMEOUT + 5
        )
        # The last line of stdout should be the JSON payload
        for line in reversed(result.stdout.strip().splitlines()):
            line = line.strip()
            if line.startswith("{"):
                data = json.loads(line)
                return data.get("html"), data.get("error")
        err = result.stderr.strip().splitlines()[-1] if result.stderr.strip() else "no output"
        return None, f"spider subprocess gave no JSON: {err}"
    except subprocess.TimeoutExpired:
        return None, "scrapy subprocess timed out"
    except Exception as exc:
        return None, str(exc)
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


@app.route("/health")
def health():
    return jsonify({"ok": True})


@app.route("/scrape", methods=["POST"])
def scrape():
    body = request.get_json(force=True, silent=True) or {}
    url = (body.get("url") or "").strip()
    if not url:
        return jsonify({"html": None, "error": "url is required"}), 400

    html, error = scrapy_fetch(url)

    # If Scrapy subprocess failed, fall back to plain requests (fast path)
    if not html:
        try:
            resp = requests.get(url, headers=HEADERS, timeout=SCRAPY_TIMEOUT, allow_redirects=True)
            if resp.ok:
                html = resp.text
                error = None
            else:
                error = f"HTTP {resp.status_code}"
        except Exception as exc:
            error = str(exc)

    return jsonify({"html": html, "error": error})


if __name__ == "__main__":
    port = int(os.environ.get("SCRAPY_SERVICE_PORT", "5001"))
    # Use threaded=True so concurrent scrape requests don't block each other
    app.run(host="0.0.0.0", port=port, threaded=True)
