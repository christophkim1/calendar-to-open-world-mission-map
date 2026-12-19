"""Run the mission map on your own computer.

    python server.py            (or double-click start.bat on Windows / run ./start.sh on Mac and Linux)

Serves the web/ folder at http://localhost:8080 and opens it in your browser. It only listens on your own
computer (127.0.0.1), so nobody else on your network can reach it.

Browsers can't read a calendar link from another site directly, so the page asks this server to fetch
your private calendar (iCal) link for it: /api/ics?url=<your link>. Nothing is stored or sent anywhere else.
Standard library only: nothing to install.
"""
import argparse, http.server, os, socketserver, sys, threading, urllib.parse, urllib.request, webbrowser

WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")
MAX_BYTES = 20 * 1024 * 1024
UA = "calendar-to-open-world-mission-map/1.0 (local calendar fetch)"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB, **kw)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")   # always serve the latest files
        super().end_headers()

    def log_message(self, fmt, *args):                    # quiet: only report problems
        if args and str(args[1])[:1] in "45":
            sys.stderr.write("  " + (fmt % args) + "\n")

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == "/api/ics":
            return self.ics(urllib.parse.parse_qs(u.query).get("url", [""])[0])
        return super().do_GET()

    def ics(self, link):
        link = link.strip()
        if link.lower().startswith("webcal://"):
            link = "https://" + link[9:]
        if not link.lower().startswith(("https://", "http://")):
            return self.fail(400, "That isn't a calendar link (it should start with https://).")
        try:
            req = urllib.request.Request(link, headers={"User-Agent": UA, "Accept": "text/calendar, */*"})
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read(MAX_BYTES + 1)
        except Exception as e:
            return self.fail(502, f"Couldn't read the calendar link ({e}).")
        if len(body) > MAX_BYTES:
            return self.fail(413, "That calendar is too big (over 20 MB).")
        if b"BEGIN:VCALENDAR" not in body[:2000]:
            return self.fail(422, "That link didn't return a calendar. Check you copied the secret iCal address.")
        self.send_response(200)
        self.send_header("Content-Type", "text/calendar; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def fail(self, code, msg):
        data = msg.encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    ap = argparse.ArgumentParser(description="Run the mission map on this computer.")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--city", help="open this city (a folder name in web/cities/)")
    ap.add_argument("--no-browser", action="store_true", help="don't open the browser")
    a = ap.parse_args()
    try:
        srv = Server(("127.0.0.1", a.port), Handler)
    except OSError:
        sys.exit(f"Port {a.port} is busy (is the map already running?). Try: python server.py --port 8081")
    url = f"http://localhost:{a.port}/" + (f"?city={urllib.parse.quote(a.city)}" if a.city else "")
    print(f"Mission map running at {url}\nKeep this window open while you use the map. Press Ctrl+C to stop.", flush=True)
    if not a.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
