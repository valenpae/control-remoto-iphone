(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const TOKEN = new URLSearchParams(location.search).get('t') || '';

  // ---------- Ajustes (se guardan en el celular) ----------
  const DEF = { speed: 1.6, scroll: 1.0, accel: true, natural: true, tap: true, buttons: true, wake: true, playerVol: true };
  let S = { ...DEF };
  try { S = { ...DEF, ...JSON.parse(localStorage.getItem('cr.settings') || '{}') }; } catch { /* valores por defecto */ }
  const saveSettings = () => { try { localStorage.setItem('cr.settings', JSON.stringify(S)); } catch { /* sin guardar */ } };

  // ---------- Conexión ----------
  let ws = null;
  let host = { os: 'win', name: '' };
  let status = 'connecting'; // connecting | open | closed
  let retries = 0;
  let retryTimer = 0;
  let lastSeen = 0;

  const setStatus = (s) => {
    status = s;
    const chip = $('status');
    chip.classList.toggle('ok', s === 'open');
    chip.classList.toggle('bad', s === 'closed' && retries >= 3);
    let txt = 'Conectando…';
    if (s === 'open') txt = host.name ? `Conectado a ${host.name}` : 'Conectado';
    else if (s === 'closed') txt = retries >= 3 ? 'Sin conexión · reintentar' : 'Reconectando…';
    $('statusText').textContent = txt;
    $('pad').classList.toggle('active', s === 'open');
  };

  const sendRaw = (o) => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(o));
  };
  // Antes de cualquier clic/tecla se envía el movimiento pendiente, para que todo llegue en orden.
  const send = (o) => {
    if (o.t !== 'move' && o.t !== 'scroll' && o.t !== 'ping') flush();
    sendRaw(o);
  };

  function connect() {
    clearTimeout(retryTimer);
    if (ws && ws.readyState < 2) return;
    setStatus(retries >= 1 ? 'closed' : 'connecting');
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let sock;
    try { sock = new WebSocket(`${proto}://${location.host}/ws?t=${encodeURIComponent(TOKEN)}`); } catch { return scheduleRetry(); }
    ws = sock;
    sock.onopen = () => { lastSeen = Date.now(); };
    sock.onmessage = (e) => {
      lastSeen = Date.now();
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hello') {
        // La computadora se actualizó mientras esta página seguía abierta: se recarga para quedar en la misma versión.
        if (host.version && m.version && host.version !== m.version) { location.reload(); return; }
        host = m; retries = 0; setStatus('open'); applyHost(); showUpdate(m.update);
      } else if (m.t === 'update') showUpdate(m.update);
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      releaseAll();
      retries++;
      setStatus('closed');
      scheduleRetry();
    };
    sock.onerror = () => {};
  }
  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, Math.min(4000, 400 * 2 ** Math.min(retries, 4)));
  }
  $('status').addEventListener('click', () => {
    retries = 0;
    if (ws) { try { ws.close(); } catch { /* ya cerrado */ } }
    ws = null;
    connect();
  });
  // Latido: mantiene viva la conexión y detecta cortes silenciosos (pantalla bloqueada, WiFi).
  setInterval(() => {
    if (ws && ws.readyState === 1) {
      send({ t: 'ping' });
      if (Date.now() - lastSeen > 20000) { try { ws.close(); } catch { /* nada */ } }
    }
  }, 7000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (!ws || ws.readyState > 1) { retries = 0; connect(); }
      requestWake();
    }
  });
  window.addEventListener('pageshow', () => { if (!ws || ws.readyState > 1) { retries = 0; connect(); } });
  window.addEventListener('online', () => { retries = 0; connect(); });

  // ---------- Pantalla encendida ----------
  let wakeLock = null;
  async function requestWake() {
    if (!S.wake || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* no disponible */ }
  }
  function releaseWake() { if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; } }

  // ---------- Aviso de pantalla completa ----------
  const standalone = window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  let bannerSeen = false;
  try { bannerSeen = localStorage.getItem('cr.banner') === '1'; } catch { /* nada */ }
  if (!standalone && !bannerSeen && /iPhone|iPad/.test(navigator.userAgent)) $('banner').hidden = false;
  $('bannerX').addEventListener('click', () => {
    $('banner').hidden = true;
    try { localStorage.setItem('cr.banner', '1'); } catch { /* nada */ }
  });

  // ---------- Mensajes visuales ----------
  let flashTimer = 0;
  function flash(txt) {
    const f = $('flash');
    f.textContent = txt;
    f.classList.add('on');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => f.classList.remove('on'), 700);
  }
  const hint = $('hint');
  let hintGone = false;
  function dismissHint() { if (!hintGone) { hintGone = true; hint.classList.add('gone'); } }

  // ---------- Touchpad ----------
  const pad = $('pad');
  const acc = { dx: 0, dy: 0, sx: 0, sy: 0 };
  let raf = 0;
  function flush() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (Math.abs(acc.dx) > 0.01 || Math.abs(acc.dy) > 0.01) {
      sendRaw({ t: 'move', dx: +acc.dx.toFixed(2), dy: +acc.dy.toFixed(2) });
      acc.dx = acc.dy = 0;
    }
    if (Math.abs(acc.sx) > 0.01 || Math.abs(acc.sy) > 0.01) {
      sendRaw({ t: 'scroll', dx: +acc.sx.toFixed(2), dy: +acc.sy.toFixed(2) });
      acc.sx = acc.sy = 0;
    }
  }
  const schedule = () => flush(); // sin esperar al próximo cuadro: menos latencia

  function movePointer(dx, dy, dt) {
    let g = S.speed;
    if (S.accel) {
      const v = Math.hypot(dx, dy) / Math.max(dt, 4); // px por ms
      g *= 1 + Math.min(v, 3) * 0.5;
    }
    acc.dx += dx * g;
    acc.dy += dy * g;
    schedule();
  }
  function scrollBy(dx, dy) {
    const k = S.scroll * 1.6 * (S.natural ? 1 : -1);
    acc.sx += dx * k;
    acc.sy += dy * k;
    schedule();
  }

  const SWIPE_MIN = 55;
  const TAP_MOVE = 8;
  const TAP_TIME = 260;
  let mode = 'idle'; // idle | point | drag | two | three | ignore
  let pts = new Map(); // id -> {x, y, t}
  let g = null;        // estado del gesto actual
  let lastTap = { t: 0, x: 0, y: 0 };
  let dragDown = false;

  const live = (e) => Array.from(e.targetTouches);
  const centroid = (list) => {
    let x = 0; let y = 0;
    for (const t of list) { x += t.clientX; y += t.clientY; }
    return { x: x / list.length, y: y / list.length };
  };
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

  function beginMode(list) {
    const now = performance.now();
    if (list.length === 1) {
      const t = list[0];
      mode = 'point';
      g = { sx: t.clientX, sy: t.clientY, px: t.clientX, py: t.clientY, pt: now, t0: now, moved: false };
      if (S.tap && now - lastTap.t < 330 && Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 40) {
        mode = 'drag';
        dragDown = true;
        send({ t: 'down', b: 'l' });
        flash('Arrastrar');
      }
    } else if (list.length === 2) {
      const c = centroid(list);
      mode = 'two';
      g = { cx: c.x, cy: c.y, sx: c.x, sy: c.y, d: dist(list[0], list[1]), d0: dist(list[0], list[1]), t0: now, kind: '', pinch: 0, moved: false };
    } else if (list.length >= 3) {
      const c = centroid(list.slice(0, 3));
      mode = 'three';
      g = { sx: c.x, sy: c.y, cx: c.x, cy: c.y, t0: now };
    }
  }

  pad.addEventListener('touchstart', (e) => {
    e.preventDefault();
    dismissHint();
    if (dragDown && mode !== 'drag') { send({ t: 'up', b: 'l' }); dragDown = false; }
    const list = live(e);
    if (mode === 'idle' || list.length >= 2) beginMode(list);
    else mode = 'ignore';
  }, { passive: false });

  pad.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const list = live(e);
    const now = performance.now();
    if (mode === 'point' || mode === 'drag') {
      const t = list[0];
      if (!t) return;
      if (!g.moved && Math.hypot(t.clientX - g.sx, t.clientY - g.sy) > TAP_MOVE) g.moved = true;
      if (g.moved || mode === 'drag') {
        movePointer(t.clientX - g.px, t.clientY - g.py, now - g.pt);
        g.px = t.clientX; g.py = t.clientY; g.pt = now;
      }
    } else if (mode === 'two' && list.length >= 2) {
      const c = centroid(list.slice(0, 2));
      const d = dist(list[0], list[1]);
      const dC = Math.hypot(c.x - g.sx, c.y - g.sy);
      const dD = Math.abs(d - g.d0);
      if (!g.kind && Math.max(dC, dD) > 12) g.kind = dD > dC * 1.3 ? 'pinch' : 'scroll';
      if (g.kind === 'scroll') {
        scrollBy(c.x - g.cx, c.y - g.cy);
        g.moved = true;
      } else if (g.kind === 'pinch') {
        g.pinch += d - g.d;
        while (g.pinch > 38) { g.pinch -= 38; send({ t: 'gesture', g: 'zoomIn' }); flash('Acercar'); }
        while (g.pinch < -38) { g.pinch += 38; send({ t: 'gesture', g: 'zoomOut' }); flash('Alejar'); }
        g.moved = true;
      }
      g.cx = c.x; g.cy = c.y; g.d = d;
    } else if (mode === 'three' && list.length >= 3) {
      const c = centroid(list.slice(0, 3));
      g.cx = c.x; g.cy = c.y;
    }
  }, { passive: false });

  function endTouches(e) {
    e.preventDefault();
    const list = live(e);
    const now = performance.now();
    if (mode === 'point') {
      if (!g.moved && now - g.t0 < TAP_TIME && S.tap) {
        send({ t: 'click', b: 'l' });
        lastTap = { t: now, x: g.sx, y: g.sy };
      }
    } else if (mode === 'drag') {
      if (dragDown) { send({ t: 'up', b: 'l' }); dragDown = false; }
    } else if (mode === 'two') {
      if (!g.moved && now - g.t0 < 320) { send({ t: 'click', b: 'r' }); flash('Clic derecho'); }
    } else if (mode === 'three') {
      const dx = g.cx - g.sx;
      const dy = g.cy - g.sy;
      if (Math.hypot(dx, dy) < 14 && now - g.t0 < 350) { send({ t: 'gesture', g: 'tap3' }); flash('Tres dedos'); }
      else if (Math.abs(dx) > SWIPE_MIN || Math.abs(dy) > SWIPE_MIN) {
        const horizontal = Math.abs(dx) > Math.abs(dy);
        const name = horizontal ? (dx < 0 ? 'swipeLeft' : 'swipeRight') : (dy < 0 ? 'swipeUp' : 'swipeDown');
        send({ t: 'gesture', g: name });
        flash({ swipeUp: 'Vista general', swipeDown: 'Escritorio', swipeLeft: 'Siguiente espacio', swipeRight: 'Espacio anterior' }[name]);
      }
    }
    // Con dedos que quedan apoyados no reiniciamos: así no hay saltos al levantar de a uno.
    mode = list.length === 0 ? 'idle' : 'ignore';
    if (list.length === 0) g = null;
  }
  pad.addEventListener('touchend', endTouches, { passive: false });
  pad.addEventListener('touchcancel', (e) => { endTouches(e); }, { passive: false });
  // Evita el zoom/gesto del sistema sobre la superficie.
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) pad.addEventListener(ev, (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => {
    if (!e.target.closest('#sheet, #media')) e.preventDefault(); // el panel de video se desliza con el celular acostado
  }, { passive: false });

  function releaseAll() {
    mode = 'idle'; g = null;
    dragDown = false;
    $('clickL').classList.remove('down');
  }

  // ---------- Botones de clic (izquierdo con "mantener" para arrastrar con otro dedo) ----------
  const cl = $('clickL');
  const cr = $('clickR');
  cl.addEventListener('touchstart', (e) => { e.preventDefault(); cl.classList.add('down'); send({ t: 'down', b: 'l' }); }, { passive: false });
  const upL = (e) => { e.preventDefault(); if (cl.classList.contains('down')) { cl.classList.remove('down'); send({ t: 'up', b: 'l' }); } };
  cl.addEventListener('touchend', upL, { passive: false });
  cl.addEventListener('touchcancel', upL, { passive: false });
  cr.addEventListener('touchstart', (e) => { e.preventDefault(); cr.classList.add('down'); send({ t: 'click', b: 'r' }); }, { passive: false });
  const upR = (e) => { e.preventDefault(); cr.classList.remove('down'); };
  cr.addEventListener('touchend', upR, { passive: false });
  cr.addEventListener('touchcancel', upR, { passive: false });
  // Para pruebas con mouse en una computadora.
  cl.addEventListener('mousedown', () => send({ t: 'down', b: 'l' }));
  cl.addEventListener('mouseup', () => send({ t: 'up', b: 'l' }));
  cr.addEventListener('mousedown', () => send({ t: 'click', b: 'r' }));

  // ---------- Multimedia ----------
  const btnMedia = $('btnMedia');
  btnMedia.addEventListener('click', () => {
    const open = $('media').hidden;
    $('media').hidden = !open;
    btnMedia.setAttribute('aria-pressed', String(open));
    try { localStorage.setItem('cr.media', open ? '1' : '0'); } catch { /* nada */ }
  });
  try { if (localStorage.getItem('cr.media') === '1') { $('media').hidden = false; btnMedia.setAttribute('aria-pressed', 'true'); } } catch { /* nada */ }
  // Volumen del reproductor (Stremio, YouTube...): por HDMI la Mac no puede cambiar el del sistema.
  const PLAYER_VOL = { volup: 'up', voldown: 'down', mute: 'm' };
  const mediaPress = (b) => {
    const pk = S.playerVol && PLAYER_VOL[b.dataset.media];
    if (pk) send({ t: 'key', k: pk, m: [] });
    else if (b.dataset.media) send({ t: 'media', k: b.dataset.media });
    else if (b.dataset.key) send({ t: 'key', k: b.dataset.key, m: b.dataset.mods ? b.dataset.mods.split(',') : [] });
  };
  $('media').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b && !b.classList.contains('rep')) mediaPress(b);
    else if (b && e.detail === 0) mediaPress(b); // activado sin tocar (VoiceOver o teclado)
  });
  // El volumen se repite mientras se mantiene apretado.
  let volTimer = 0; let volInt = 0;
  const volStop = () => { clearTimeout(volTimer); clearInterval(volInt); };
  for (const b of document.querySelectorAll('#media .rep')) {
    b.addEventListener('pointerdown', () => {
      volStop(); mediaPress(b);
      volTimer = setTimeout(() => { volInt = setInterval(() => mediaPress(b), 160); }, 380);
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, volStop);
  }
  window.addEventListener('blur', volStop);
  document.addEventListener('visibilitychange', volStop);
  const showSubs = (open) => { $('subs').hidden = !open; $('btnSubs').setAttribute('aria-expanded', String(open)); };
  $('btnSubs').addEventListener('click', () => {
    const open = $('subs').hidden;
    showSubs(open);
    try { localStorage.setItem('cr.subs', open ? '1' : '0'); } catch { /* nada */ }
  });
  try { showSubs(localStorage.getItem('cr.subs') === '1'); } catch { /* nada */ }

  // ---------- Teclado ----------
  const kb = $('kb');
  const SENT = '​';
  const mods = new Set();
  const btnKb = $('btnKb');
  function resetKb() {
    kb.value = SENT;
    try { kb.setSelectionRange(1, 1); } catch { /* nada */ }
  }
  function updateMods() {
    for (const b of document.querySelectorAll('.mod')) b.classList.toggle('on', mods.has(b.dataset.mod));
  }
  const modList = () => ['ctrl', 'alt', 'meta', 'shift'].filter((m) => mods.has(m));
  function typeChar(ch) {
    const m = modList();
    if (m.length && !(m.length === 1 && m[0] === 'shift')) {
      const lower = ch.toLowerCase();
      const name = lower === ' ' ? 'space' : lower;
      send({ t: 'key', k: name, m });
      mods.clear(); updateMods();
      return;
    }
    send({ t: 'text', s: m.includes('shift') ? ch.toUpperCase() : ch });
    if (m.length) { mods.clear(); updateMods(); }
  }
  function sendText(s) {
    let buf = '';
    const flushBuf = () => { if (buf) { send({ t: 'text', s: buf }); buf = ''; } };
    for (const ch of s) {
      if (ch === '\n') { flushBuf(); send({ t: 'key', k: 'enter', m: modList() }); continue; }
      if (modList().length) { flushBuf(); typeChar(ch); } else buf += ch;
    }
    flushBuf();
  }
  function readKb() {
    const v = kb.value;
    if (v === SENT) return;
    if (!v.startsWith(SENT)) {
      send({ t: 'key', k: 'backspace', m: [] });
      const rest = v.replace(/​/g, '');
      if (rest) sendText(rest);
    } else {
      sendText(v.slice(1).replace(/​/g, ''));
    }
    resetKb();
  }
  kb.addEventListener('input', (e) => { if (!e.isComposing) readKb(); });
  kb.addEventListener('compositionend', () => setTimeout(readKb, 0));
  kb.addEventListener('keydown', (e) => {
    // Teclado físico o teclas que iOS sí informa.
    const map = { Backspace: 'backspace', Enter: 'enter', Tab: 'tab', Escape: 'escape', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    if (map[e.key] && e.key !== 'Backspace' && e.key !== 'Enter') { e.preventDefault(); send({ t: 'key', k: map[e.key], m: modList() }); }
  });
  function setKeyboard(open) {
    $('keys').hidden = !open;
    btnKb.setAttribute('aria-pressed', String(open));
    if (open) { resetKb(); kb.focus(); } else { kb.blur(); mods.clear(); updateMods(); }
  }
  btnKb.addEventListener('click', () => setKeyboard($('keys').hidden));
  kb.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== kb && !$('keys').hidden) setKeyboard(false); }, 150); });

  // Las teclas especiales no deben quitarle el foco al teclado.
  const keysBar = $('keys');
  keysBar.addEventListener('pointerdown', (e) => e.preventDefault());
  keysBar.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  let repTimer = 0; let repInt = 0;
  const stopRepeat = () => { clearTimeout(repTimer); clearInterval(repInt); };
  keysBar.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mod) {
      const m = b.dataset.mod;
      if (mods.has(m)) mods.delete(m); else mods.add(m);
      updateMods();
      return;
    }
    const press = () => { send({ t: 'key', k: b.dataset.key, m: modList() }); };
    press();
    if (b.classList.contains('rep')) {
      stopRepeat();
      repTimer = setTimeout(() => { repInt = setInterval(press, 70); }, 380);
    } else if (modList().length) { mods.clear(); updateMods(); }
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) keysBar.addEventListener(ev, stopRepeat);

  function applyHost() {
    const mac = host.os === 'mac';
    $('modMeta').querySelector('use').setAttribute('href', mac ? '#i-command' : '#i-grid-2x2');
    $('modMeta').setAttribute('aria-label', mac ? 'Comando' : 'Windows');
    if (!mac) $('modAlt').textContent = 'Alt';
    $('about').textContent = `Controlando: ${host.name || 'esta computadora'} (${mac ? 'Mac' : 'Windows'}).`;
  }

  // ---------- Actualizaciones ----------
  // Esta página la entrega la computadora: actualizar esa app actualiza las dos cosas.
  let upd = null;
  function showUpdate(u) {
    upd = u || null;
    $('upd').hidden = !upd;
    if (!upd) return;
    const pc = host.os === 'mac' ? 'la Mac' : 'la PC';
    const available = upd.status === 'available';
    $('updTitle').textContent = 'Versión ' + (host.version || '');
    $('updMsg').textContent = {
      idle: 'Se actualiza junto con ' + pc, checking: 'Buscando…', uptodate: 'Está al día. Se actualiza junto con ' + pc,
      available: `Hay una nueva: ${upd.latest}. Se actualizan el celular y ${pc}`, downloading: 'Descargando…',
      ready: 'Reiniciando. Vuelve sola en unos segundos', error: upd.message, 'needs-install': upd.message,
    }[upd.status] || '';
    const b = $('btnUpd');
    b.textContent = available ? 'Actualizar' : upd.status === 'error' ? 'Reintentar' : 'Buscar';
    b.classList.toggle('primary', available);
    b.disabled = ['checking', 'downloading', 'ready'].includes(upd.status);
  }
  $('btnUpd').addEventListener('click', () => send({ t: 'update', a: upd && upd.status === 'available' ? 'install' : 'check' }));

  // ---------- Ajustes ----------
  const sheet = $('sheet'); const scrim = $('scrim');
  const openSheet = () => { sheet.hidden = false; scrim.hidden = false; };
  const closeSheet = () => { sheet.hidden = true; scrim.hidden = true; saveSettings(); };
  $('btnSet').addEventListener('click', openSheet);
  $('sheetClose').addEventListener('click', closeSheet);
  scrim.addEventListener('click', closeSheet);
  function bindSettings() {
    const sp = $('sSpeed'); const sc = $('sScroll');
    sp.value = S.speed; sc.value = S.scroll;
    $('vSpeed').textContent = Number(S.speed).toFixed(1) + '×';
    $('vScroll').textContent = Number(S.scroll).toFixed(1) + '×';
    sp.addEventListener('input', () => { S.speed = +sp.value; $('vSpeed').textContent = S.speed.toFixed(1) + '×'; });
    sc.addEventListener('input', () => { S.scroll = +sc.value; $('vScroll').textContent = S.scroll.toFixed(1) + '×'; });
    const bind = (id, key, after) => {
      const el = $(id);
      el.checked = !!S[key];
      el.addEventListener('change', () => { S[key] = el.checked; saveSettings(); if (after) after(); });
    };
    bind('cAccel', 'accel');
    bind('cNatural', 'natural');
    bind('cTap', 'tap');
    bind('cPlayerVol', 'playerVol');
    bind('cButtons', 'buttons', () => $('clicks').classList.toggle('off', !S.buttons));
    bind('cWake', 'wake', () => { if (S.wake) requestWake(); else releaseWake(); });
    $('clicks').classList.toggle('off', !S.buttons);
  }
  bindSettings();

  connect();
  requestWake();
  // Primer toque: algunos iPhone solo permiten mantener la pantalla encendida tras un gesto.
  document.addEventListener('touchend', () => { if (!wakeLock) requestWake(); }, { once: true, passive: true });
})();
