// Mission Map: the styled city map. Which city: web/config.js; its settings: web/cities/<city>/city.js.
// All map data is the artifact's own files (artifacts cannot load from other sites).
{
  const C = {
    sea: '#35a6c6', shallow: '#7fd0e2', land: '#e3e6e9', lake: '#35a6c6',
    park: '#a9c79c', forest: '#97b98b', golf: '#b5d1a3', sand: '#ead39a',
    road: '#ffffff', major: '#fff1d6', casing: '#c3ccd3', border: '#ffffff',
  };
  const CITY = window.CITY;
  const DATA = `cities/${CITY.slug}/`;
  const HOME_VIEW = { center: CITY.center, zoom: CITY.zoom, pitch: 0, bearing: 0 };
  const DETAIL_ZOOM = 11;            // below this, only the overview layer is drawn
  const statusEl = document.getElementById('status');
  const setStatus = t => { statusEl.textContent = t; };
  const empty = () => ({ type: 'FeatureCollection', features: [] });
  const getJSON = p => fetch(p).then(r => { if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.json(); });

  // ---------- HUD: clock, rail ----------
  const clockEl = document.getElementById('clock');
  const tick = () => {
    clockEl.textContent = new Date().toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  };
  tick(); setInterval(tick, 15000);

  const ICONS = {
    nav: 'M12 2 4 21l8-4 8 4z',
    work: 'M9 4h6a2 2 0 0 1 2 2v1h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h3V6a2 2 0 0 1 2-2zm0 3h6V6H9z',
    money: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zm1 3h-2v1.1c-1.5.3-2.5 1.3-2.5 2.6 0 1.6 1.3 2.2 3 2.6 1.3.3 1.6.6 1.6 1s-.5.8-1.4.8c-1 0-1.7-.4-2.2-1L8 14.4c.6.8 1.6 1.3 3 1.5V17h2v-1.1c1.6-.3 2.6-1.3 2.6-2.7 0-1.6-1.2-2.2-3-2.6-1.3-.3-1.6-.6-1.6-1s.4-.7 1.2-.7c.8 0 1.4.3 1.9.8l1.4-1.3c-.6-.7-1.4-1.1-2.5-1.3z',
    gym: 'M2 10h2V8h3v8H4v-2H2zm20 0h-2V8h-3v8h3v-2h2zM8 11h8v2H8z',
    food: 'M7 2h1v7a2 2 0 0 1-1 1.7V22H5V10.7A2 2 0 0 1 4 9V2h1v5h.8V2h.9v5H7zm10 0c1.7 0 3 2.2 3 5s-1 4.2-2 4.7V22h-2V2z',
    car: 'M5 11l1.6-4.2A2 2 0 0 1 8.5 5.5h7a2 2 0 0 1 1.9 1.3L19 11a2 2 0 0 1 2 2v4h-2v2h-3v-2H8v2H5v-2H3v-4a2 2 0 0 1 2-2zm2.2 0h9.6l-1.2-3.5H8.4zM6.5 15a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6zm11 0a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z',
    shopping: 'M6 7h12l1 14H5zm3 0a3 3 0 0 1 6 0h-1.6a1.4 1.4 0 0 0-2.8 0z',
    social: 'M8 11a3 3 0 1 1 0-6 3 3 0 0 1 0 6zm8 0a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM2 19c0-3 2.7-5 6-5s6 2 6 5zm12.5 0c0-1.6-.6-3-1.7-4 .9-.6 2-1 3.2-1 3.3 0 6 2 6 5z',
    health: 'M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z',
    travel: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z',
    home: 'M12 3 2 11.5h3V21h5.5v-6h3v6H19v-9.5h3z',
    list: 'M4 5h3v3H4zm5 .5h11v2H9zM4 10.5h3v3H4zm5 .5h11v2H9zM4 16h3v3H4zm5 .5h11v2H9z',
    gear: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm-1.5-6h3l.5 2.6 1.8.8 2.2-1.5 2.1 2.1-1.5 2.2.8 1.8 2.6.5v3l-2.6.5-.8 1.8 1.5 2.2-2.1 2.1-2.2-1.5-1.8.8-.5 2.6h-3l-.5-2.6-1.8-.8-2.2 1.5-2.1-2.1 1.5-2.2-.8-1.8L2.5 13.5v-3l2.6-.5.8-1.8-1.5-2.2 2.1-2.1 2.2 1.5 1.8-.8z',
  };
  window.MM_ICONS = ICONS;
  const RAIL = [['nav', 'Recenter'], ['work', 'Work'], ['food', 'Food & drink'], ['gym', 'Gym & sport'],
    ['money', 'Money'], ['shopping', 'Shopping'], ['social', 'Social'], ['health', 'Health'], ['travel', 'Travel']];
  const rail = document.getElementById('rail');
  ICONS.main = 'M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2l-6.1 3.4 1.4-6.8L2.2 9.1l6.9-.8z';
  ICONS.side = 'M5 3h2v18H5zm3 1h11l-2.5 4L19 12H8z';
  ICONS.else = 'M5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm7 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z';
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`;
  ICONS.places = 'M6 2h12a1 1 0 0 1 1 1v19l-7-4.6L5 22V3a1 1 0 0 1 1-1z';
  ICONS.confirm = 'M9.8 2h4.4l-.7 13.5h-3zM12 17.3a2.35 2.35 0 1 1 0 4.7 2.35 2.35 0 0 1 0-4.7z';   // exclamation mark
  // the rail: three mission groups and your places, always visible (the pink + sits on its own below it)
  rail.innerHTML = [['main', 'Main missions'], ['side', 'Side missions'], ['else', 'Other'], ['places', 'Your places'], ['confirm', 'Confirmation needed']].map(([g, label]) =>
    `<button type="button" class="group-btn${g === 'confirm' ? ' alert' : ''}" data-group="${g}" aria-expanded="false" aria-controls="side"${g === 'confirm' ? ' hidden' : ''}>` +
    `${svg(g)}<span class="g-label">${label}</span><span class="g-count" id="count-${g}"></span></button>`).join('');
  // the settings square and the pink "add a place" square, side by side just under the rail
  const underRail = ['open-settings', 'add-place'].map(id => document.getElementById(id));
  const placeAdd = () => { for (const b of underRail) b.style.top = (rail.getBoundingClientRect().bottom + 8) + 'px'; };
  placeAdd(); addEventListener('resize', placeAdd); document.fonts?.ready.then(placeAdd);
  new ResizeObserver(placeAdd).observe(rail);

  // ---------- map ----------
  const roadWidth = (scale) => ['interpolate', ['exponential', 1.6], ['zoom'],
    8, ['*', scale, ['match', ['get', 'c'], 0, 1.6, 1, 1.4, 2, 1.1, 3, 0.8, 4, 0.5, 0.3]],
    16, ['*', scale, ['match', ['get', 'c'], 0, 18, 1, 15, 2, 12, 3, 10, 4, 8, 6]]];

  const style = {
    version: 8,
    sources: {
      land: { type: 'geojson', data: empty() },
      mask: { type: 'geojson', data: empty() },
      overview: { type: 'geojson', data: empty() },
      detail: { type: 'geojson', data: empty() },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': C.sea } },
      // soft lighter water hugging every coast, like shallows
      { id: 'shallows', type: 'line', source: 'land', filter: ['==', ['get', 'k'], 'land'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': C.shallow, 'line-opacity': 0.75,
          'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 6, 12, 26, 16, 90],
          'line-blur': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 6, 12, 24, 16, 80] } },
      { id: 'land', type: 'fill', source: 'land', filter: ['==', ['get', 'k'], 'land'], paint: { 'fill-color': C.land } },
      { id: 'lakes', type: 'fill', source: 'land', filter: ['==', ['get', 'k'], 'lake'], paint: { 'fill-color': C.lake } },
      { id: 'green-o', type: 'fill', source: 'overview', maxzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'green'], paint: { 'fill-color': C.park } },
      { id: 'sand-o', type: 'fill', source: 'overview', maxzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'beach'], paint: { 'fill-color': C.sand } },
      { id: 'green-d', type: 'fill', source: 'detail', minzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'green'],
        paint: { 'fill-color': ['match', ['get', 'c'], 'forest', C.forest, 'scrub', C.forest, 'golf', C.golf, C.park], 'fill-opacity': 0.9 } },
      { id: 'sand-d', type: 'fill', source: 'detail', minzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'beach'], paint: { 'fill-color': C.sand } },
      // everything beyond the city boundary is painted as open sea
      { id: 'outside', type: 'fill', source: 'mask', paint: { 'fill-color': C.sea } },
      { id: 'border', type: 'line', source: 'mask',
        paint: { 'line-color': C.border, 'line-opacity': 0.85, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.5, 14, 3] } },
      { id: 'casing-o', type: 'line', source: 'overview', maxzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.casing, 'line-width': roadWidth(1.5) } },
      { id: 'roads-o', type: 'line', source: 'overview', maxzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['<=', ['get', 'c'], 2], C.major, C.road], 'line-width': roadWidth(1) } },
      { id: 'casing-d', type: 'line', source: 'detail', minzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': C.casing, 'line-width': roadWidth(1.45) } },
      { id: 'roads-d', type: 'line', source: 'detail', minzoom: DETAIL_ZOOM, filter: ['==', ['get', 'k'], 'road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['<=', ['get', 'c'], 2], C.major, C.road], 'line-width': roadWidth(1) } },
    ],
  };

  const map = new maplibregl.Map({
    container: 'map', style, ...HOME_VIEW,
    minZoom: CITY.minZoom ?? 8.3, maxZoom: 17.5, maxPitch: 60,
    maxBounds: CITY.bounds,
    attributionControl: false, dragRotate: true,
  });
  window.missionMap = map;   // later phases add pins to this map
  document.title = `${CITY.name} · Mission Map`;
  const credit = document.getElementById('credit');
  credit.textContent = 'Map data © ';
  (CITY.credits || []).forEach(([label, href], i) => {
    if (i) credit.append(' · ');
    const a = document.createElement('a');
    a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = label;
    credit.append(a);
  });

  // Info boxes sit beside their icon (like the game), follow it as the map moves, and only one is ever open.
  const boxes = new Set();
  function placeBox(box) {
    const icon = box._icon;
    const narrow = innerWidth <= 600;
    if (!icon || !icon.isConnected || narrow || !box.classList.contains('on')) {
      box.classList.remove('anchored'); box.style.left = box.style.top = ''; return;
    }
    const r = (icon.querySelector('.face') || icon).getBoundingClientRect();
    const w = box.offsetWidth, h = box.offsetHeight, gap = 26;   // clears the locked ring
    let left = r.right + gap;
    if (left + w > innerWidth - 12) left = r.left - gap - w;            // no room on the right: go left of the icon
    left = Math.max(12, left);
    const top = Math.min(Math.max(64, r.top + r.height / 2 - 28), innerHeight - h - 12);
    box.classList.add('anchored');
    box.style.left = left + 'px'; box.style.top = top + 'px';
  }
  window.MMBox = {
    // show `box` beside `icon` (or in its usual corner when icon is null), closing any other info box
    open(box, icon) {
      for (const b of boxes) if (b !== box && b.classList.contains('on')) b.dispatchEvent(new CustomEvent('mm-close'));
      boxes.add(box); box._icon = icon || null; placeBox(box);
    },
  };
  map.on('move', () => boxes.forEach(placeBox));
  addEventListener('resize', () => boxes.forEach(placeBox));

  // ---------- data loading ----------
  let grid = null;
  const loadedCells = new Map();      // name -> features
  const pending = new Set();

  const refreshDetail = () => {
    const feats = [];
    for (const f of loadedCells.values()) feats.push(...f);
    map.getSource('detail').setData({ type: 'FeatureCollection', features: feats });
  };

  const loadVisibleCells = async () => {
    if (!grid || map.getZoom() < DETAIL_ZOOM - 0.5) return;
    const b = map.getBounds();
    const [W, S] = grid.bbox, cell = grid.cell;
    const r0 = Math.floor((b.getSouth() - S) / cell) - 1, r1 = Math.floor((b.getNorth() - S) / cell) + 1;
    const c0 = Math.floor((b.getWest() - W) / cell) - 1, c1 = Math.floor((b.getEast() - W) / cell) + 1;
    const want = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const n = `${r}_${c}`;
      if (grid.has.has(n) && !loadedCells.has(n) && !pending.has(n)) want.push(n);
    }
    if (!want.length) return;
    want.forEach(n => pending.add(n));
    const got = await Promise.allSettled(want.map(n => getJSON(`${DATA}map/cells/${n}.json`)));
    got.forEach((g, i) => {
      pending.delete(want[i]);
      if (g.status === 'fulfilled') loadedCells.set(want[i], g.value.features);
    });
    refreshDetail();
  };

  // place-name labels as HTML so they can use the HUD font (no remote glyphs needed)
  const labelMarkers = [];
  const LABEL_MIN_ZOOM = { city: 8, town: 9.5, island: 9.5, suburb: 11.5, village: 11, neighbourhood: 13.5, islet: 13 };
  const updateLabels = () => {
    const z = map.getZoom();
    for (const { el, min } of labelMarkers) el.style.display = z >= min ? '' : 'none';
  };
  const addLabels = (features) => {
    for (const f of features) {
      if (f.properties.k !== 'label') continue;
      const cls = f.properties.c;
      const el = document.createElement('div');
      el.className = `place ${['neighbourhood', 'islet', 'village'].includes(cls) ? 'small' : cls}`;
      el.textContent = f.properties.n;
      new maplibregl.Marker({ element: el }).setLngLat(f.geometry.coordinates).addTo(map);
      labelMarkers.push({ el, min: LABEL_MIN_ZOOM[cls] ?? 12 });
    }
    updateLabels();
  };

  map.on('load', async () => {
    try {
      const [land, mask, overview, index] = await Promise.all(
        ['land', 'mask', 'overview', 'index'].map(n => getJSON(`${DATA}map/${n}.json`)));
      map.getSource('land').setData(land);
      map.getSource('mask').setData(mask);
      map.getSource('overview').setData(overview);
      grid = { bbox: index.bbox, cell: index.cell, has: new Set(index.cells) };
      addLabels(overview.features);
      setStatus('');
      loadVisibleCells();
    } catch (e) {
      setStatus('Map data could not load. Try refreshing the page.');
      console.error(e);
    }
  });
  map.on('moveend', loadVisibleCells);
  map.on('zoom', updateLabels);

  // ---------- street name pill ----------
  const streetEl = document.getElementById('street');
  map.on('mousemove', (e) => {
    const p = e.point;
    const hits = map.queryRenderedFeatures([[p.x - 6, p.y - 6], [p.x + 6, p.y + 6]],
      { layers: ['roads-d', 'roads-o'].filter(id => map.getLayer(id)) });
    const named = hits.find(h => h.properties.n);
    if (named) { streetEl.textContent = named.properties.n; streetEl.classList.add('on'); }
    else streetEl.classList.remove('on');
  });
  map.on('mouseout', () => streetEl.classList.remove('on'));

  // ---------- controls ----------
  const recenter = () => map.flyTo({ ...HOME_VIEW, pitch: map.getPitch() > 5 ? 50 : 0, duration: 1200 });
  const viewLabel = document.querySelector('#k-view span');
  const toggleView = () => {
    const tilted = map.getPitch() > 5;
    map.easeTo({ pitch: tilted ? 0 : 50, duration: 700 });
    viewLabel.textContent = tilted ? '3D view' : '2D view';
  };
  document.getElementById('k-recenter').addEventListener('click', recenter);
  document.getElementById('k-view').addEventListener('click', toggleView);
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'r') recenter();
    else if (k === 'v') toggleView();
  });
}
