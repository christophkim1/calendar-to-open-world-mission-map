# Calendar to Open-World Mission Map

See your week as missions on an open-world-game style map of your city. Every calendar event becomes a pin.
Meetups show your friend's initials, today's missions glow pink, and the next one pulses.

It runs **on your own computer**. There's no website, account or server in between: your calendar goes
straight from your calendar provider to your browser.

![The map showing a week of demo missions in Auckland](docs/screenshot.jpg)

> Not affiliated with, endorsed by or connected to Rockstar Games, Take-Two Interactive or any game publisher.
> The look is an original design inspired by open-world game maps; no game assets are used.

---

## Capabilities and limits

Read this first, so you know what it can and can't do.

**What it does**
- Shows your events for **today and the next 6 days** as pins on a styled map of one city.
- Groups them in a sidebar: **Main missions** (today), **Side missions** (rest of the week), **Other** (all-day events),
  **Your places** (spots you save), and **Confirmation needed** (addresses it isn't sure about).
- Finds each event's place from its **street address** first, then from its **place name** ("Victoria Park", "Joe's Cafe").
- Puts online meetings (Zoom, Meet, Teams) at **work on weekdays** and **home on weekends**; flights at the city's airport.
- Lets you save permanent **places** (parks, beaches, the gym) and fix addresses it can't place.
- Has a **demo mode** with a made-up week at real places in your city, for trying it or filming without showing your calendar.

**Limits**

| Area | Limit |
|---|---|
| **City size** | **City-sized areas only**: up to about **60 × 60 km**. Bigger areas are refused (they'd be too slow for the browser and too heavy for the free download servers). One city per build; you can build several. |
| **Calendar** | **Read-only**, through your calendar's **private iCal link** (Google, Outlook, iCloud and most others). It can't create, edit or reply to events. |
| **How fresh** | The map re-reads your calendar **every 5 minutes**. Your provider may take longer to update the iCal link itself (Google is usually minutes, sometimes longer). |
| **Repeating events** | Daily, weekly (with days), monthly ("15th" or "3rd Friday") and yearly repeats, with end dates, counts, skipped and moved dates. Rare rules (e.g. "last weekday of the month" via BYSETPOS) aren't expanded. |
| **Street addresses** | **New Zealand: excellent** (official LINZ data). **Elsewhere: as good as OpenStreetMap's addresses for your city**, which is very good in much of Europe and patchy in parts of the US, Asia and Australia. |
| **Place names** | Only places mapped in OpenStreetMap. A name with several branches (a chain like "Starbucks") is never pinned; it goes to the sidebar instead. |
| **Unclear addresses** | No suburb given and the same street exists in several suburbs: the event goes to **Confirmation needed** and you pick the suburb once. |
| **Where it runs** | On your computer, at `http://localhost`. It isn't a public website. Designed for a desktop browser with a mouse (recent Chrome, Edge, Firefox or Safari); phones and touch screens work but aren't the focus. |
| **Your data** | Settings, saved places and calendar links are stored **in your browser only**. Not synced between devices; clearing your browser data removes them. |
| **Internet** | Needed for the calendar link, the map library and fonts. The map data itself is local. |
| **Card sentences** | Each card shows a short built-in line per event type. No AI writing. |
| **Building a city** | Needs Python 3.8+ and internet; takes **10–60 minutes** (mostly downloading from free OpenStreetMap servers, which are sometimes busy); uses about **20–80 MB** of disk per city. |

---

## Quick start (about 5 minutes)

1. **Install Python** (free): <https://www.python.org/downloads/>. On Windows, tick **"Add python.exe to PATH"** in the installer.
2. **Download this project**: the green **Code** button → **Download ZIP**, then unzip it. (Or `git clone` it.)
3. **Start it**:
   - Windows: double-click **`start.bat`**
   - Mac / Linux: run **`./start.sh`** in a terminal
   Your browser opens at `http://localhost:8080`. Keep the small window open while you use the map.
4. **Set up** (the box that appears, or press **H** later):
   - your **home** and **work** addresses (pick from the suggestions as you type),
   - your **calendar link** (see below), or tick **Use demo events** to try it first.

The example city is **Auckland, New Zealand**. To use your own city, [build it](#build-your-own-city) first.

## Your private calendar link

The map reads your calendar through its secret "iCal" address. **Treat it like a password**: anyone with it can
read your calendar. It's only ever stored in your own browser.

- **Google Calendar** (on a computer): Settings ⚙ → under *Settings for my calendars* pick your calendar →
  **Integrate calendar** → copy **Secret address in iCal format**.
- **Outlook / Microsoft 365**: Settings → Calendar → **Shared calendars** → *Publish a calendar* → pick the calendar
  and "Can view all details" → **Publish** → copy the **ICS** link.
- **Apple iCloud Calendar**: in the Calendar app, right-click the calendar → **Share Calendar** → tick
  **Public Calendar** → copy the link (it starts with `webcal://`; that's fine).

Paste one link per line to show several calendars together. Optionally add your email so events you've
**declined** show as declined (purple).

## Build your own city

```
python builder/build_city.py --name "Wellington City, New Zealand"
```

It finds the city's boundary on OpenStreetMap, downloads its roads, parks, beaches, coastline, place names and
addresses, and writes `web/cities/<city>/`. Then open the map with that city:

```
python server.py --city wellington-city
```

…or set it as the default in `web/config.js`.

**Tips**
- **Be specific**: `"Bath, England"`, `"Portland, Oregon"`. It lists the matches it found; if it picked the wrong one,
  run again with `--pick 2` (or `3`…), or use an exact OpenStreetMap boundary: `--relation 4266321`.
- **Too big?** Choose the city or a district, not a region or metro area. (`--force` lets you try anyway, at your own risk.)
- **Stopped halfway?** Run the same command again: finished downloads are kept in `cache/` and it carries on.
- **New Zealand**: for official addresses, download *NZ Addresses* from [LINZ](https://data.linz.govt.nz/layer/123113)
  (free account; Shapefile or CSV, WGS 84) and add `--linz-addresses path/to/the.zip`.
- **No addresses where you live?** Add `--no-addresses`. Events are then placed by place name, and you can drop
  pins for the rest yourself.
- **Fine-tuning**: `web/cities/<city>/city.js` holds the city's name, starting view, airport and suburb nicknames
  (e.g. `"cbd": "auckland central"`). Edit and refresh.

Please be gentle with the free OpenStreetMap servers: build the cities you need, not hundreds.

## Using the map

| Key | Does |
|---|---|
| **1 2 3 4** | Open Main missions / Side missions / Other / Your places |
| **5** | Open Confirmation needed (when it's showing) |
| **T** | Tour: the camera glides from mission to mission |
| **S** | Make the icons in view pop back in one by one (for filming) |
| **P** | Add a place by typing its address |
| **Right-click** or the pink **+** | Add a place by clicking the map |
| **R** / **V** | Recenter / switch 2D and 3D view |
| **H** | Home, work and calendar settings |
| **Esc** | Close whatever is open |

Hover an icon for its info; click it for the full card and links. Ended events drop off the map automatically.

## Troubleshooting

- **"Python isn't installed"**: install it from python.org (Windows: tick "Add python.exe to PATH"), then start again.
- **"Port 8080 is busy"**: the map is probably already running. Or run `python server.py --port 8081`.
- **"Couldn't read a calendar link"**: check you copied the *secret* iCal address, not the public or embed one.
- **An event isn't on the map**: open its group in the sidebar; the row says why (no location, several matches,
  address not found). Add the suburb to the event's location, or save the spot as a place.
- **The map is blank**: make sure you started it with `start.bat` / `start.sh`, not by opening `index.html` directly.

## How it's put together

```
start.bat, start.sh   start the map (they run server.py)
server.py             tiny local web server; also fetches your iCal link for the page
web/                  the map page (plain HTML, CSS and JavaScript, no build step)
  config.js           which city opens by default
  cities/<city>/      one folder per city: city.js (settings), map/, places.json, addresses/
builder/              build_city.py and helpers (Python standard library only)
cache/                downloads kept while building (safe to delete)
```

## Credits and licences

- Code: [MIT](LICENSE).
- Map data: © OpenStreetMap contributors ([ODbL](https://www.openstreetmap.org/copyright)); New Zealand addresses
  © [LINZ](https://data.linz.govt.nz/) (CC BY 4.0). Details in [DATA-LICENSES.md](DATA-LICENSES.md).
- [MapLibre GL JS](https://maplibre.org/) for drawing the map; [Barlow](https://fonts.google.com/specimen/Barlow) fonts.

Not affiliated with Rockstar Games, Take-Two Interactive or any game publisher.
