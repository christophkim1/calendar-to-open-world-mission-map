// Custom cursors (mouse only): a segmented ring over the map, an arrow over the sidebar and panels.
// The arrow is drawn white with "difference" blending, so it shows as the inverse of whatever is under it.
// The ring locks onto a map icon once at least 50% of it overlaps that icon: it jumps to the icon's centre, and a click selects that icon.
{
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const cur = document.getElementById('cursor');
  const UI = '#rail, #city-ready, #open-settings, #add-place, #side, #top, #hints, #card, #pcard, #setup, #place-dlg, #confirm-dlg, #status, #credit, #street';
  const ICONS = '.pin .face, .spot';
  const R = 20;                       // outer radius of the ring, in px
  let locked = null;                  // the icon element the ring is locked onto
  const lockRing = cur.querySelector('.ring.big').cloneNode(true);
  lockRing.setAttribute('class', 'lock-ring'); lockRing.setAttribute('aria-hidden', 'true');
  const on = () => document.documentElement.classList.toggle('own-cursor', fine.matches);
  on(); fine.addEventListener?.('change', on);

  // sample points spread evenly over the ring's disc, used to measure how much of it covers an icon
  const PTS = [];
  for (let i = -R + 1; i < R; i += 2.5) for (let j = -R + 1; j < R; j += 2.5) if (i * i + j * j <= R * R) PTS.push([i, j]);
  const LOCK_AT = 0.5;                // lock once at least 50% of the ring overlaps an icon

  // the icon covered most by the ring, if that cover is at least 50%
  function iconUnder(x, y) {
    let best = null, bestF = LOCK_AT;
    for (const el of document.querySelectorAll(ICONS)) {
      const r = el.getBoundingClientRect();
      if (!r.width || r.right < x - R || r.left > x + R || r.bottom < y - R || r.top > y + R) continue;
      let n = 0;
      for (const [i, j] of PTS) if (x + i >= r.left && x + i <= r.right && y + j >= r.top && y + j <= r.bottom) n++;
      const f = n / PTS.length;
      if (f >= bestF) { bestF = f; best = el; }
    }
    return best;
  }
  const target = el => el.closest('.pin, .spot');
  // the icon's visual centre, snapped to whole screen pixels so the ring and the icon line up exactly.
  // A pin's face is a rotated square, so measure from the (unrotated) pin: its circle sits centred, 19.6875px from the top.
  const snap = v => Math.round(v * devicePixelRatio) / devicePixelRatio;
  function centreOf(icon) {
    const pin = icon.closest('.pin');
    if (pin) { const r = pin.getBoundingClientRect(); return { x: snap(r.left + r.width / 2), y: snap(r.top + 19.6875) }; }
    const r = icon.getBoundingClientRect();
    return { x: snap(r.left + r.width / 2), y: snap(r.top + r.height / 2) };
  }

  // which cursor to show: while adding a place, a plus over the map and over the pink + square; else ring or arrow
  let lastTarget = null;
  const modeFor = t => {
    const picking = document.body.classList.contains('picking');
    if (picking && !t?.closest?.(UI)) return 'pick';
    if (picking && t?.closest?.('#add-place')) return 'pick';
    return t?.closest?.(UI) ? 'ui' : 'map';
  };

  // place the cursor for a pointer at (px, py): lock onto an icon it overlaps enough, else follow the pointer
  let lastX = 0, lastY = 0, lastButtons = 0;
  function update(t, px, py, buttons) {
    const ui = !!t?.closest?.(UI);
    let x = px, y = py;
    locked = null;
    if (!ui && !document.body.classList.contains('picking') && !buttons) {
      const icon = iconUnder(x, y);
      if (icon) {
        ({ x, y } = centreOf(icon));
        locked = target(icon);
      }
    }
    cur.style.transform = `translate(${x}px, ${y}px)`;
    cur.className = 'on ' + modeFor(t) + (locked ? ' locked' : '');
    hoverTo(locked);
    // the locked ring is drawn inside the icon itself, so the two always line up to the pixel
    if (locked) { if (lockRing.parentNode !== locked) locked.appendChild(lockRing); }
    else lockRing.remove();
  }

  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') { cur.classList.remove('on'); locked = null; return; }
    lastTarget = e.target; lastX = e.clientX; lastY = e.clientY; lastButtons = e.buttons;
    update(e.target, lastX, lastY, lastButtons);
  }, { passive: true });

  // the map can move under a still mouse (glides, tour, zoom): keep the ring centred on its icon
  // (on the next frame, once the map has moved its markers)
  let queued = false;
  window.missionMap?.on('move', () => {
    if (queued || !cur.classList.contains('on') || !cur.classList.contains('map')) return;
    queued = true;
    setTimeout(() => { queued = false; update(document.elementFromPoint(lastX, lastY) || lastTarget, lastX, lastY, lastButtons); }, 0);
  });

  // with the ring, "hovering" an icon means the ring is locked onto it: its info box shows while locked
  let hovered = null;
  function hoverTo(el) {
    if (el === hovered) return;
    if (hovered?.isConnected) hovered.dispatchEvent(new MouseEvent('mouseleave'));
    hovered = el;
    if (el) el.dispatchEvent(new MouseEvent('mouseenter'));
  }
  // so the real pointer entering or leaving an icon does not fight the lock, ignore those while the ring is in use
  for (const type of ['mouseenter', 'mouseleave']) addEventListener(type, e => {
    if (e.isTrusted && document.documentElement.classList.contains('own-cursor') && e.target.closest?.('.pin, .spot')) e.stopImmediatePropagation();
  }, true);

  // a click while locked goes to the locked icon, even if the pointer itself is just beside it
  addEventListener('click', e => {
    if (!locked || !locked.isConnected || e.target.closest?.(UI)) return;
    const t = target(e.target);
    if (t === locked) return;
    e.stopPropagation(); e.preventDefault();
    locked.click();
  }, true);

  // switch between ring and plus the moment adding starts or ends, without waiting for the mouse to move
  new MutationObserver(() => {
    if (!cur.classList.contains('on')) return;
    if (document.body.classList.contains('picking')) { locked = null; hoverTo(null); lockRing.remove(); }
    cur.className = 'on ' + modeFor(lastTarget) + (locked ? ' locked' : '');
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  document.addEventListener('mouseleave', () => { cur.classList.remove('on'); locked = null; hoverTo(null); lockRing.remove(); });
  addEventListener('blur', () => { cur.classList.remove('on'); locked = null; hoverTo(null); lockRing.remove(); });
}
