"""Run the mission map on your own computer.

    python server.py            (or double-click start.bat on Windows / run ./start.sh on Mac and Linux)

Serves the web/ folder at http://localhost:8080 and opens it in your browser. It only listens on your own
computer (127.0.0.1), so nobody else on your network can reach it.

Browsers can't read a calendar link from another site directly, so the page asks this server to fetch
your private calendar (iCal) link for it: /api/ics?url=<your link>. Nothing is stored or sent anywhere else.

It also lets the setup screen add a new city: /api/cities lists the cities you have, /api/city-search looks a
city up on OpenStreetMap, and /api/build runs builder/build_city.py in the background (one city at a time).
Standard library only: nothing to install.
"""
import argparse, http.server, json, math, os, re, socketserver, subprocess, sys, threading, urllib.error, urllib.parse, urllib.request, webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
sys.path.insert(0, os.path.join(ROOT, "builder"))
from common import city_boundaries   # noqa: E402  (the builder's polite OpenStreetMap search)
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
        q = urllib.parse.parse_qs(u.query)
        if u.path == "/api/ics":
            return self.ics(q.get("url", [""])[0])
        if u.path == "/api/cities":
            return self.json(cities())
        if u.path == "/api/city-search":
            return self.city_search(q.get("q", [""])[0])
        if u.path == "/api/build":
            return self.json(BUILD.status())
        return super().do_GET()

    def do_POST(self):
        u = urllib.parse.urlparse(self.path)
        if u.path != "/api/build":
            return self.fail(404, "Not found.")
        # only this map's own page may start a build (not another website open in the same browser)
        origin = self.headers.get("Origin", "")
        if urllib.parse.urlparse(origin).netloc != self.headers.get("Host", ""):
            return self.fail(403, "Builds can only be started from the map itself.")
        try:
            body = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 10000)) or b"{}")
            rel, name = int(body["relation"]), str(body.get("name") or "").strip()[:80]
            place = str(body.get("place") or name).strip()[:120]      # "City, Country", shown when it's ready
        except (ValueError, KeyError, TypeError):
            return self.fail(400, "Pick a city first.")
        err = BUILD.start(rel, name, place)
        return self.fail(409, err) if err else self.json(BUILD.status())

    def city_search(self, text):
        text = text.strip()[:120]
        if len(text) < 2:
            return self.json([])
        try:
            hits = city_boundaries(text)
        except Exception as e:
            return self.fail(502, f"Couldn't search OpenStreetMap ({e}). Check your internet connection.")
        out = []
        for h in hits:
            bb = [float(x) for x in h.get("boundingbox", [0, 0, 0, 0])]     # south, north, west, east
            kmx = abs(bb[3] - bb[2]) * 111 * math.cos(math.radians((bb[0] + bb[1]) / 2)); kmy = abs(bb[1] - bb[0]) * 111
            out.append({"relation": h["osm_id"], "name": h.get("name") or text.split(",")[0],
                        "label": h.get("display_name", ""), "km": [round(kmx), round(kmy)],
                        "tooBig": kmx * kmy > 60 * 60 * 1.05})
        return self.json(out)

    def json(self, obj):
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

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
        except urllib.error.HTTPError as e:
            return self.fail(502, f"That link didn't work (the calendar service answered: {e.code} {e.reason}). "
                                  "Check you copied the whole private address.")
        except Exception as e:
            return self.fail(502, f"Couldn't reach that link ({getattr(e, 'reason', e)}). Check it and your internet connection.")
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


def cities():
    """The cities built so far: folders in web/cities/ that have a city.js."""
    out = []
    base = os.path.join(WEB, "cities")
    for slug in sorted(os.listdir(base)):
        path = os.path.join(base, slug, "city.js")
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                m = re.search(r'"name":\s*"((?:[^"\\]|\\.)*)"', f.read())
            out.append({"slug": slug, "name": json.loads(f'"{m.group(1)}"') if m else slug})
    return out


class Build:
    """Runs builder/build_city.py for one city at a time and keeps the last lines it printed."""
    def __init__(self):
        self.lock = threading.Lock()
        self.proc, self.name, self.place, self.lines, self.result = None, "", "", [], None

    def start(self, rel, name, place=""):
        with self.lock:
            if self.proc and self.proc.poll() is None:
                return f"Already building {self.name}. Wait for it to finish first."
            args = [sys.executable, "-u", os.path.join(ROOT, "builder", "build_city.py"), "--relation", str(rel)]
            if name:
                args += ["--display-name", name]
            self.name, self.lines, self.result = name or f"relation {rel}", [], None
            self.place = place or self.name
            self.proc = subprocess.Popen(args, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                         text=True, encoding="utf-8", errors="replace", bufsize=1)
            threading.Thread(target=self.read, args=(self.proc,), daemon=True).start()
        return None

    def read(self, proc):
        for line in proc.stdout:
            line = line.rstrip()
            if line:
                with self.lock:
                    self.lines = (self.lines + [line])[-200:]
        code = proc.wait()
        with self.lock:
            done = next((re.search(r"web/cities/([^/]+)/", l) for l in reversed(self.lines) if l.startswith("Done:")), None)
            self.result = {"ok": True, "slug": done.group(1)} if code == 0 and done else \
                          {"ok": False, "error": "\n".join(self.lines[-4:]) or "The build stopped."}

    def status(self):
        with self.lock:
            running = bool(self.proc and self.proc.poll() is None)
            return {"running": running, "name": self.name, "place": self.place, "lines": self.lines[-8:], "result": None if running else self.result}


BUILD = Build()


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
