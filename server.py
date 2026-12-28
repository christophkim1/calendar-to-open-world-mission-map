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
import argparse, http.server, json, math, os, re, socketserver, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(ROOT, "web")
sys.path.insert(0, os.path.join(ROOT, "builder"))
from common import city_boundaries, tiles   # noqa: E402  (the builder's polite OpenStreetMap search)
from build_city import HARD_DEG2, LAYERS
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
            km = int(body.get("km") or 0)                        # 0: the city's own boundary; else a square this wide
            if km not in (0, 40, 60):
                raise ValueError
            full = bool(body.get("max")) and not km              # the whole of a very big boundary: takes hours
            hours = max(1, min(99, int(body.get("hours") or 1))) if full else 0
            where = ["--relation", str(int(body["relation"]))] + (["--force"] if full else []) if not km else \
                    [f"--center={float(body['lat']):.5f},{float(body['lon']):.5f}", "--around", str(km)]
            name = str(body.get("name") or "").strip()[:80]
            place = str(body.get("place") or name).strip()[:120]      # "City, Country", shown when it's ready
        except (ValueError, KeyError, TypeError):
            return self.fail(400, "Pick a city first.")
        err = BUILD.start(where, name, place, km, hours)
        return self.fail(409, err) if err else self.json(BUILD.status())

    def city_search(self, text):
        text = text.strip()[:120]
        if len(text) < 2:
            return self.json([])
        try:
            hits = city_boundaries(text, points=True)
        except Exception as e:
            return self.fail(502, f"Couldn't search OpenStreetMap ({e}). Check your internet connection.")
        out = []
        for h in hits:
            bb = [float(x) for x in h.get("boundingbox", [0, 0, 0, 0])]     # south, north, west, east
            kmx = abs(bb[3] - bb[2]) * 111 * math.cos(math.radians((bb[0] + bb[1]) / 2)); kmy = abs(bb[1] - bb[0]) * 111
            point = h.get("osm_type") != "relation"              # no outline: only the square sizes are possible
            out.append({"relation": None if point else h["osm_id"], "lat": float(h["lat"]), "lon": float(h["lon"]), "name": h.get("name") or text.split(",")[0],
                        "label": h.get("display_name", ""), "km": [round(kmx), round(kmy)],
                        "tooBig": kmx * kmy > 60 * 60 * 1.05, "maxHours": max_hours(bb)})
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


def max_hours(bb):
    """Rough hours to build a whole boundary (south, north, west, east), or 0 if it's beyond the builder's limit.
    Counts the downloads needed, at about 30 seconds each."""
    s, n, w, e = bb
    if (e - w) * (n - s) * math.cos(math.radians((s + n) / 2)) > HARD_DEG2:
        return 0
    box = (w - 0.03, s - 0.03, e + 0.03, n + 0.03)
    return max(1, math.ceil(sum(sum(1 for _ in tiles(box, size)) for _, _, size in LAYERS.values()) * 30 / 3600))


def cities():
    """The cities built so far: folders in web/cities/ that have a city.js."""
    out = []
    base = os.path.join(WEB, "cities")
    for slug in sorted(os.listdir(base)):
        path = os.path.join(base, slug, "city.js")
        if os.path.isfile(path):
            with open(path, encoding="utf-8") as f:
                text = f.read()
            get = lambda key: (lambda m: json.loads(f'"{m.group(1)}"') if m else "")(
                re.search(rf'"{key}":\s*"((?:[^"\\]|\\.)*)"', text))
            out.append({"slug": slug, "name": get("name") or slug, "area": get("area")})
    names = [c["name"] for c in out]
    for c in out:                                                # the same city in two sizes: say which is which
        if names.count(c["name"]) > 1 and c["area"]:
            c["name"] += f" ({c['area']})"
    return out


class Build:
    """Runs builder/build_city.py for one city at a time and keeps the last lines it printed."""
    def __init__(self):
        self.lock = threading.Lock()
        self.proc, self.name, self.place, self.km, self.hours, self.lines, self.result = None, "", "", 0, 0, [], None
        self.done, self.total, self.retry_at = 0, 0, 0

    def start(self, where, name, place="", km=0, hours=0):
        with self.lock:
            if self.proc and self.proc.poll() is None:
                return f"Already building {self.name}. Wait for it to finish first."
            args = [sys.executable, "-u", os.path.join(ROOT, "builder", "build_city.py"), *where]
            if name:
                args += ["--display-name", name]
            self.name, self.lines, self.result = name or "your city", [], None
            self.done, self.total, self.retry_at = 0, 0, 0
            self.place, self.km, self.hours = place or self.name, km, hours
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
                    m = re.search(r"\(download (\d+) of (\d+)\)", line)
                    if m:
                        self.done, self.total = int(m.group(1)), int(m.group(2))
                    m = re.search(r"trying again in (\d+)s$", line)      # the map servers are busy: when's the next try?
                    self.retry_at = time.time() + int(m.group(1)) if m else 0
        code = proc.wait()
        with self.lock:
            done = next((re.search(r"web/cities/([^/]+)/", l) for l in reversed(self.lines) if l.startswith("Done:")), None)
            self.result = {"ok": True, "slug": done.group(1)} if code == 0 and done else \
                          {"ok": False, "error": "\n".join(self.lines[-4:]) or "The build stopped."}

    def status(self):
        with self.lock:
            running = bool(self.proc and self.proc.poll() is None)
            return {"running": running, "name": self.name, "place": self.place, "km": self.km, "hours": self.hours, "done": self.done, "total": self.total,
                    "retry": (math.ceil(self.retry_at - time.time()) if self.retry_at > time.time() else -1)
                    if running and self.retry_at else 0, "lines": self.lines[-8:], "result": None if running else self.result}


BUILD = Build()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 128        # the map asks for many files at once; the default (5) can turn some away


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
