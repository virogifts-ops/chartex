#!/usr/bin/env python3
"""Serves CharteX and proxies Yahoo Finance for stock data. Standard library only."""
import functools
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8000


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        if url.path != "/api/yahoo":
            return super().do_GET()

        query = dict(urllib.parse.parse_qsl(url.query))
        search = query.get("search", "").strip()
        if search:
            if len(search) > 30:
                return self.send_error(400, "Bad parameters")
            params = urllib.parse.urlencode({"q": search, "quotesCount": 8, "newsCount": 0})
            return self.forward(f"https://query1.finance.yahoo.com/v1/finance/search?{params}")
        symbol = query.get("symbol", "")
        rng = query.get("range", "")
        interval = query.get("interval", "")
        if not (re.fullmatch(r"[A-Z0-9.^=-]{1,15}", symbol)
                and re.fullmatch(r"[0-9a-z]{1,4}", rng)
                and re.fullmatch(r"[0-9a-z]{1,4}", interval)):
            return self.send_error(400, "Bad parameters")

        target = (
            "https://query1.finance.yahoo.com/v8/finance/chart/"
            f"{urllib.parse.quote(symbol)}?range={rng}&interval={interval}"
        )
        return self.forward(target)

    def forward(self, target):
        request = urllib.request.Request(target, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                status, body = response.status, response.read()
        except urllib.error.HTTPError as err:
            status, body = err.code, err.read()
        except OSError:
            return self.send_error(502, "Could not reach Yahoo")

        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    handler = functools.partial(Handler, directory=ROOT)
    print(f"CharteX running at http://localhost:{PORT}")
    ThreadingHTTPServer(("127.0.0.1", PORT), handler).serve_forever()
