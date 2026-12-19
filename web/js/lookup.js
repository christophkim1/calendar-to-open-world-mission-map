// Location lookup: LINZ addresses and OpenStreetMap place names, all from the page's own files.
// Mirrors scripts/test_lookup.py — keep the two in step.
window.Lookup = (() => {
  const ROAD_TYPES = { rd: 'road', st: 'street', ave: 'avenue', av: 'avenue', dr: 'drive', pl: 'place', cres: 'crescent',
    cr: 'crescent', tce: 'terrace', ter: 'terrace', hwy: 'highway', ln: 'lane', cl: 'close', ct: 'court', pde: 'parade',
    gr: 'grove', sq: 'square', blvd: 'boulevard', bvd: 'boulevard', wy: 'way', esp: 'esplanade', mt: 'mount', hts: 'heights' };
  const DIRECTIONS = { w: 'west', e: 'east', n: 'north', s: 'south', ext: 'extension' };
  // other names people use for a suburb, e.g. { 'cbd': 'auckland central' } — set per city in cities/<city>/city.js
  const SUBURB_ALIASES = Object.fromEntries(Object.entries(window.CITY.suburbAliases || {}).map(([k, v]) => [k.toLowerCase(), v.toLowerCase()]));
  const SEG = /^(?:(?:unit|flat|apt)\s*)?(?:([0-9a-z]+)\s*\/\s*)?(\d+)\s*([a-z])?(?:\s*-\s*(\d+)[a-z]?)?\s+(.+)$/;

  const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[."'’“”]/g, '').replace(/\s+/g, ' ').trim();
  const normRoad = s => {
    const w = norm(s).split(' ');
    if (w.length > 1 && DIRECTIONS[w[w.length - 1]]) w[w.length - 1] = DIRECTIONS[w[w.length - 1]];
    for (const i of [w.length - 1, w.length - 2]) if (i >= 1 && ROAD_TYPES[w[i]]) { w[i] = ROAD_TYPES[w[i]]; break; }
    return w.join(' ');
  };

  let idx = null, places = null;
  const bundles = new Map();
  const getJSON = p => fetch(p).then(r => { if (!r.ok) throw new Error(p); return r.json(); });

  let loading = null;
  function ready() {
    // a city built without addresses (--no-addresses) just has none: name lookup still works
    const noAddresses = { suburbs: [], bundle: [], roads: {} };
    return loading ||= (window.CITY.addresses?.source ? getJSON(`cities/${window.CITY.slug}/addresses/index.json`).catch(() => noAddresses)
      : Promise.resolve(noAddresses)).then(a => {
      const roads = new Map();
      for (const [r, subs] of Object.entries(a.roads)) {
        const k = normRoad(r);
        if (!roads.has(k)) roads.set(k, new Set());
        subs.forEach(s => roads.get(k).add(s));
      }
      idx = { suburbs: a.suburbs, bundle: a.bundle, roads, subNorm: new Map(a.suburbs.map((s, i) => [norm(s), i])),
        // for suggestions: every road (display name, normalised name, suburbs), sorted
        roadList: Object.entries(a.roads).map(([name, subs]) => ({ name, n: normRoad(name), subs })).sort((x, y) => x.n.localeCompare(y.n)) };
    });
  }

  // Address suggestions as you type ("12 quee" -> "12 Queen Street, Auckland Central").
  // Returns up to `limit` items: {label, lat, lon} for a real address, or {label, road:true} for a street.
  async function suggest(query, limit = 8) {
    await ready();
    const q = norm(query.split(',')[0]);
    const subQ = norm(query.split(',').slice(1).join(' ')).trim();
    const m = /^(?:([0-9a-z]+)\s*\/\s*)?(\d+)([a-z])?\s+(.*)$/.exec(q);
    const num = m ? m[2] : '', unit = m ? (m[1] || '') : '', suffix = m ? (m[3] || '').toUpperCase() : '';
    const roadQ = (m ? m[4] : q).trim();
    if (roadQ.length < 2) return [];
    const words = roadQ.split(' ');
    const matches = idx.roadList.filter(r => {
      const rw = r.n.split(' ');
      return words.every((w, i) => i === words.length - 1 ? rw.some(x => x.startsWith(w)) : rw.includes(w) || rw.some(x => x.startsWith(w)));
    }).sort((a, b) => (a.n.startsWith(roadQ) ? 0 : 1) - (b.n.startsWith(roadQ) ? 0 : 1));   // "mack…" before "Don Mackinnon…"
    // road + suburb pairs, preferring the suburb the user typed
    const pairs = [];
    for (const r of matches) for (const s of r.subs) {
      const sub = idx.suburbs[s];
      if (subQ && !norm(sub).startsWith(subQ)) continue;
      pairs.push({ r, s, sub });
      if (pairs.length >= 40) break;
    }
    if (!num) return pairs.slice(0, limit).map(p => ({ label: `${p.r.name}, ${p.sub}`, road: true, fill: `${p.r.name}, ${p.sub}` }));
    const exact = [], starts = [], near = [];
    for (const p of pairs.slice(0, 12)) {
      const all = (await rows(p.s)).filter(a => a[4] === p.r.name && a[1] != null);
      const hits = all.filter(([u, n, suf]) => String(n).startsWith(num) && (!unit || u.toLowerCase() === unit) &&
        (!suffix || suf.toUpperCase() === suffix) && (unit || !u))
        .sort((a, b) => a[1] - b[1] || a[2].localeCompare(b[2]));
      for (const [u, n, suf, , road, lat, lon] of hits)
        (String(n) === num ? exact : starts).push({ label: `${u ? u + '/' : ''}${n}${suf} ${road}, ${p.sub}`, lat, lon });
      if (!hits.length) {
        // typed number isn't registered: offer the closest numbers on the same side of the street
        const side = all.filter(a => !a[0] && a[1] % 2 === +num % 2).sort((a, b) => Math.abs(a[1] - num) - Math.abs(b[1] - num)).slice(0, 2);
        for (const [, n, suf, , road, lat, lon] of side) near.push({ label: `${n}${suf} ${road}, ${p.sub}`, lat, lon, note: `no ${num} on record` });
      }
      if (exact.length >= limit) break;
    }
    // real addresses first, then longer numbers ("70…"), then nearest-number alternatives
    return exact.concat(starts, near).slice(0, limit);
  }

  // place names (OpenStreetMap) — not used for calendar events; kept for saved places later
  async function readyPlaces() {
    if (places) return;
    const p = await getJSON(`cities/${window.CITY.slug}/places.json`);
    places = new Map(); placesLoose = new Map();
    const add = (m, k, v) => { if (!k) return; if (!m.has(k)) m.set(k, []); if (!m.get(k).includes(v)) m.get(k).push(v); };
    for (const [name, cat, lat, lon, suburb] of p.rows) {
      const v = { name, cat, lat, lon, suburb };
      add(places, norm(name), v);
      // loose keys: no spaces/punctuation, and the part before " - " ("Blue Door - Cafe & Bar" -> "bluedoor")
      add(placesLoose, compact(name), v);
      add(placesLoose, compact(name.split(/\s[-–|:]\s/)[0]), v);
    }
  }
  let placesLoose = null;
  const compact = s => norm(s).replace(/^the /, '').replace(/[^a-z0-9]/g, '');

  async function rows(i) {
    const b = idx.bundle[i];
    if (!bundles.has(b)) bundles.set(b, getJSON(`cities/${window.CITY.slug}/addresses/b${b}.json`));
    return (await bundles.get(b))[String(i)] || [];
  }

  function parse(text) {
    let segs = text.split(',').map(norm).filter(s => s && s !== 'new zealand' && s !== 'nz')
      .map(s => s.replace(/\b\d{4}\b/g, '').trim()).filter(Boolean);
    for (let k = 0; k < segs.length; k++) {
      const m = SEG.exec(segs[k]);
      if (m) return { unit: m[1] || '', num: +m[2], suffix: (m[3] || '').toUpperCase(), road: normRoad(m[5]),
        rest: segs.slice(k + 1).concat(segs.slice(0, k)) };
    }
    return null;
  }

  // -> {status:'match', lat, lon, label} | {status:'none'|'ambiguous'|'not_found', reason}
  async function address(text) {
    await ready();
    const p = parse(text);
    if (!p) return { status: 'none', reason: 'No street number' };
    const subs = idx.roads.get(p.road);
    if (!subs) return { status: 'not_found', reason: 'Address not found' };
    const named = p.rest.map(r => SUBURB_ALIASES[r] || r).map(r => idx.subNorm.get(r)).filter(i => i != null && subs.has(i));
    let hits = [];
    const sameRoad = [];          // every registered number on this road, for the nearby-number fallback
    for (const i of (named.length ? named : [...subs])) {
      for (const [u, n, suf, hi, road, lat, lon] of await rows(i)) {
        if (normRoad(road) !== p.road) continue;
        if (!u && !suf && n != null) sameRoad.push({ n, suburb: idx.suburbs[i], lat, lon });
        const inRange = n === p.num || (hi && n <= p.num && p.num <= hi);
        if (inRange && suf.toUpperCase() === p.suffix) hits.push({ suburb: idx.suburbs[i], u, lat, lon });
      }
    }
    if (!hits.length) {
      // Number not in LINZ (e.g. a business using an unallocated number): place it between the
      // nearest numbers on the same side of the same street, worked out separately for each suburb.
      const nearIn = (list, any) => {
        const side = list.filter(a => a.n % 2 === p.num % 2);
        const below = side.filter(a => a.n < p.num && (any || p.num - a.n <= 6)).sort((a, b) => b.n - a.n)[0];
        const above = side.filter(a => a.n > p.num && (any || a.n - p.num <= 6)).sort((a, b) => a.n - b.n)[0];
        if (below && above && (any ? Math.max(p.num - below.n, above.n - p.num) <= 6 : true))
          return { lat: below.lat + (above.lat - below.lat) * (p.num - below.n) / (above.n - below.n),
                   lon: below.lon + (above.lon - below.lon) * (p.num - below.n) / (above.n - below.n) };
        const close = [below, above].filter(Boolean).sort((a, b) => Math.abs(a.n - p.num) - Math.abs(b.n - p.num))[0];
        return close && (any || Math.abs(close.n - p.num) <= 2) ? { lat: close.lat, lon: close.lon } : null;
      };
      const bySuburb = new Map();
      for (const a of sameRoad) { if (!bySuburb.has(a.suburb)) bySuburb.set(a.suburb, []); bySuburb.get(a.suburb).push(a); }
      if (bySuburb.size > 1) {
        // the road runs through several suburbs and none was given: never guess — ask which one
        const options = [...bySuburb].map(([suburb, list]) => ({ suburb, ...(nearIn(list, false) || nearIn(list, true)) }))
          .filter(o => o.lat != null);
        if (options.length > 1) return { status: 'ambiguous', reason: `No ${p.num} on record and the road is in ${options.length} suburbs`, options, approx: true };
        if (options.length === 1) return { status: 'match', lat: options[0].lat, lon: options[0].lon, label: `${options[0].suburb} (approx.)`, approx: true };
      } else if (bySuburb.size === 1) {
        const [suburb, list] = [...bySuburb][0];
        const near = nearIn(list, false) || (named.length ? nearIn(list, true) : null);   // suburb given: nearest known number
        if (near) return { status: 'match', lat: near.lat, lon: near.lon, label: `${suburb} (approx.)`, approx: true };
      }
    }
    if (p.unit) {
      const exact = hits.filter(h => h.u.toLowerCase() === p.unit);
      hits = exact.length ? exact : (hits.filter(h => !h.u).length ? hits.filter(h => !h.u) : hits);
    } else hits = hits.filter(h => !h.u).length ? hits.filter(h => !h.u) : hits;
    if (!hits.length) return { status: 'not_found', reason: 'Address not found' };
    const spots = new Set(hits.map(h => `${h.lat.toFixed(4)},${h.lon.toFixed(4)}`));
    if (spots.size > 1) {
      // one option per suburb, so the person can confirm which one they meant
      const options = [...new Map(hits.map(h => [h.suburb, { suburb: h.suburb, lat: h.lat, lon: h.lon }])).values()];
      if (options.length === 1) {
        // several points for one address in one suburb (e.g. a building and its entrance): use their middle
        const lat = hits.reduce((s, h) => s + h.lat, 0) / hits.length, lon = hits.reduce((s, h) => s + h.lon, 0) / hits.length;
        return { status: 'match', lat, lon, label: hits[0].suburb };
      }
      return { status: 'ambiguous', reason: `Same address in ${options.length} suburbs`, options };
    }
    return { status: 'match', lat: hits[0].lat, lon: hits[0].lon, label: hits[0].suburb };
  }

  // name-only locations ("Starbucks", "Joe's Cafe"): one match pins, several (a franchise) do not
  async function place(text) {
    await readyPlaces();
    const name = norm(text.split(',')[0]);
    // also try without a bracketed part ("Auror (Britomart)") or a trailing "by …" ("The Reaper by Anastasis")
    const tries = [name, name.replace(/\s*\(.*?\)\s*/g, ' ').trim(), name.replace(/\s+by\s+.+$/, '').trim()];
    let found = null;
    for (const t of tries) {
      found = places.get(t) || places.get(t.replace(/^the /, '')) || placesLoose.get(compact(t));
      if (found) break;
    }
    if (!found) return { status: 'not_found', reason: 'Place not found' };
    if (found.length > 1) return { status: 'ambiguous', reason: `${found.length} places with this name` };
    const f = found[0];
    return { status: 'match', lat: f.lat, lon: f.lon, label: f.suburb || f.name, cat: f.cat };
  }

  // Address first (user's rule): if the location has a street address, only the address is used and
  // any place name in it is ignored. Only a location with no street number ("Victoria Park",
  // "Joe's Cafe") is looked up by name — and a name shared by several places is never pinned.
  async function resolve(text) {
    const a = await address(text);
    if (a.status !== 'none') return a;
    const p = await place(text);
    return p.status === 'not_found' ? { status: 'not_found', reason: 'No address, and the place name wasn’t found' } : p;
  }

  // Attach a suggestion drop-down to an <input>. Picking one stores its point on input.dataset (lat/lon).
  function attachSuggest(input) {
    // the list floats over whatever is below the box, like a normal drop-down
    const wrap = document.createElement('div');
    wrap.className = 'suggest-wrap';
    input.before(wrap); wrap.appendChild(input);
    const box = document.createElement('ul');
    box.className = 'suggest'; box.id = input.id + '-list'; box.setAttribute('role', 'listbox'); box.hidden = true;
    wrap.appendChild(box);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', box.id); input.setAttribute('aria-expanded', 'false');
    let items = [], active = -1, timer = 0, seq = 0;
    const close = () => { box.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
    const render = () => {
      box.innerHTML = '';
      items.forEach((it, i) => {
        const li = document.createElement('li');
        li.id = `${box.id}-${i}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === active));
        li.textContent = it.label;
        if (it.note) { const s = document.createElement('small'); s.textContent = ` — ${it.note}`; li.appendChild(s); }
        li.addEventListener('mousedown', ev => { ev.preventDefault(); pick(i); });
        li.addEventListener('mousemove', () => { if (active !== i) { active = i; mark(); } });
        box.appendChild(li);
      });
      box.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
      mark();
    };
    // highlight the active option without rebuilding the list
    const mark = () => {
      [...box.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
      if (active >= 0) { input.setAttribute('aria-activedescendant', `${box.id}-${active}`); box.children[active]?.scrollIntoView({ block: 'nearest' }); }
      else input.removeAttribute('aria-activedescendant');
    };
    const open = () => { if (items.length) { box.hidden = false; input.setAttribute('aria-expanded', 'true'); } };
    const pick = i => {
      const it = items[i]; if (!it) return;
      input.value = it.fill || it.label;
      if (it.lat != null) { input.dataset.lat = it.lat; input.dataset.lon = it.lon; input.dataset.picked = input.value; close(); }
      else { input.dataset.picked = ''; input.value = it.fill; input.setSelectionRange(0, 0); close(); }   // a street: type the number in front
    };
    const run = async () => {
      const my = ++seq;
      const res = await suggest(input.value).catch(() => []);
      if (my !== seq) return;
      items = res; active = -1; render();
    };
    input.addEventListener('input', () => { input.dataset.picked = ''; clearTimeout(timer); timer = setTimeout(run, 140); });
    input.addEventListener('keydown', ev => {
      if (box.hidden) {
        if (ev.key === 'ArrowDown' && items.length) { open(); active = 0; mark(); ev.preventDefault(); }   // reopen the list
        return;
      }
      if (ev.key === 'ArrowDown') { active = (active + 1) % items.length; mark(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { active = active <= 0 ? items.length - 1 : active - 1; mark(); ev.preventDefault(); }
      else if (ev.key === 'Enter') { pick(active >= 0 ? active : 0); ev.preventDefault(); }   // Enter takes the highlighted (or first) option
      else if (ev.key === 'Escape') { close(); ev.stopPropagation(); }
      else if (ev.key === 'Tab') close();
    });
    input.addEventListener('focus', () => { if (input.value && !input.dataset.picked) open(); });
    input.addEventListener('blur', () => setTimeout(close, 120));
  }
  // value of an input that may carry a picked suggestion's point
  const pickedPoint = input => (input.dataset.picked && input.dataset.picked === input.value)
    ? { lat: +input.dataset.lat, lon: +input.dataset.lon } : null;

  return { ready, address, place, resolve, norm, suggest, attachSuggest, pickedPoint };
})();
