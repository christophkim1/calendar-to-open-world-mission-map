// Reads a calendar's private iCal (.ics) feed and lists the events in a date range, including repeats.
// Output matches the shape the rest of the app uses: { id, summary, location, description, status,
// start: {dateTime}|{date}, end, attendees: [{email, displayName, responseStatus, self}], htmlLink, hangoutLink }.
// Supported repeats: daily, weekly (with days), monthly (by day of month or "2nd Tuesday"), yearly;
// with interval, count, until, skipped dates and moved single occurrences. Rare rules (e.g. BYSETPOS) are ignored.
window.ICal = (() => {
  const unfold = t => t.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
  const unescape = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

  function parseLine(line) {
    // NAME;PARAM=a;PARAM2="b:c":VALUE   (colons inside quotes belong to the parameter)
    let i = 0, q = false;
    for (; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) break; }
    const head = line.slice(0, i), value = line.slice(i + 1);
    const [name, ...ps] = head.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
    const params = {};
    for (const p of ps) { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/^"|"$/g, ''); }
    return { name: name.toUpperCase(), params, value };
  }

  // ---- time zones: wall-clock time in a named zone -> real instant ----
  const fmts = new Map();
  function zoneOk(tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } }
  function offset(ts, tz) {
    if (!fmts.has(tz)) fmts.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const p = Object.fromEntries(fmts.get(tz).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ts;
  }
  // c = {y, m (0-11), d, h, mi, s}; tz: IANA name, 'UTC', or null (this computer's zone)
  function toInstant(c, tz) {
    const wall = Date.UTC(c.y, c.m, c.d, c.h, c.mi, c.s);
    if (tz === 'UTC') return wall;
    if (!tz) return new Date(c.y, c.m, c.d, c.h, c.mi, c.s).getTime();
    let t = wall - offset(wall, tz);
    t = wall - offset(t, tz);
    return t;
  }

  function parseDate(prop) {
    const v = prop.value.trim();
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
    if (!m) return null;
    const c = { y: +m[1], m: +m[2] - 1, d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
    const allDay = !m[4] || prop.params.VALUE === 'DATE';
    let tz = m[7] ? 'UTC' : (prop.params.TZID || null);
    if (tz && tz !== 'UTC' && !zoneOk(tz)) tz = null;      // e.g. Outlook's Windows zone names: use this computer's zone
    return { c, tz, allDay };
  }

  function parseDuration(v) {
    const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v || '');
    if (!m) return 0;
    const ms = (((+(m[2] || 0) * 7 + +(m[3] || 0)) * 24 + +(m[4] || 0)) * 60 + +(m[5] || 0)) * 60000 + +(m[6] || 0) * 1000;
    return m[1] === '-' ? -ms : ms;
  }

  // ---- read the file into raw events ----
  function readEvents(text) {
    const out = [];
    let cur = null, depth = 0;
    for (const line of unfold(text).split('\n')) {
      if (!line) continue;
      const p = parseLine(line);
      if (p.name === 'BEGIN') { if (p.value.toUpperCase() === 'VEVENT' && depth === 0) cur = { props: {}, multi: {} }; else if (cur) depth++; continue; }
      if (p.name === 'END') { if (cur && depth) depth--; else if (p.value.toUpperCase() === 'VEVENT' && cur) { out.push(cur); cur = null; } continue; }
      if (!cur || depth) continue;
      if (['ATTENDEE', 'EXDATE', 'RDATE'].includes(p.name)) (cur.multi[p.name] ||= []).push(p);
      else cur.props[p.name] = p;
    }
    return out;
  }

  // ---- repeats ----
  const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  function parseRule(v) {
    const r = {};
    for (const part of v.split(';')) { const [k, val] = part.split('='); if (k) r[k.toUpperCase()] = val; }
    return r;
  }
  // every wall-clock start for this rule, oldest first, until `endTs` (stops at COUNT/UNTIL)
  function* occurrences(start, rule, fromTs, endTs) {
    const freq = rule.FREQ, n = Math.max(1, +(rule.INTERVAL || 1));
    const count = rule.COUNT ? +rule.COUNT : Infinity;
    const until = rule.UNTIL ? (() => { const d = parseDate({ value: rule.UNTIL, params: {} }); return d ? toInstant(d.c, d.tz === 'UTC' ? 'UTC' : start.tz) : Infinity; })() : Infinity;
    const byDay = (rule.BYDAY || '').split(',').filter(Boolean).map(x => { const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(x); return m && { nth: m[1] ? +m[1] : 0, wd: DAYS.indexOf(m[2]) }; }).filter(Boolean);
    const byMonthDay = (rule.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
    const byMonth = (rule.BYMONTH || '').split(',').filter(Boolean).map(x => +x - 1);
    const s = start.c;
    const base = Date.UTC(s.y, s.m, s.d);                      // the calendar, counted in wall-clock days
    const firstTs = toInstant(s, start.tz);
    const dayOf = ms => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay() }; };
    // without COUNT, jump straight to just before the window instead of walking from the first date
    let i0 = 0;
    if (count === Infinity && fromTs > firstTs) {
      const daysAway = (fromTs - firstTs) / 864e5;
      i0 = Math.max(0, Math.floor(freq === 'DAILY' ? daysAway / n : freq === 'WEEKLY' ? daysAway / (7 * n)
        : freq === 'MONTHLY' ? daysAway / (30.44 * n) : daysAway / (365.25 * n)) - 2);
    }
    let made = 0, stopped = false;
    const take = days => {
      const res = [];
      for (const day of days) {
        if (day < base) continue;
        const dd = dayOf(day);
        const ts = toInstant({ y: dd.y, m: dd.m, d: dd.d, h: s.h, mi: s.mi, s: s.s }, start.tz);
        if (ts < firstTs) continue;
        if (ts > until || made >= count || ts > endTs) { stopped = true; break; }
        made++;
        res.push({ ts, c: { ...s, y: dd.y, m: dd.m, d: dd.d } });
      }
      return res;
    };
    for (let i = i0; i < i0 + 3000; i++) {
      let days = [];
      if (freq === 'DAILY') days = [base + i * n * 864e5];
      else if (freq === 'WEEKLY') {
        const wkStart = base - ((dayOf(base).wd + 6) % 7) * 864e5 + i * n * 7 * 864e5;   // Monday of that week
        const wds = byDay.length ? byDay.map(b => b.wd) : [dayOf(base).wd];
        days = wds.map(wd => wkStart + ((wd + 6) % 7) * 864e5).sort((a, b) => a - b);
      } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
        const months = freq === 'MONTHLY' ? [s.m + i * n] : (byMonth.length ? byMonth : [s.m]).map(mm => mm + 12 * i * n);
        for (const mAbs of months) {
          const y = s.y + Math.floor(mAbs / 12), m = ((mAbs % 12) + 12) % 12;
          const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
          if (byDay.length) {
            for (const b of byDay) {
              const all = [];
              for (let d = 1; d <= dim; d++) if (new Date(Date.UTC(y, m, d)).getUTCDay() === b.wd) all.push(d);
              const pick = b.nth > 0 ? [all[b.nth - 1]] : b.nth < 0 ? [all[all.length + b.nth]] : all;
              pick.filter(Boolean).forEach(d => days.push(Date.UTC(y, m, d)));
            }
          } else {
            for (const md of (byMonthDay.length ? byMonthDay : [s.d])) {
              const d = md < 0 ? dim + md + 1 : md;
              if (d >= 1 && d <= dim) days.push(Date.UTC(y, m, d));
            }
          }
        }
        days.sort((a, b) => a - b);
      } else return;
      yield* take(days);
      if (stopped) return;
    }
  }

  // ---- public: events between from and to (ms) ----
  function events(text, from, to, myEmail = '') {
    const raw = readEvents(text);
    const me = (myEmail || '').trim().toLowerCase();
    const overrides = new Map();               // uid -> Set of moved/changed occurrence instants
    for (const r of raw) {
      const rid = r.props['RECURRENCE-ID'];
      if (rid && r.props.UID) { const d = parseDate(rid); if (d) (overrides.get(r.props.UID.value) || overrides.set(r.props.UID.value, new Set()).get(r.props.UID.value)).add(toInstant(d.c, d.tz)); }
    }
    const out = [];
    for (const r of raw) {
      const P = r.props;
      const ds = P.DTSTART && parseDate(P.DTSTART);
      if (!ds) continue;
      const startTs = toInstant(ds.c, ds.tz);
      let dur;
      if (P.DTEND) { const de = parseDate(P.DTEND); dur = de ? toInstant(de.c, de.tz) - startTs : 0; }
      else if (P.DURATION) dur = parseDuration(P.DURATION.value);
      else dur = ds.allDay ? 864e5 : 0;
      const base = {
        uid: P.UID?.value || Math.random().toString(36).slice(2),
        summary: P.SUMMARY ? unescape(P.SUMMARY.value) : '',
        location: P.LOCATION ? unescape(P.LOCATION.value).replace(/\n/g, ', ') : '',
        description: P.DESCRIPTION ? unescape(P.DESCRIPTION.value) : '',
        status: (P.STATUS?.value || '').toUpperCase() === 'CANCELLED' ? 'cancelled' : 'confirmed',
        attendees: (r.multi.ATTENDEE || []).map(a => {
          const email = a.value.replace(/^mailto:/i, '').trim();
          const ps = (a.params.PARTSTAT || '').toUpperCase();
          return { email, displayName: a.params.CN && !a.params.CN.includes('@') ? a.params.CN : undefined,
            responseStatus: { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' }[ps] || 'needsAction',
            self: !!me && email.toLowerCase() === me, resource: (a.params.CUTYPE || '').toUpperCase() === 'RESOURCE' };
        }),
        htmlLink: P.URL && /^https:\/\//.test(P.URL.value) ? P.URL.value : undefined,
        // a video-call link: Google's own field, or (only when there's no place) one found in the description
        hangoutLink: P['X-GOOGLE-CONFERENCE']?.value || (P.LOCATION?.value ? undefined :
          ((P.DESCRIPTION?.value || '').match(/https:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us|teams\.microsoft\.com)\/[^\s\\<>"]+/) || [])[0]),
      };
      const skip = new Set((r.multi.EXDATE || []).flatMap(x => x.value.split(',').map(v => { const d = parseDate({ value: v, params: x.params }); return d ? toInstant(d.c, d.tz) : null; })));
      const moved = P['RECURRENCE-ID'] ? null : overrides.get(base.uid);
      const add = (ts, c) => {
        if (ts + Math.max(dur, 0) <= from || ts >= to) return;
        const e = { ...base, id: `${base.uid}_${ts}`, eventType: 'DEFAULT' };
        if (ds.allDay) {
          const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const endDay = new Date(Date.UTC(c.y, c.m, c.d) + Math.max(864e5, Math.round(dur / 864e5) * 864e5));
          e.start = { date: iso(c.y, c.m, c.d) };
          e.end = { date: iso(endDay.getUTCFullYear(), endDay.getUTCMonth(), endDay.getUTCDate()) };
        } else {
          e.start = { dateTime: new Date(ts).toISOString() };
          e.end = { dateTime: new Date(ts + Math.max(dur, 0)).toISOString() };
        }
        out.push(e);
      };
      if (P.RRULE && !P['RECURRENCE-ID']) {
        for (const o of occurrences(ds, parseRule(P.RRULE.value), from - 2 * 864e5, to)) {
          if (skip.has(o.ts) || moved?.has(o.ts)) continue;
          add(o.ts, o.c);
        }
        for (const x of r.multi.RDATE || []) for (const v of x.value.split(',')) {
          const d = parseDate({ value: v, params: x.params }); if (d) add(toInstant(d.c, d.tz), d.c);
        }
      } else add(startTs, ds.c);
    }
    return out.sort((a, b) => (a.start.dateTime || a.start.date).localeCompare(b.start.dateTime || b.start.date));
  }

  return { events };
})();
