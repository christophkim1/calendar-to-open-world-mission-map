# Calendar to Open-World Mission Map

See your week as missions on an open-world-game style map of your city. Every calendar event becomes a pin.
Meetups show your friend's initials, today's missions glow pink, and the next one pulses.

It runs **on your own computer**. There's no website, account or server in between: your calendar goes
straight from your calendar provider to your browser.

![The map showing a week of demo missions in Auckland](docs/screenshot.jpg)

> Not affiliated with, endorsed by or connected to Rockstar Games, Take-Two Interactive or any game publisher.
> The look is an original design inspired by open-world game maps; no game assets are used.

---

## Quick start guide (about 5 minutes)

1. **Install Python** (free): <https://www.python.org/downloads/>. On Windows, tick **"Add python.exe to PATH"** in the installer.
2. **Download this project**: the green **Code** button → **Download ZIP**, then unzip it. (Or `git clone` it.)
3. **Start it**:
   - **Windows**: open the unzipped folder and double-click **`start.bat`**.
   - **Mac**:
     1. Open **Terminal**: press **Cmd + Space**, type `terminal` and press **Enter**.
     2. Type `bash` and then a **space**. Don't press Enter yet.
     3. In Finder, open the unzipped folder and **drag the `start.sh` file into the Terminal window**.
        Its location fills in by itself, something like `bash /Users/you/Downloads/.../start.sh`.
     4. Click the Terminal window and press **Enter**.
   - **Linux**: the same as Mac, using your own terminal app and file manager.

   Your browser opens at `http://localhost:8080`. Keep the Terminal (or black) window open while you use the map.
   To open the map again another day, just repeat this step.
4. **Set up your map** (the box that appears, or press **H** or the cog button later):
   1. **Your city**: Auckland comes ready to use. For another city choose **+ Add another city…**, search for it
      and pick it; it's built on your computer (see [Build your own city](#build-your-own-city)).

      > **Disclaimer: there may be a long waiting time.** Building a new city downloads its map from free OpenStreetMap
      > servers shared by people all over the world. It usually takes 10–60 minutes, but can take **hours** when they're
      > busy. **The smallest size is recommended.** While you wait, you can explore Auckland.

   2. **Your calendar**: paste your private calendar link (required; see below). No link yet? Tick **demo events** to try it first.
   3. **Home and work** (optional): pick from the suggestions as you type. Online meetings are pinned here.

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
- Lets you **hide** an event (or every repeat of it) from the map, and show it again later.
- Has a **demo mode** with a made-up week at real places in your city, for trying it or filming without showing your calendar.

**Limits**

| Area | Limit |
|---|---|
| **City size** | **City-sized areas by default**: the official boundary, or a square of 40 × 40 or **60 × 60 km** around the centre. The command-line builder can go bigger with `--force` (up to roughly 170 × 170 km; slow and large). One city per build; you can build several and switch between them. |
| **Calendar** | **Read-only**, through your calendar's **private iCal link** (Google, Outlook, iCloud and most others). It can't create, edit or reply to events: add, move or delete them in your calendar app and the map follows. |
| **How fresh** | The map re-reads your calendar **every 5 minutes** and whenever you switch back to its tab. Your provider may take longer to update the iCal link itself: Google is usually within minutes but can take up to several hours; Outlook and iCloud are similar. |
| **Repeating events** | Daily, weekly (with days), monthly ("15th" or "3rd Friday") and yearly repeats, with end dates, counts, skipped and moved dates. Rare rules (e.g. "last weekday of the month" via BYSETPOS) aren't expanded. |
| **Street addresses** | **New Zealand: excellent** (official LINZ data). **Elsewhere: as good as OpenStreetMap's addresses for your city**, which is very good in much of Europe and patchy in parts of the US, Asia and Australia. |
| **Place names** | Only places mapped in OpenStreetMap. A name with several branches (a chain like "Starbucks") is never pinned; it goes to the sidebar instead. |
| **Unclear addresses** | No suburb given and the same street exists in several suburbs: the event goes to **Confirmation needed** and you pick the suburb once. |
| **Where it runs** | On your computer, at `http://localhost`. It isn't a public website. Designed for a desktop browser with a mouse (recent Chrome, Edge, Firefox or Safari); phones and touch screens work but aren't the focus. |
| **Your data** | Settings, saved places, hidden events and calendar links are stored **in your browser only**. Not synced between devices; clearing your browser data removes them. Home, work and saved places are kept separately for each city. |
| **Internet** | Needed for the calendar link, the map library and fonts. The map data itself is local. |
| **Card sentences** | Each card shows a short built-in line per event type. No AI writing. |
| **Building a city** | Needs Python 3.8+ and internet; usually takes **10–60 minutes**, but can take **hours** when the free OpenStreetMap servers it downloads from are busy; uses about **20–80 MB** of disk per city. |

