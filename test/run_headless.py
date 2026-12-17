"""Run test/test.html in headless Chrome, Chromium or Edge and report the result.

Usage:
    python test/run_headless.py            offline tests only (no INSPIRE/Crossref calls)
    python test/run_headless.py --live     also the live lookups against INSPIRE/Crossref

Set BROWSER to a browser executable to choose one. Exits with status 1 if a test fails.
Used by the GitHub Actions workflow.
"""

import argparse
import functools
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CANDIDATES = [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "msedge",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def find_browser():
    for name in [os.environ.get("BROWSER")] + CANDIDATES:
        if not name:
            continue
        found = shutil.which(name) or (name if Path(name).is_file() else None)
        if found:
            return found
    sys.exit("No Chrome, Chromium or Edge found; set BROWSER to one.")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")  # ✓/✗ on Windows consoles
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="include live INSPIRE/Crossref lookups")
    parser.add_argument("--from-dom", metavar="FILE", help="only report on a saved test page (for debugging)")
    args = parser.parse_args()
    report(Path(args.from_dom).read_text(encoding="utf-8") if args.from_dom else run_browser(args.live))


def run_browser(live):
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_address[1]}/test/test.html" + ("" if live else "?offline")

    with tempfile.TemporaryDirectory() as profile:
        cmd = [
            find_browser(),
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            f"--user-data-dir={profile}",
            # Live tests wait on the network; offline ones finish in well under a second.
            f"--virtual-time-budget={120000 if live else 20000}",
            "--dump-dom",
            url,
        ]
        if sys.platform.startswith("linux"):
            cmd.insert(1, "--no-sandbox")  # CI containers have no user namespaces
        dom = subprocess.run(cmd, capture_output=True, text=True, timeout=300, encoding="utf-8").stdout
    server.shutdown()
    return dom


def report(dom):
    summary = re.search(r'<p id="summary"[^>]*>(.*?)</p>', dom, re.S)
    summary = html.unescape(summary.group(1)).strip() if summary else "no summary (page did not finish)"
    failures = [html.unescape(re.sub(r"<[^>]+>", "", m)) for m in re.findall(r'<div class="fail"[^>]*>(.*?)</div>', dom, re.S)]
    for f in failures:
        print(f)
    m = re.match(r"(\d+) passed, (\d+) failed", summary)
    print(summary if m else f"Tests did not finish (summary: {summary!r})")
    sys.exit(0 if m and m.group(2) == "0" and int(m.group(1)) > 0 else 1)


if __name__ == "__main__":
    main()
