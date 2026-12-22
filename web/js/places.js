// Saved places: permanent markers you add yourself (parks, beaches, a favourite café…).
// They stay on the map until you remove them. Separate from calendar missions.
// Add: press P (type an address), or right-click / the pink + and then click the map. Click a saved place to move or remove it.
{
  const map = window.missionMap;
  const $ = id => document.getElementById(id);
  const use = n => (window.claude && typeof window.claude.use === 'function') ? window.claude.use(n) : Promise.resolve(null);
  const ICONS = window.MM_ICONS;
  ICONS.park = 'M12 2 6 10h3l-4 6h5v6h4v-6h5l-4-6h3z';
  ICONS.beach = 'M12 3a8 8 0 0 1 8 7h-7.2l3.4 9.3-1.9.7L11 10H4a8 8 0 0 1 8-7zM2 20c2 0 2-1.5 4-1.5S8 20 10 20s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5V21c-2 0-2 1.5-4 1.5S16 21 14 21s-2 1.5-4 1.5S8 21 6 21s-2 1.5-4 1.5z';
  ICONS.pin = 'M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z';
  const CATS = [['park', 'Park'], ['beach', 'Beach'], ['food', 'Food & drink'], ['gym', 'Gym & sport'], ['social', 'Friends & social'],
    ['shopping', 'Shopping'], ['work', 'Work & study'], ['health', 'Health'], ['travel', 'Travel'], ['pin', 'Other']];
  const catOf = k => CATS.some(c => c[0] === k) ? k : 'pin';
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[catOf(k)]}"/></svg>`;

  // ---------- storage: one private document per place ----------
  let col = null;
  const LS = 'mm-places:' + window.CITY.slug;     // each city keeps its own places
  let places = [];          // {id, name, cat, note, lat, lon}
  const markers = new Map();
  const localSave = () => { try { localStorage.setItem(LS, JSON.stringify(places)); } catch {} };
  async function load() {
    // places saved before each city had its own list belong to Auckland
    try { places = JSON.parse(localStorage.getItem(LS) || (window.CITY.slug === 'auckland' && localStorage.getItem('mm-places')) || '[]'); } catch { places = []; }
    try {
      const [db, user] = await Promise.all([use('db'), use('user')]);
      if (db && user) {
        col = db.collection('data/users/' + (await user.id()) + '/lists/places');
        const snap = await col.get();
        if (!snap.metadata?.fromCache || snap.docs.length) places = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      }
    } catch (e) { console.warn('saved places storage unavailable', e); }
    places.forEach(draw);
    sidebar();
  }
  const sidebar = () => window.MMSidebar?.redraw();
  const escH = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  // the "Your places" list in the sidebar
  window.MMPlaces = {
    count: () => places.length,
    listHTML: () => places.length ? [...places].sort((a, b) => a.name.localeCompare(b.name)).map(p =>
      `<button type="button" class="row" data-pid="${escH(p.id)}"><span class="row-icon">${svg(p.cat)}</span>` +
      `<span class="row-text"><b>${escH(p.name)}</b><small>${escH((CATS.find(c => c[0] === catOf(p.cat)) || [])[1] || 'Other')}${p.note ? ' · ' + escH(p.note) : ''}</small></span>` +
      `<span class="chev" aria-hidden="true">›</span></button>`).join('')
      : '<p class="empty">No places yet. Press P, right-click the map, or use the pink + to add one.</p>',
    focus: id => {
      const p = places.find(x => x.id === id); if (!p) return;
      map.flyTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 14.5), duration: 1400, essential: true });
      openCard(p);
    },
  };
  async function save(p) {
    const i = places.findIndex(x => x.id === p.id);
    if (i >= 0) places[i] = p; else places.push(p);
    localSave();
    sidebar();
    if (col) { const { id, ...data } = p; try { await col.doc(id).set(data); } catch (e) { console.warn(e); } }
  }
  async function remove(p) {
    places = places.filter(x => x.id !== p.id);
    localSave();
    markers.get(p.id)?.remove(); markers.delete(p.id);
    sidebar();
    if (col) { try { await col.doc(p.id).delete(); } catch (e) { console.warn(e); } }
  }

  // ---------- markers ----------
  function draw(p) {
    markers.get(p.id)?.remove();
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'spot';
    el.innerHTML = `${svg(p.cat)}<span class="spot-name"></span>`;
    el.querySelector('.spot-name').textContent = p.name;
    const mk = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([p.lon, p.lat]).addTo(map);
    el.setAttribute('aria-label', `Saved place: ${p.name}`);
    el.addEventListener('click', ev => { ev.stopPropagation(); openCard(p); });
    // hover: the info box only; leaving brings back the clicked place's box (or nothing)
    el.addEventListener('mouseenter', () => { if (current?.id !== p.id) openCard(p, false); });
    el.addEventListener('mouseleave', () => { if (current?.id === p.id) return; current ? openCard(current) : closeCard(); });
    mk.on('dragend', async () => {
      const ll = mk.getLngLat();
      mk.setDraggable(false); el.classList.remove('moving');
      await save({ ...p, lat: +ll.lat.toFixed(6), lon: +ll.lng.toFixed(6) });
      draw(places.find(x => x.id === p.id));
    });
    markers.set(p.id, mk);
    updateNames();
  }
  const updateNames = () => document.body.classList.toggle('spot-names', map.getZoom() >= 13.5);
  map.on('zoom', updateNames);

  // ---------- small card for a saved place ----------
  const card = $('pcard');
  let current = null;                                   // the place whose box was opened by a click
  function openCard(p, full = true) {
    if (full) current = places.find(x => x.id === p.id) || p;
    delete card.dataset.confirm;
    card.innerHTML = `<div class="card-head"><span class="card-icon">${svg(p.cat)}</span><h2></h2></div>` +
      `<p class="meta cat"></p>${p.note ? '<p class="lead"></p>' : ''}` +
      (full ? `<p class="links"><button type="button" data-a="edit">Edit</button><button type="button" data-a="move">Move</button>` +
      `<button type="button" data-a="remove">Remove</button></p>` : '');
    card.querySelector('h2').textContent = p.name;
    card.querySelector('.cat').textContent = CATS.find(c => c[0] === catOf(p.cat))[1] + ' · your place';
    if (p.note) card.querySelector('.lead').textContent = p.note;
    card.classList.add('on');
    window.MMBox.open(card, markers.get(p.id)?.getElement());
    card.onclick = async ev => {
      const a = ev.target.closest('button')?.dataset.a;
      if (a === 'edit') { closeCard(); openDialog(p); }
      else if (a === 'move') { closeCard(); const mk = markers.get(p.id); mk.setDraggable(true); mk.getElement().classList.add('moving'); flash('Drag the place to its new spot.'); }
      else if (a === 'remove') {
        if (card.dataset.confirm !== p.id) { card.dataset.confirm = p.id; ev.target.textContent = 'Tap again to remove'; return; }
        delete card.dataset.confirm; closeCard(); await remove(p);
      }
    };
  }
  const closeCard = () => { current = null; card.classList.remove('on'); delete card.dataset.confirm; };
  card.addEventListener('mm-close', closeCard);         // a mission's box opened instead
  map.on('click', closeCard);

  // ---------- add / edit dialog ----------
  const dlg = $('place-dlg');
  $('pl-cat').innerHTML = CATS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
  Lookup.attachSuggest($('pl-addr'));
  let editing = null, clickedPoint = null, needAddr = false;
  function openDialog(p = null, point = null) {
    editing = p; clickedPoint = point;
    needAddr = !p && !point;                       // opened with P: no spot on the map, so the address is required
    const lab = document.querySelector('label[for=pl-addr]');
    lab.textContent = needAddr ? 'Address (required)' : 'Address (optional)';
    lab.classList.toggle('required', needAddr);
    $('pl-addr').required = needAddr;
    $('place-title').textContent = p ? 'Edit place' : 'Add a place';
    $('pl-name').value = p?.name || '';
    $('pl-cat').value = p ? catOf(p.cat) : 'park';
    $('pl-note').value = p?.note || '';
    $('pl-addr').value = ''; $('pl-addr').dataset.picked = '';
    $('pl-where').textContent = p ? 'Leave the address empty to keep its current spot.' :
      point ? 'Dropped where you clicked. Or type an address instead.' : 'Type the address of the place.';
    $('pl-msg').textContent = '';
    dlg.classList.add('open');
    $('pl-name').focus();
  }
  $('pl-cancel').addEventListener('click', () => dlg.classList.remove('open'));
  $('place-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const name = $('pl-name').value.trim();
    if (!name) { $('pl-msg').textContent = 'Give the place a name.'; return; }
    if (needAddr && !$('pl-addr').value.trim()) { $('pl-msg').textContent = 'Type the address, then pick it from the list.'; $('pl-addr').focus(); return; }
    let pt = Lookup.pickedPoint($('pl-addr'));
    if (!pt && $('pl-addr').value.trim()) {
      const r = await Lookup.address($('pl-addr').value.trim());
      if (r.status !== 'match') { $('pl-msg').textContent = `${r.reason}. Pick a suggestion, or clear the address and right-click the map.`; return; }
      pt = { lat: r.lat, lon: r.lon };
    }
    pt = pt || clickedPoint || (editing && { lat: editing.lat, lon: editing.lon });
    if (!pt) { $('pl-msg').textContent = 'Type an address, or cancel and right-click the map where it is.'; return; }
    const p = { id: editing?.id || 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: name.slice(0, 60), cat: $('pl-cat').value, note: $('pl-note').value.trim().slice(0, 200), lat: +(+pt.lat).toFixed(6), lon: +(+pt.lon).toFixed(6) };
    dlg.classList.remove('open');
    await save(p);
    draw(p);
  });

  // P: straight to the form (address required). Right-click or the pink +: click the map where the place is.
  let picking = false;
  const startPicking = () => { picking = true; document.body.classList.add('picking'); closeCard(); flash('Click the map where the place is. Esc to cancel.'); };
  const stopPicking = () => { picking = false; document.body.classList.remove('picking'); };
  const flash = t => { const s = $('status'); s.textContent = t; clearTimeout(flash.t); flash.t = setTimeout(() => { if (s.textContent === t) s.textContent = ''; }, 3000); };
  map.getCanvasContainer().addEventListener('contextmenu', ev => ev.preventDefault());   // no browser menu on the map
  map.on('contextmenu', startPicking);
  map.on('click', e => { if (!picking) return; stopPicking(); openDialog(null, { lat: e.lngLat.lat, lon: e.lngLat.lng }); });
  $('add-place').addEventListener('click', startPicking);
  $('k-add').addEventListener('click', () => { stopPicking(); openDialog(); });
  document.addEventListener('keydown', e => {
    if (dlg.classList.contains('open')) { if (e.key === 'Escape') dlg.classList.remove('open'); return; }
    if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'p') { e.preventDefault(); stopPicking(); closeCard(); openDialog(); }
    else if (e.key === 'Escape') { stopPicking(); dlg.classList.remove('open'); closeCard(); }
  });

  load();
}