---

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

**The easy way:** in the setup box (press **H**), choose **+ Add another city…**, type the city with its country
(e.g. *Wellington City, New Zealand*), press **Search** and click the right match. Then choose how much to map. The smallest
is marked **(Recommended)** and the biggest **(Slow loading)**:

- **City only**: the official city boundary (usually the quickest; some boundaries are much smaller than the built-up city)
- **City and surrounds**: 40 × 40 km around the centre (may take up to 1 hour)
- **Wide area**: 60 × 60 km around the centre (may take over 1 hour)
- **Maximum area** (experimental): only offered for cities with a very big boundary, such as Melbourne (153 × 125 km). It maps all of
  it, which can take **many hours**; you're warned with an estimate first. Keep the computer awake while it builds.

**There may be a long waiting time.** These times are for when the map servers are quiet; when they're busy it can take
hours. The setup box tells you when it's waiting for them, and it carries on by itself. The map shows its progress; when
it's ready, it's in the city list: pick it and press **Save**. You can close the box and keep using the map
while it builds.

**From the command line** (more options):

```
python builder/build_city.py --name "Wellington City, New Zealand"
```

It finds the city's boundary on OpenStreetMap, downloads its roads, parks, beaches, coastline, place names and
addresses, and writes `web/cities/<city>/`. It then shows up in the setup box's city list. You can also open it
directly with `python server.py --city wellington-city`, or make it the default in `web/config.js`.

To map a square around the centre instead of the official boundary, add its width in km: `--around 40`.

**Tips**
- **Be specific**: `"Bath, England"`, `"Portland, Oregon"`. It lists the matches it found; if it picked the wrong one,
  run again with `--pick 2` (or `3`…), or use an exact OpenStreetMap boundary: `--relation 4266321`.
- **Too big?** Choose the city or a district, not a region or metro area. (`--force` lets you try anyway, at your own risk.)
- **Stopped halfway?** Run the same command again (or pick the city again in the setup box): finished downloads
  are kept in `cache/` and it carries on.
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
| **H** or the cog button | Set up: city, calendar, home and work, hidden events |
| **Esc** | Close whatever is open |

Hover an icon for its info; click it for the full card and links. Ended events drop off the map automatically.

**Hide an event**: click it, then **Hide from map** (or **Hide all repeats** for a repeating event). Hidden events
are listed at the bottom of the setup box (**H**), where **Show** puts them back.

**Your places** (the pink **+**): save spots you go to often, such as the gym, a favourite beach or a friend's house.
They stay on the map all the time, separate from your calendar.

## Troubleshooting

- **"Python isn't installed"**: install it from python.org (Windows: tick "Add python.exe to PATH"), then start again.
- **Mac: "No such file or directory"**: the file's location didn't come through. Type `bash` and a space again, drag
  `start.sh` in from Finder, then press Enter.
- **Mac: "CERTIFICATE_VERIFY_FAILED"** when you add your calendar or a city: in Finder, open **Applications**, then the
  **Python** folder, and double-click **Install Certificates.command**. Then start the map again.
- **"Port 8080 is busy"**: the map is probably already running. Or run `python server.py --port 8081`.
- **"That link didn't work"**: check you copied the whole *secret* iCal address, not the public or embed one.
- **A change in my calendar isn't showing yet**: the map re-reads every 5 minutes, but your calendar service may take a
  while to update the link (see *How fresh* above).
- **An event isn't on the map**: open its group in the sidebar; the row says why (no location, several matches,
  address not found). Add the suburb to the event's location, or save the spot as a place.
- **The map is blank**: make sure you started it with `start.bat` / `start.sh`, not by opening `index.html` directly.

## How it's put together

```
start.bat, start.sh   start the map (they run server.py)
server.py             tiny local web server; fetches your iCal link for the page and runs city builds
web/                  the map page (plain HTML, CSS and JavaScript, no build step)
  config.js           which city opens until you pick one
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
