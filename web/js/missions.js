// Mission Map: calendar events (from private iCal links), home and work as pins, mission sidebar and cards.
{
  const map = window.missionMap;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const AIRPORT = window.CITY.airport;      // flights pin here (null when the city has no airport)
  const use = () => Promise.resolve(null);   // no hosted storage or AI here: settings live in this browser
  const ICON = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${window.MM_ICONS[k] || window.MM_ICONS.social}"/></svg>`;

  // ---------- settings (home / work / calendar), saved in the page's private storage ----------
  let db = null, uid = null;
  // home, work and confirmed suburbs belong to one city (settings.byCity[slug]); calendars, email, demo and
  // hidden events are the same whichever city you're looking at
  const SLUG = window.CITY.slug;
  let settings = { home: null, work: null, confirmed: {}, calendars: [], email: '', demo: false, hidden: {}, byCity: {} };
  const LS = 'mm-settings';
  async function loadSettings() {
    try { const s = JSON.parse(localStorage.getItem(LS) || 'null'); if (s) settings = { ...settings, ...s }; } catch {}
    if ((settings.home || settings.work) && !settings.byCity?.[SLUG] && SLUG === 'auckland')      // saved before cities had their own
      settings.byCity = { ...settings.byCity, auckland: { home: settings.home, work: settings.work, confirmed: settings.confirmed } };
    const mine = settings.byCity?.[SLUG] || {};
    settings.home = mine.home || null; settings.work = mine.work || null; settings.confirmed = mine.confirmed || {};
    settings.hidden = settings.hidden || {};
    try {
      const [d, u] = await Promise.all([use('db'), use('user')]);
      if (d && u) {
        db = d; uid = await u.id();
        const snap = await db.collection('data/users/' + uid).doc('settings').get();
        if (snap.exists) settings = { ...settings, ...snap.data() };
      }
    } catch (e) { console.warn('settings storage unavailable', e); }
  }
  async function saveSettings() {
    settings.byCity = { ...settings.byCity, [SLUG]: { home: settings.home, work: settings.work, confirmed: settings.confirmed } };
    const { home, work, confirmed, ...keep } = settings;
    try { localStorage.setItem(LS, JSON.stringify(keep)); } catch {}
    if (db && uid) {
      try { await db.collection('data/users/' + uid).doc('settings').set({ ...settings }); } catch (e) { console.warn(e); }
    }
  }

  // ---------- calendar ----------
  let mcp = null;
  const pad = n => String(n).padStart(2, '0');
  const localISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  const dayStart = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const parseDate = s => s.dateTime ? new Date(s.dateTime) : (() => { const [y, m, d] = s.date.split('-').map(Number); return new Date(y, m - 1, d); })();

  // Demo mode: a made-up week of events at real places in this city (from its places list), so you can try
  // the map or film it without showing your own calendar. Same events all day; new ones each day.
  async function demoEvents() {
    const data = await fetch(`cities/${window.CITY.slug}/places.json`).then(r => r.json());
    const count = new Map();
    for (const r of data.rows) count.set(r[0].toLowerCase(), (count.get(r[0].toLowerCase()) || 0) + 1);
    const unique = cat => data.rows.filter(r => r[1] === cat && count.get(r[0].toLowerCase()) === 1 && r[0].length < 32);
    let seed = Number(localISO(dayStart()).slice(0, 10).replace(/-/g, ''));
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = a => a.length ? a[Math.floor(rnd() * a.length)] : null;
    const people = ['Sam Lee', 'Mia Chen', 'Jordan Park', 'Ava Walker', 'Leo Patel', 'Noah Kim', 'Ella Brown', 'Zoe Martin'];
    const plans = [['food', 'Coffee with'], ['food', 'Lunch with'], ['gym', 'Training'], ['shopping', 'Shopping'],
      ['social', 'Catch up with'], ['food', 'Dinner with'], ['health', 'Appointment'], ['social', 'Movie with']];
    const t = (d, h, m = 0) => { const x = dayStart(); x.setDate(x.getDate() + d); x.setHours(h, m); return { dateTime: x.toISOString() }; };
    const out = [];
    for (let d = 0; d < 6; d++) for (let k = 0; k < (d === 0 ? 4 : 2); k++) {
      const [cat, verb] = pick(plans);
      const place = pick(unique(cat)) || pick(unique('food'));
      if (!place) continue;
      const who = /with$/.test(verb) ? pick(people) : '';
      const h = 8 + Math.floor(rnd() * 12);
      out.push({ id: `demo-${d}-${k}`, summary: who ? `${verb} ${who}` : verb, location: place[0],
        start: t(d, h), end: t(d, h + 1), attendees: who ? [{ email: who.toLowerCase().replace(' ', '.') + '@example.com', displayName: who }] : [] });
    }
    return out.sort((x, y) => x.start.dateTime.localeCompare(y.start.dateTime));
  }

  // Your calendars' private iCal links, read through the local server (browsers can't read them directly)
  async function fetchEvents() {
    if (settings.demo) return demoEvents();
    const links = (settings.calendars || []).filter(Boolean);
    if (!links.length) throw Object.assign(new Error('no calendar'), { code: 'no_calendar' });
    const from = dayStart().getTime(), to = from + 7 * 864e5;
    const lists = await Promise.all(links.map(async link => {
      const r = await fetch('/api/ics?url=' + encodeURIComponent(link));
      if (!r.ok) throw Object.assign(new Error(await r.text()), { code: 'ics' });
      return ICal.events(await r.text(), from, to, settings.email);
    }));
    return lists.flat().sort((a, b) => (a.start.dateTime || a.start.date).localeCompare(b.start.dateTime || b.start.date));
  }

  // ---------- classifying events ----------
  const CATS = [
    ['travel', /\b(flight|fly|airport)\b|\b[A-Z]{2}\s?\d{2,4}\b/],
    ['gym', /\b(gym|workout|training|run|yoga|pilates|swim|crossfit|leg day)\b/i],
    ['food', /\b(lunch|dinner|breakfast|brunch|coffee|cafe|drinks|restaurant|eat)\b/i],
    ['health', /\b(doctor|dentist|physio|gp|clinic|hospital|appointment|checkup|check-up)\b/i],
    ['money', /\b(bank|pay|rent|invoice|tax|accountant)\b/i],
    ['car', /\b(car|wof|mechanic|service|tyre|rego)\b/i],
    ['shopping', /\b(shop|shopping|buy|pick ?up|mall)\b/i],
    ['work', /\b(meeting|work|interview|call|sync|standup|client|internship|shift|content)\b/i],
  ];
  const categoryOf = (e, placeCat) => {
    const t = `${e.summary || ''} ${e.location || ''}`;
    for (const [k, re] of CATS) if (re.test(t)) return k;
    return placeCat && window.MM_ICONS[placeCat] ? placeCat : 'social';
  };
  const isOnline = e => !!(e.hangoutLink || e.conferenceData?.entryPoints?.length ||
    /\b(zoom|google meet|meet\.google|teams|microsoft teams|webex|online)\b/i.test(e.location || ''));
  const isFlight = e => /\bflight\b/i.test(e.summary || '') || /\b(NZ|QF|JQ|VA|EK|SQ|AA|UA)\s?\d{2,4}\b/.test(e.summary || '');
  const myStatus = e => (e.attendees || []).find(a => a.self)?.responseStatus;
  const isWFH = (events, day) => events.some(e => sameDay(parseDate(e.start), day) &&
    ((e.eventType === 'WORKING_LOCATION' && e.workingLocationProperties?.type === 'homeOffice') ||
     (!e.start.dateTime && /\bwfh\b|work(ing)? from home/i.test(e.summary || ''))));

  async function placeEvent(e, all) {
    const start = parseDate(e.start);
    if (isOnline(e)) {
      const weekend = start.getDay() === 0 || start.getDay() === 6;
      const where = (weekend || isWFH(all, start)) ? 'home' : 'work';
      const s = settings[where];
      return s ? { status: 'match', lat: s.lat, lon: s.lon, label: where === 'home' ? 'Home (online)' : 'Work (online)' }
               : { status: 'none', reason: `Online — set your ${where} address` };
    }
    if (isFlight(e) && AIRPORT) return { status: 'match', ...AIRPORT };
    const loc = (e.location || '').trim();
    if (!loc) return { status: 'none', reason: 'No location' };
    if (/^home$/i.test(loc) && settings.home) return { status: 'match', lat: settings.home.lat, lon: settings.home.lon, label: 'Home' };
    if (/^(work|office)$/i.test(loc) && settings.work) return { status: 'match', lat: settings.work.lat, lon: settings.work.lon, label: 'Work' };
    const r = await Lookup.resolve(loc);
    // the same address in more than one suburb: use the suburb you confirmed before, otherwise ask
    if (r.status === 'ambiguous' && r.options?.length > 1) {
      const pick = r.options.find(o => o.suburb === settings.confirmed?.[confirmKey(loc)]);
      if (pick) return { status: 'match', lat: pick.lat, lon: pick.lon, label: pick.suburb };
      return { status: 'confirm', reason: 'Confirm the suburb', options: r.options };
    }
    return r;
  }
  const confirmKey = loc => loc.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  // initials: AL; clashing first names -> AdL / AnL; identical names -> A, AL, AdL, AdL2...
  // Who an event is "with": its first guest, or failing that a name taken from the title
  // ("Sam Lee", "Coffee with Sam Ng"), or failing that the title itself ("Book Club" -> BC).
  const titleName = e => {
    let t = (e.summary || '').replace(/[^\p{L}\p{N}\s'<>&-]/gu, ' ').replace(/\s+/g, ' ').trim();
    // "Nathan James <> Alex - Planning" -> "Nathan James"
    if (t.includes('<>')) t = t.split('<>')[0].trim();
    const m = /\bwith\s+([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+)?)/u.exec(t);
    if (m) return m[1];
    const at = /\bat\s+([A-Z][\p{L}-]+)['’]s\b/u.exec(e.summary || '');      // "Movie at Alesha's" -> Alesha
    if (at) return at[1];
    t = t.split(/\s-\s/)[0];
    const words = t.split(/\s+/).filter(w => /^\p{L}/u.test(w));
    return words.length ? words.join(' ') : 'Event';
  };
  // Is this a meetup with a person? Then its pin shows initials instead of a symbol.
  const NOT_NAMES = /^(weekly|daily|monthly|family|team|church|movie|work|consult|planning|meeting|reflection|block|lunch|dinner|breakfast|brunch|coffee|class|lecture|study|gym|training|event|party|christmas|birthday|personal|attn)$/i;
  const isPerson = e => {
    const t = (e.summary || '').trim();
    if ((e.attendees || []).some(a => !a.self && !a.resource)) return true;
    if (/<>/.test(t) || /\bwith\s+[A-Z]/.test(t) || /\bat\s+[A-Z][\p{L}-]+['’]s\b/u.test(t)) return true;
    // a bare name: "Sam Lee", "Mia Chen" (capitalised words, not ALL CAPS, not common words)
    const words = t.split(/\s+/);
    return words.length >= 1 && words.length <= 3 && words.every(w => /^[A-Z][a-z\p{Ll}'’-]+$/u.test(w) && !NOT_NAMES.test(w)) &&
      !CATS.some(([, re]) => re.test(t));
  };
  const whoKey = e => {
    const g = (e.attendees || []).find(a => !a.self && !a.resource);
    return g ? (g.email || g.displayName || '').toLowerCase() : 'title:' + titleName(e).toLowerCase();
  };
  function buildInitials(events) {
    const people = [];
    const seen = new Set();
    const addPerson = (key, name) => { if (!seen.has(key)) { seen.add(key); people.push({ key, name }); } };
    for (const e of events) {
      const guests = (e.attendees || []).filter(a => !a.self && !a.resource);
      for (const a of guests) addPerson((a.email || a.displayName || '').toLowerCase(),
        (a.displayName || a.email.split('@')[0].replace(/[._-]+/g, ' ')).trim());
      if (!guests.length) addPerson('title:' + titleName(e).toLowerCase(), titleName(e));
    }
    const out = new Map(), groups = new Map();
    for (const p of people) {
      const parts = p.name.split(/\s+/).filter(Boolean);
      p.first = parts[0] || '?'; p.last = parts.length > 1 ? parts[parts.length - 1] : '';
      p.base = (p.first[0] + (p.last[0] || '')).toUpperCase();
      if (!groups.has(p.base)) groups.set(p.base, []);
      groups.get(p.base).push(p);
    }
    for (const group of groups.values()) {
      if (group.length === 1) { out.set(group[0].key, group[0].base); continue; }
      const byName = new Map();
      for (const p of group) { const n = p.name.toLowerCase(); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(p); }
      const firsts = [...new Set(group.map(p => p.first.toLowerCase()))];
      for (const same of byName.values()) {
        const p0 = same[0], L = (p0.last[0] || '').toUpperCase();
        let k = 2;
        while (k < p0.first.length && firsts.filter(f => f.slice(0, k) === p0.first.toLowerCase().slice(0, k)).length > 1) k++;
        // first letter + the letter where the clashing first names part ways: Adam/Anna -> AdL/AnL, Daniel/Daniela -> D/Da (see below)
        let ext = firsts.length > 1 ? p0.first[0].toUpperCase() + (p0.first[k - 1] || '').toLowerCase() + L : null;
        // near-identical first names (they share more than the first letter): the one first alphabetically keeps
        // the plain initials, the others get the extra letter — Daniel -> D, Daniela -> Da
        if (ext && k > 2) {
          const mine = p0.first.toLowerCase();
          const rivals = firsts.filter(f => f.slice(0, k - 1) === mine.slice(0, k - 1)).sort();
          if (rivals[0] === mine) ext = p0.base;
        }
        const seq = same.length === 1 ? [ext || p0.base] : [p0.first[0].toUpperCase(), p0.base, p0.first[0].toUpperCase() + p0.first.slice(1, 2).toLowerCase() + L];
        same.forEach((p, i) => out.set(p.key, i < seq.length ? seq[i] : `${seq[seq.length - 1]}${i - seq.length + 2}`));
      }
    }
    return out;
  }

  // ---------- one-line sentence under the title ----------
  const GENERIC = {
    work: 'Show up prepared and on time.', food: 'Grab a table before the rush.', gym: "Leg day. Don't skip it.",
    health: 'Arrive a few minutes early to check in.', money: 'Have your details ready.', car: 'Allow time for the drive.',
    shopping: 'Make a list before you go.', travel: 'Leave early. Check in before the gate closes.', social: 'Catch up and enjoy it.',
  };
  // Claude writes one mission-style line per event (cached privately); the rules below are the fallback
  let summaries = {};           // summaryKey -> sentence
  let sampler, summarizing = false;
  const hash = s => { let h = 5381; for (const c of s) h = ((h << 5) + h + c.codePointAt(0)) | 0; return (h >>> 0).toString(36); };
  const summaryKey = e => e.id + ':' + hash(`${e.summary || ''}|${e.description || ''}|${e.location || ''}`);
  const sentence = (e, cat) => {
    const s = summaries[summaryKey(e)];
    if (s) return s;
    const d = (e.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (d) { const first = d.split(/(?<=[.!?])\s/)[0]; return first.length > 140 ? first.slice(0, 137) + '…' : first; }
    return GENERIC[cat] || GENERIC.social;
  };

  // ---------- state ----------
  let missions = [];       // {e, cat, start, end, allDay, where, group, status, initials, guests}
  let markers = [];
  let selected = null;
  const fmtTime = d => d.toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  const fmtDay = d => sameDay(d, new Date()) ? 'Today' : d.toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' });
  const until = d => {
    const m = Math.round((d - Date.now()) / 60000);
    if (m <= 0) return '';
    return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim() : '';
  };

  async function build(events) {
    const initials = buildInitials(events);
    const now = new Date(), today = dayStart();
    const list = [];
    for (const e of events) {
      if (e.eventType === 'WORKING_LOCATION') continue;
      if (settings.hidden[e.id] || settings.hidden['uid:' + e.uid]) continue;        // hidden from the map (H to show again)
      const start = parseDate(e.start), end = parseDate(e.end || e.start), allDay = !e.start.dateTime;
      const where = await placeEvent(e, events);
      const cat = categoryOf(e, where.cat);
      const guests = (e.attendees || []).filter(a => !a.self && !a.resource);
      const declined = e.status === 'cancelled' || myStatus(e) === 'declined';
      const pinned = where.status === 'match';
      // by date: today -> main, rest of the week -> side; all-day events -> everything else.
      // Events that can't be pinned stay in their group, with the reason shown on the row.
      let group;
      if (allDay) group = 'else';
      else if (sameDay(start, today)) group = 'main';
      else group = 'side';
      list.push({ e, cat, start, end, allDay, where, group, pinned, declined, confirm: where.status === 'confirm',
        tentative: myStatus(e) === 'tentative', done: end <= now, guests,
        person: isPerson(e), initials: initials.get(whoKey(e)) || '' });
    }
    const next = list.filter(m => m.group === 'main' && !m.declined && m.end > now).sort((a, b) => a.start - b.start)[0];
    if (next) next.next = true;
    missions = list;
  }

  // ---------- pins ----------
  // meetups show the person's initials, everything else its category symbol
  const face = (m, kind = 'mission') => (m && m.person && m.initials)
    ? `<span class="ini${m.initials.length > 2 ? ' long' : ''}">${esc(m.initials)}</span>`
    : ICON(kind === 'home' ? 'home' : kind === 'work' ? 'work' : m.cat);
  function pinEl(m, kind) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `pin ${kind}`;
    if (!m) el.setAttribute('aria-label', kind === 'home' ? 'Home' : 'Work');
    if (m) {
      el.dataset.id = m.e.id;
      el.classList.add(m.declined ? 'declined' : m.group === 'main' ? 'today' : 'later');
      if (m.tentative) el.classList.add('tentative');
      if (m.next) el.classList.add('next');
      if (m.done) el.classList.add('done');
      el.setAttribute('aria-label', `${m.e.summary || 'Event'}, ${fmtDay(m.start)} ${m.allDay ? '' : fmtTime(m.start)}`);
    }
    el.innerHTML = `<span class="ring"></span><span class="face">${face(m, kind)}</span>`;
    return el;
  }

  function drawPins() {
    markers.forEach(mk => mk.remove());
    markers = [];
    const spots = new Map();
    const place = (el, lon, lat, onClick, onHover) => {
      const key = `${lon.toFixed(4)},${lat.toFixed(4)}`;
      const n = spots.get(key) || 0; spots.set(key, n + 1);
      const offset = n ? [Math.cos(n * 2.1) * 22, Math.sin(n * 2.1) * 22] : [0, 0];   // fan out pins on the same spot
      const label = el.getAttribute('aria-label');
      const mk = new maplibregl.Marker({ element: el, anchor: 'bottom', offset }).setLngLat([lon, lat]).addTo(map);
      if (label) el.setAttribute('aria-label', label);   // the map library overwrites it with "Map marker"; no title, so no browser tooltip over the info box
      el.addEventListener('click', ev => { ev.stopPropagation(); onClick(); });
      if (onHover) { el.addEventListener('mouseenter', () => onHover(true)); el.addEventListener('mouseleave', () => onHover(false)); }
      markers.push(mk);
    };
    for (const k of ['home', 'work']) {
      const s = settings[k];
      if (s) place(pinEl(null, k), s.lon, s.lat, () => openSetup(), null);
    }
    for (const m of missions.filter(m => m.pinned && !m.done)) {      // ended events leave the map
      const el = pinEl(m, 'mission');
      m.el = el;
      place(el, m.where.lon, m.where.lat, () => select(m, true), on => on ? showCard(m, false) : (selected ? showCard(selected, true) : hideCard()));
    }
    const left = missions.filter(m => m.group === 'main' && !m.declined && !m.done).length;
    const total = missions.filter(m => m.group === 'main' && !m.declined).length;
    $('count').textContent = total ? `${total - left} / ${total}` : '';
    $('count').title = 'Main missions done today';
  }

  // A guest's name only, never their email: their calendar name, else the name in the title
  // ("David <> Alex" -> David), else the first part of the email made readable ("david.j.smith" -> David).
  const cap = s => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '';
  function guestName(g, e) {
    if (g.displayName) return g.displayName;
    const first = (g.email || '').split('@')[0].split(/[._\-+\d]+/).filter(Boolean)[0] || '';
    const t = titleName(e);
    if (first && t.toLowerCase().split(/\s+/)[0] === first.toLowerCase()) return t;
    return cap(first) || 'Guest';
  }

  // ---------- card ----------
  const card = $('card');
  function showCard(m, full) {
    const e = m.e;
    const when = m.allDay ? `${fmtDay(m.start)} · all day` : `${fmtDay(m.start)} · ${fmtTime(m.start)}–${fmtTime(m.end)}${until(m.start) ? ' · ' + until(m.start) : ''}`;
    const guests = m.guests.map(g => guestName(g, e));
    const tags = [m.declined ? 'Declined' : '', m.tentative ? 'Maybe' : '', m.done ? 'Done' : '', m.next ? 'Next mission' : ''].filter(Boolean);
    let html = `<div class="card-head"><span class="card-icon">${face(m)}</span><h2>${esc(e.summary || 'Untitled event')}</h2></div>` +
      `<p class="lead">${esc(sentence(e, m.cat))}</p>` +
      `<p class="meta">${esc(when)}</p>` +
      `<p class="meta">${esc(m.pinned ? (e.location || m.where.label || '') : (e.location ? `${e.location} — ${m.where.reason}` : m.where.reason))}</p>` +
      (guests.length ? `<p class="meta guests">+ with ${esc(guests.slice(0, 3).join(', '))}${guests.length > 3 ? ` and ${guests.length - 3} more` : ''}</p>` : '') +
      (tags.length ? `<p class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</p>` : '');
    if (full) {
      const desc = (e.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (desc) html += `<p class="desc">${esc(desc.slice(0, 600))}</p>`;
      const links = [];
      if (m.pinned) links.push(`<a href="https://www.google.com/maps/dir/?api=1&destination=${m.where.lat},${m.where.lon}" target="_blank" rel="noopener">Set destination</a>`);
      if (/^https:\/\//.test(e.htmlLink || '')) links.push(`<a href="${esc(e.htmlLink)}" target="_blank" rel="noopener">Open in Google Calendar</a>`);
      if (/^https:\/\//.test(e.hangoutLink || '')) links.push(`<a href="${esc(e.hangoutLink)}" target="_blank" rel="noopener">Join meeting</a>`);
      links.push(`<button type="button" data-hide="one">Hide from map</button>`);
      if (e.uid && missions.filter(x => x.e.uid === e.uid).length > 1) links.push(`<button type="button" data-hide="all">Hide all repeats</button>`);
      html += `<p class="links">${links.join('')}</p>`;
    }
    card.innerHTML = html;
    card.className = `hud on ${m.declined ? 'declined' : m.group === 'main' ? 'today' : 'later'}`;
    window.MMBox.open(card, m.pinned && m.el?.isConnected ? m.el : null);
  }
  const hideCard = () => { card.className = 'hud'; };
  // "Hide from map": this event (or every repeat of it) is left off the map and sidebar; show it again in setup (H)
  card.addEventListener('click', async ev => {
    const b = ev.target.closest('button[data-hide]');
    if (!b || !selected) return;
    const e = selected.e, when = selected.allDay ? fmtDay(selected.start) : `${fmtDay(selected.start)} ${fmtTime(selected.start)}`;
    if (b.dataset.hide === 'all') settings.hidden['uid:' + e.uid] = { title: e.summary || 'Untitled event', when: 'every repeat' };
    else settings.hidden[e.id] = { title: e.summary || 'Untitled event', when };
    selected = null; hideCard();
    await saveSettings();
    missions = missions.filter(m => !(settings.hidden[m.e.id] || settings.hidden['uid:' + m.e.uid]));
    drawPins(); drawSidebar();
    status('Hidden. Press H to show it again.'); setTimeout(() => status(''), 3000);
  });
  // another info box opened (a saved place): this one closes and the mission is no longer selected
  card.addEventListener('mm-close', () => { selected = null; document.querySelectorAll('.pin.sel, .row.sel').forEach(x => x.classList.remove('sel')); hideCard(); });

  function select(m, fly) {
    selected = m;
    document.querySelectorAll('.pin.sel, .row.sel').forEach(x => x.classList.remove('sel'));
    m.el?.classList.add('sel');
    document.querySelector(`.row[data-i="${missions.indexOf(m)}"]`)?.classList.add('sel');
    if (fly && m.pinned) map.flyTo({ center: [m.where.lon, m.where.lat], zoom: Math.max(map.getZoom(), 14), duration: 900 });
    showCard(m, true);
  }

  async function loadSummaries() {
    if (!db || !uid) return;
    try { const s = await db.collection('data/users/' + uid).doc('summaries').get(); if (s.exists) summaries = { ...s.data() }; } catch {}
  }
  async function ensureSummaries() {
    if (summarizing) return;
    const todo = missions.filter(m => !summaries[summaryKey(m.e)]).slice(0, 30);
    if (!todo.length) return;
    summarizing = true;
    try {
      if (sampler === undefined) sampler = await use('sample');
      if (!sampler) return;
      const items = todo.map(m => ({
        id: summaryKey(m.e), title: m.e.summary || '', when: m.allDay ? 'all day' : `${fmtDay(m.start)} ${fmtTime(m.start)}`,
        location: m.e.location || '', guests: m.guests.map(g => guestName(g, m.e)).slice(0, 5),
        description: (m.e.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 700) }));
      const out = await sampler.json(
        'You write the one-line mission briefing shown under each calendar event on a game-style map, ' +
        'in the voice of an open-world game mission card ("Meet up with Cal and find out what it is."). ' +
        'For each event write ONE sentence, second person, under 18 words, plain text, no emoji, no quotes. ' +
        'If the description has useful details (what to bring, purpose, instructions), highlight the key one. ' +
        'Otherwise write something short and helpful or lightly fun based on the title and place, never empty. ' +
        'Never invent facts such as names, prices or times that are not given. ' +
        'Reply with a JSON object mapping each id to its sentence.\n\nEvents:\n' + JSON.stringify(items),
        { modelTier: 'quick' });
      let changed = false;
      for (const it of items) {
        const s = out && typeof out[it.id] === 'string' ? out[it.id].trim().replace(/\s+/g, ' ').slice(0, 160) : '';
        if (s) { summaries[it.id] = s; changed = true; }
      }
      if (changed) {
        const keep = new Set(missions.map(m => summaryKey(m.e)));        // drop sentences for events that are gone
        for (const k of Object.keys(summaries)) if (!keep.has(k)) delete summaries[k];
        if (db && uid) { try { await db.collection('data/users/' + uid).doc('summaries').set({ ...summaries }); } catch {} }
        if (selected) showCard(selected, true);
      }
    } catch (e) {
      if (e?.code === 'not_granted') sampler = null;                    // fall back to the built-in lines
      console.warn('summaries unavailable', e);
    } finally { summarizing = false; }
  }

  // ---------- tour: the camera glides mission to mission ----------
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let tourId = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const glide = (opts) => new Promise(r => {
    if (reduceMotion || document.hidden) { map.jumpTo(opts); return r(); }
    let done = false;
    const finish = () => { if (!done) { done = true; r(); } };
    map.once('moveend', finish);
    setTimeout(() => { if (!done) { map.jumpTo(opts); finish(); } }, 3400);   // never hang (e.g. tab in background)
    map.flyTo({ ...opts, duration: 2600, curve: 1.5, essential: true });
  });
  function stopTour() {
    if (!tourId) return;
    tourId = 0;
    document.body.classList.remove('touring');
    $('k-tour').querySelector('span').textContent = 'Tour';
  }
  async function startTour() {
    if (tourId) return stopTour();
    const stops = missions.filter(m => m.pinned && !m.done && !m.declined && m.group !== 'else')
      .sort((a, b) => a.start - b.start);
    if (!stops.length) { status('No upcoming missions to tour.'); setTimeout(() => status(''), 2500); return; }
    const id = ++tourId;
    document.body.classList.add('touring');
    $('k-tour').querySelector('span').textContent = 'Stop tour';
    hideCard();
    await glide({ center: window.CITY.center, zoom: window.CITY.zoom - 0.2, pitch: 0, bearing: 0 });
    for (const [i, m] of stops.entries()) {
      if (id !== tourId) return;
      await glide({ center: [m.where.lon, m.where.lat], zoom: 15.2, pitch: 50, bearing: (i % 2 ? 18 : -18) });
      if (id !== tourId) return;
      select(m, false);
      await wait(3800);
    }
    if (id !== tourId) return;
    selected = null; hideCard();
    await glide({ center: window.CITY.center, zoom: window.CITY.zoom, pitch: 0, bearing: 0 });
    stopTour();
  }
  $('k-tour').addEventListener('click', startTour);
  map.on('dragstart', stopTour);          // grabbing the map ends the tour

  // ---------- sidebar: the rail shows the three groups; clicking one opens its list ----------
  const GROUPS = { main: 'Main missions', side: 'Side missions', else: 'Other', places: 'Your places', confirm: 'Confirmation needed' };
  const inGroup = (m, g) => g === 'confirm' ? m.confirm : m.group === g;
  const ALERT = ICON('confirm');
  let openGroup = null;
  function drawSidebar() {
    for (const g of Object.keys(GROUPS)) {
      const n = g === 'places' ? (window.MMPlaces?.count() || 0) : missions.filter(m => inGroup(m, g)).length;
      const c = $('count-' + g);
      if (c) c.textContent = n ? String(n) : '';
      if (g === 'confirm') {                       // only shown while something needs confirming
        c.closest('button').hidden = !n;
        if (!n && openGroup === 'confirm') { openGroup = null; $('side').classList.remove('open'); }
      }
    }
    if (!openGroup) return;
    // the list starts under the rail and the pink + square (worked out from the rail, which can grow)
    $('side').style.paddingTop = Math.max(16, $('rail').getBoundingClientRect().bottom + 8 + $('add-place').offsetHeight - 56 + 14) + 'px';
    $('side-title').textContent = GROUPS[openGroup];
    if (openGroup === 'places') { $('side-list').innerHTML = window.MMPlaces?.listHTML() || '<p class="empty">Nothing here.</p>'; return; }
    const rows = missions.map((m, i) => [m, i]).filter(([m]) => inGroup(m, openGroup));
    $('side-list').innerHTML = rows.length ? rows.map(([m, i]) =>
      `<button type="button" class="row${m.confirm ? ' confirm' : ''}${m.declined ? ' declined' : ''}${m.done ? ' done' : ''}${selected === m ? ' sel' : ''}" data-i="${i}"${m.confirm ? ' title="Confirm the suburb"' : ''}>` +
      `<span class="row-icon">${m.confirm ? ALERT : face(m)}</span><span class="row-text"><b>${esc(m.e.summary || 'Untitled event')}</b>` +
      `<small>${esc(m.allDay ? fmtDay(m.start) + ' · all day' : fmtDay(m.start) + ' · ' + fmtTime(m.start))}${m.pinned ? '' : ' · ' + esc(m.where.reason)}</small></span>` +
      `<span class="chev" aria-hidden="true">›</span></button>`).join('')
      : '<p class="empty">Nothing here.</p>';
  }
  $('side-list').addEventListener('click', ev => {
    const row = ev.target.closest('.row');
    if (row?.dataset.pid) window.MMPlaces?.focus(row.dataset.pid);
    else if (row && missions[+row.dataset.i]?.confirm) openConfirm(missions[+row.dataset.i]);
    else if (row) select(missions[+row.dataset.i], true);
  });

  // ---------- confirm the suburb: a centred pop-up listing the suburbs the address could be in ----------
  const cdlg = $('confirm-dlg');
  let confirming = null;
  function openConfirm(m) {
    confirming = m;
    $('cf-event').textContent = m.e.summary || 'Untitled event';
    $('cf-addr').textContent = `“${(m.e.location || '').trim()}” is in more than one suburb. Which one is it?`;
    $('cf-options').innerHTML = m.where.options.map((o, k) =>
      `<button type="button" class="cf-opt" data-k="${k}">${esc(o.suburb)}</button>`).join('');
    cdlg.classList.add('open');
    $('cf-options').querySelector('button')?.focus();
  }
  const closeConfirm = () => { cdlg.classList.remove('open'); confirming = null; };
  $('cf-options').addEventListener('click', async ev => {
    const b = ev.target.closest('.cf-opt');
    if (!b || !confirming) return;
    const m = confirming, o = m.where.options[+b.dataset.k];
    settings.confirmed = { ...(settings.confirmed || {}), [confirmKey(m.e.location || '')]: o.suburb };
    // every event at the same address is confirmed at once
    for (const x of missions.filter(x => x.confirm && confirmKey(x.e.location || '') === confirmKey(m.e.location || ''))) {
      x.where = { status: 'match', lat: o.lat, lon: o.lon, label: o.suburb };
      x.pinned = true; x.confirm = false;
    }
    closeConfirm();
    drawPins(); drawSidebar();
    if (!m.done) select(m, true);
    await saveSettings();
  });
  $('cf-cancel').addEventListener('click', closeConfirm);
  cdlg.addEventListener('click', ev => { if (ev.target === cdlg) closeConfirm(); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && cdlg.classList.contains('open')) { ev.stopImmediatePropagation(); closeConfirm(); } }, true);
  const openSide = (g) => {
    openGroup = (g && g !== openGroup) ? g : null;          // clicking the open group closes it
    $('side').classList.toggle('open', !!openGroup);
    document.querySelectorAll('.group-btn').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.group === openGroup)));
    drawSidebar();
  };
  $('rail').addEventListener('click', ev => {
    const b = ev.target.closest('.group-btn');
    if (b) openSide(b.dataset.group);
  });
  window.MMSidebar = { redraw: drawSidebar };

  // ---------- setup dialog: city, calendar, home and work ----------
  const dlg = $('setup');
  Lookup.attachSuggest($('in-home'));
  Lookup.attachSuggest($('in-work'));
  const NEW_CITY = '__new__';
  let builtCities = [];
  async function loadCities(select = SLUG) {
    try { builtCities = await fetch('/api/cities').then(r => r.json()); } catch { builtCities = [{ slug: SLUG, name: window.CITY.name }]; }
    $('in-city').innerHTML = builtCities.map(c => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('') +
      `<option value="${NEW_CITY}">+ Add another city…</option>`;
    $('in-city').value = builtCities.some(c => c.slug === select) ? select : SLUG;
    $('city-new').hidden = true;
  }
  $('in-city').addEventListener('change', () => {
    $('city-new').hidden = $('in-city').value !== NEW_CITY;
    if (!$('city-new').hidden) $('city-q').focus();
  });

  // a new city: search OpenStreetMap, pick the right match, then the builder runs on this computer
  async function searchCity() {
    const q = $('city-q').value.trim(), out = $('city-hits');
    if (q.length < 2) { out.innerHTML = '<p>Type a city name first.</p>'; return; }
    out.innerHTML = '<p>Searching…</p>';
    try {
      const r = await fetch('/api/city-search?q=' + encodeURIComponent(q));
      if (!r.ok) throw new Error(await r.text());
      const hits = (await r.json()).filter((h, k, all) => all.findIndex(x => x.label === h.label) === k);   // same text twice: keep the first
      out.innerHTML = hits.length ? hits.map((h, k) =>
        `<button type="button" data-k="${k}">${esc(h.label)}<small>Choose this city</small></button>`).join('')
        : '<p>No city found. Try adding the country, e.g. "Bath, England".</p>';
      out._hits = hits;
    } catch (e) { out.innerHTML = `<p>${esc(e.message || 'Search failed.')}</p>`; }
  }
  $('city-search').addEventListener('click', searchCity);
  $('city-q').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); searchCity(); } });
  $('city-hits').addEventListener('click', async ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    const out = $('city-hits');
    if (b.dataset.max === 'ask') {                        // the whole of a very big city: say clearly what that means first
      const h = out._pick;
      out.innerHTML = `<p class="warn" role="alert"><b>Warning: this may take ${h.maxHours} hours or more.</b><br>` +
        `The full area of ${esc(h.name)} is about ${h.km[0]} × ${h.km[1]} km. Keep the map's window open and the computer awake ` +
        `the whole time. If it stops, pick it again and it carries on. This size is experimental: it needs a lot of memory and the map may feel slow.</p>` +
        `<button type="button" data-max="yes">Build the maximum area<small>${h.maxHours} hours or more</small></button>` +
        `<button type="button" data-k="${out._hits.indexOf(h)}">Go back<small>Choose a smaller, quicker size</small></button>`;
      out.querySelector('[data-k]').focus();
      return;
    }
    if (b.dataset.k) {                                    // a city: now pick how much of it to map
      const h = out._pick = out._hits[+b.dataset.k];
      const noOutline = h.relation === null, only = !noOutline && !h.tooBig;
      // every size on offer, smallest area first: the smallest is recommended, the biggest is marked as slow
      const own = `about ${h.km[0]} × ${h.km[1]} km`, area = h.km[0] * h.km[1];
      const sizes = [
        only && { area, data: 'data-km="0"', name: 'City only', time: area < 1600 ? 'about 10–60 minutes' : 'may take over 1 hour', note: `Its official boundary, ${own}` },
        { area: 1600, data: 'data-km="40"', name: 'City and surrounds', time: 'may take up to 1 hour', note: '40 × 40 km around the centre' },
        { area: 3600, data: 'data-km="60"', name: 'Wide area', time: 'may take over 1 hour', note: '60 × 60 km around the centre' },
        !noOutline && h.tooBig && h.maxHours && { area, data: 'data-max="ask"', name: 'Maximum area', time: `may take ${h.maxHours} hours or more`,
          note: `Experimental · its full official boundary, ${own}` },
      ].filter(Boolean).sort((x, y) => x.area - y.area);
      out.innerHTML = `<p class="which">How much of ${esc(h.name)}?</p>` + sizes.map((s, k) =>
        `<button type="button" ${s.data}>${s.name}${k === 0 ? ' <b>(Recommended)</b>' : k === sizes.length - 1 ? ' <b>(Slow loading)</b>' : ''}` +
        `<small>${s.note} · ${s.time}</small></button>`).join('') +
        (only ? '' : `<p>"City only" isn't available: ${noOutline ? 'OpenStreetMap has no boundary for this city' : 'its official boundary is too big'}.</p>`);
      out.querySelector('button').focus();
      return;
    }
    const h = out._pick, km = +(b.dataset.km || 0), max = b.dataset.max === 'yes';
    // show the box straight away, so there's never a blank while the build starts
    out.innerHTML = ''; $('city-new').hidden = true;
    $('city-build').hidden = false; $('city-log').textContent = ''; $('city-progress').textContent = '';
    $('city-build-title').textContent = `Starting to build ${h.name}…`;
    let problem = '';
    try {
      const r = await fetch('/api/build', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relation: h.relation, lat: h.lat, lon: h.lon, km, max, hours: h.maxHours, name: h.name, place: `${h.name}, ${h.label.split(',').pop().trim()}` }) });
      if (!r.ok) problem = await r.text();
    } catch { problem = "Couldn't reach the map's own window (the black or Terminal one). Check it's still open, then try again."; }
    if (problem) { $('city-build').hidden = true; $('city-new').hidden = false; out.innerHTML = `<p>${esc(problem)}</p>`; return; }
    watchBuild();
  });
  let buildTimer = null, sawRunning = false, announced = null;
  async function watchBuild() {
    clearTimeout(buildTimer);
    let st;
    try { st = await fetch('/api/build').then(r => r.json()); } catch {
      // one missed check mustn't stop the progress display: keep what's shown and ask again
      if ($('city-build').hidden) return;
      $('city-progress').textContent = "Can't reach the map's own window right now. Checking again… (Is the black or Terminal window still open?)";
      buildTimer = setTimeout(watchBuild, 3000);
      return;
    }
    if (!st.running && !st.result) { $('city-build').hidden = true; return; }
    $('city-build').hidden = false;
    // busy servers are explained in words below, not as technical "trying again" lines
    $('city-log').textContent = st.lines.filter(l => !st.running || !/trying again in \d+s$/.test(l)).join('\n');
    const secs = st.retry, wait = secs > 90 ? `${Math.round(secs / 60)} minutes` : `${secs} second${secs === 1 ? '' : 's'}`;
    $('city-progress').textContent = !st.running ? '' : [
      st.total && (st.done < st.total ? `${st.done} of ${st.total} downloads done.` : `All ${st.total} downloads done. Now drawing the map…`),
      !st.total && !secs && 'Getting ready…',
      secs && `The map servers are busy. Still working: trying again ${secs < 0 ? 'now' : 'in ' + wait}.`].filter(Boolean).join(' ');
    $('city-log').scrollTop = 1e6;
    if (st.running) {
      sawRunning = true;
      $('city-build-title').textContent = `Building ${st.name}… (${st.hours ? `may take ${st.hours} hours or more` : st.km >= 60 ? 'may take over 1 hour' : st.km ? 'may take up to 1 hour' : 'about 10–60 minutes'}; longer if the map servers are busy; you can close this box). While you wait, feel free to explore ${SLUG === 'auckland' ? 'Auckland, New Zealand' : window.CITY.name}.`;
      buildTimer = setTimeout(watchBuild, 3000);
    } else if (st.result.ok) {
      const slug = st.result.slug, first = announced !== slug, ready = `${st.place || st.name} is ready!`;
      if (slug === SLUG) { $('city-build').hidden = true; return; }       // already looking at it
      $('city-build-title').innerHTML = `<span class="ready">${esc(ready)}</span>`;
      if (!first) $('city-build-title').append(' Choose it in the list above, then press Save.');
      $('city-log').textContent = '';
      if (!dlg.classList.contains('open')) {                              // box closed: say it over the map (click to open the box)
        if (sawRunning) { $('city-ready').textContent = ready; $('city-ready').hidden = false; }
      } else { announced = slug; await loadCities(first ? slug : $('in-city').value); }
      sawRunning = false;
    } else {
      const resumable = /same command again/.test(st.result.error);
      $('city-build-title').textContent = resumable
        ? `Building ${st.name} stopped: the free OpenStreetMap servers are busy. Search for it and pick the same size again later: it carries on where it stopped.`
        : `Couldn't build ${st.name}. See the last lines below.`;
    }
  }

  function drawHidden() {
    const items = Object.entries(settings.hidden || {});
    $('hidden-box').hidden = !items.length;
    $('hidden-list').innerHTML = items.map(([k, v]) =>
      `<div><span>${esc(v.title)} <small>(${esc(v.when)})</small></span><button type="button" data-unhide="${esc(k)}">Show</button></div>`).join('');
  }
  $('hidden-list').addEventListener('click', async ev => {
    const b = ev.target.closest('button[data-unhide]');
    if (!b) return;
    delete settings.hidden[b.dataset.unhide];
    await saveSettings();
    drawHidden();
    refresh();
  });

  async function openSetup() {
    $('in-home').value = settings.home?.text || '';
    $('in-work').value = settings.work?.text || '';
    $('in-cal').value = (settings.calendars || []).join('\n');
    $('in-email').value = settings.email || '';
    $('in-demo').checked = !!settings.demo;
    $('setup-msg').textContent = '';
    drawHidden();
    dlg.classList.add('open');
    $('city-ready').hidden = true;
    $('in-city').focus();
    await loadCities();
    watchBuild();
  }
  $('open-settings').addEventListener('click', openSetup);
  $('city-ready').addEventListener('click', openSetup);
  watchBuild();                                  // a build may still be running from before a reload
  $('setup-cancel').addEventListener('click', () => dlg.classList.remove('open'));
  $('setup-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const msg = $('setup-msg');
    const city = $('in-city').value;
    if (city === NEW_CITY) { msg.textContent = 'Search for your city and pick it to build it, or choose a city from the list.'; return; }
    const demo = $('in-demo').checked;
    const calendars = $('in-cal').value.split(/\s+/).map(x => x.trim()).filter(Boolean);
    if (!calendars.length && !demo) { msg.textContent = 'Paste your calendar link (see "How do I get my calendar link?"), or tick demo events.'; $('in-cal').focus(); return; }
    const bad = calendars.find(x => !/^(https?|webcal):\/\//i.test(x));
    if (bad) { msg.textContent = `"${bad.slice(0, 40)}" isn't a link. Paste the private iCal address (starts with https:// or webcal://).`; return; }
    // check each new link really is a calendar before saving it
    if (!demo) {
      const fresh = calendars.filter(x => !(settings.calendars || []).includes(x));
      for (const [k, link] of fresh.entries()) {
        msg.textContent = `Checking calendar link${fresh.length > 1 ? ` ${k + 1} of ${fresh.length}` : ''}…`;
        try {
          const r = await fetch('/api/ics?url=' + encodeURIComponent(link));
          if (!r.ok) { msg.textContent = await r.text(); return; }
        } catch { msg.textContent = "Couldn't reach the map's server. Is the start window still open?"; return; }
      }
    }
    const next = { ...settings, calendars, email: $('in-email').value.trim(), demo };
    if (city !== SLUG) {                       // another city: its own home and work (set them after switching)
      settings = next;
      await saveSettings();
      localStorage.setItem('mm-city', city);
      location.replace(location.pathname);
      return;
    }
    msg.textContent = 'Checking addresses…';
    for (const k of ['home', 'work']) {
      const text = $('in-' + k).value.trim();
      if (!text) { next[k] = null; continue; }
      if (settings[k]?.text === text) continue;
      const picked = Lookup.pickedPoint($('in-' + k));          // chosen from the suggestions: exact point
      if (picked) { next[k] = { text, ...picked }; continue; }
      const r = await Lookup.address(text);
      if (r.status !== 'match') { msg.textContent = `${k === 'home' ? 'Home' : 'Work'}: ${r.reason}. Pick one of the suggestions as you type.`; return; }
      next[k] = { text, lat: r.lat, lon: r.lon };
    }
    settings = next;
    localStorage.setItem('mm-city', SLUG);
    await saveSettings();
    dlg.classList.remove('open');
    status('Loading your calendar…');
    refresh();
  });

  // ---------- main loop ----------
  const status = t => { $('status').textContent = t; };
  async function refresh() {
    if (tourId || document.body.classList.contains('revealing')) return;   // don't redraw pins mid-tour or mid-reveal; the next refresh catches up
    try {
      const events = await fetchEvents();
      await build(events);
      drawPins(); drawSidebar();
      status('');
      ensureSummaries();
      if (selected) { const again = missions.find(m => m.e.id === selected.e.id); again ? select(again, false) : hideCard(); }
    } catch (e) {
      if (e.code !== 'no_calendar') console.error(e);
      status(e.code === 'no_calendar' ? 'No calendar yet: press H to set up your map.' :
        e.code === 'ics' ? `Couldn't read a calendar link: ${e.message}` :
        location.protocol === 'file:' ? "Start the map with start.bat / start.sh (opening the file directly can't read calendars)." :
        'Could not read your calendar. Check the link in settings (H), then try again.');
    }
  }

  // S (for filming): every icon disappears, then pops back in one by one where the map is now.
  // Uses what's already loaded (no calendar re-read). Info boxes stay hidden until you click the map or press Esc.
  let revealRun = 0;
  async function revealIcons() {
    const run = ++revealRun;
    stopTour(); selected = null; hideCard();
    document.querySelectorAll('.pin.sel, .row.sel').forEach(x => x.classList.remove('sel'));
    document.body.classList.add('revealing');
    document.querySelectorAll('.pin, .spot').forEach(el => { el.classList.remove('pop'); el.classList.add('pre'); });
    // only icons inside the current view take a turn (home and work, your places, then missions in time order);
    // icons off screen come back straight away, so there are no empty gaps in the shot
    const box = map.getContainer().getBoundingClientRect();
    const inView = el => { const r = el.getBoundingClientRect(); return r.right > box.left && r.left < box.right && r.bottom > box.top + 56 && r.top < box.bottom; };
    const all = [...document.querySelectorAll('.pin.home, .pin.work'), ...document.querySelectorAll('.spot'), ...document.querySelectorAll('.pin.mission')];
    const order = all.filter(inView);
    all.filter(el => !inView(el)).forEach(el => el.classList.remove('pre'));
    await wait(400);
    for (const el of order) {
      if (run !== revealRun) return;                 // pressed S again: the newer run takes over
      el.classList.remove('pre'); el.classList.add('pop');
      await wait(320);
    }
  }
  const endReveal = () => document.body.classList.remove('revealing');

  // clicking empty map (not an icon) clears the selection and closes the sidebar list
  map.on('click', endReveal);
  map.on('click', () => { stopTour(); selected = null; document.querySelectorAll('.sel').forEach(x => x.classList.remove('sel')); hideCard(); if (openGroup) openSide(null); });
  document.addEventListener('keydown', e => {
    if (e.target.closest?.('input, textarea, select')) { if (e.key === 'Escape') dlg.classList.remove('open'); return; }
    if (e.key === 'Escape') endReveal();
    if (e.key === 'Escape') { if (dlg.classList.contains('open')) dlg.classList.remove('open'); else { stopTour(); selected = null; hideCard(); } }
    else if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey && !e.altKey) startTour();
    else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key.toLowerCase() === 'h') openSetup();
    else if (e.key === '1') openSide('main');
    else if (e.key === '2') openSide('side');
    else if (e.key === '3') openSide('else');
    else if (e.key === '4') openSide('places');
    else if (e.key === '5' && missions.some(m => m.confirm)) openSide('confirm');
    else if (e.key.toLowerCase() === 's') revealIcons();
  });

  (async () => {
    await loadSettings();
    await loadSummaries();
    Lookup.ready().catch(() => {});
    if (!settings.home && !settings.work && !(settings.calendars || []).length && !settings.demo) openSetup();
    status('Loading your calendar…');
    await refresh();
    // re-read the calendar every 5 minutes, and whenever you come back to this tab (at most once a minute)
    let lastRead = Date.now();
    const reread = () => { lastRead = Date.now(); refresh(); };
    setInterval(reread, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastRead > 60 * 1000) reread(); });
    // every 30 s: anything that just ended loses its pin, and the next mission's ring moves on
    setInterval(() => {
      const now = new Date();
      const ended = missions.filter(m => !m.done && m.end <= now);
      if (ended.length) {
        ended.forEach(m => { m.done = true; m.next = false; });
        const next = missions.filter(m => m.group === 'main' && !m.declined && !m.done).sort((a, b) => a.start - b.start)[0];
        missions.forEach(m => { m.next = m === next; });
        if (selected && selected.done) { selected = null; hideCard(); }
        drawPins(); drawSidebar();
      }
      if (selected) showCard(selected, true);
    }, 30 * 1000);
  })();
}
