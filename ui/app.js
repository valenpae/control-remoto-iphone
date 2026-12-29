(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let last = null;
  let loginError = '';

  function render(s) {
    last = s;
    $('power').classList.toggle('on', s.on);
    $('toggle').checked = s.on;
    let sub = 'Apagado';
    if (s.error) sub = s.error;
    else if (s.on) sub = s.client.connected ? `${s.client.device} conectado` : 'Encendido · esperando al celular';
    $('subtitle').textContent = sub;

    $('access').hidden = !(s.isMac && s.needsAccess && s.on);
    $('linkCard').hidden = !(s.on && s.links.main);
    if (s.on && s.links.main) {
      if ($('qr').getAttribute('src') !== s.qr) $('qr').src = s.qr;
      $('link').value = s.links.main;
      const hasAlt = !!s.links.alt;
      $('more').hidden = !hasAlt;
      $('linkAlt').value = s.links.alt || '';
    }
    const u = s.update || { status: 'off' };
    $('updCard').hidden = u.status === 'off';
    $('updCard').classList.toggle('available', u.status === 'available');
    $('verText').textContent = 'Versión ' + (s.version || '');
    const msgs = {
      idle: 'Se busca sola al abrir', checking: 'Buscando…', uptodate: 'Estás al día',
      available: 'Hay una versión nueva: ' + (u.latest || ''), downloading: 'Descargando…', ready: 'Lista, reiniciando…',
      error: u.message || 'No se pudo buscar', 'needs-install': u.message || '',
    };
    $('updMsg').textContent = msgs[u.status] || '';
    const btn = $('btnUpd');
    btn.disabled = ['checking', 'downloading', 'ready'].includes(u.status);
    btn.classList.toggle('primary', u.status === 'available');
    btn.textContent = u.status === 'available' ? 'Actualizar y reiniciar' : u.status === 'error' ? 'Reintentar' : 'Buscar actualizaciones';
    $('login').checked = !!s.login;
    $('loginText').textContent = s.isMac ? 'Abrir al iniciar la Mac' : 'Abrir al iniciar Windows';
    $('loginHint').textContent = loginError || (s.isMac
      ? 'Arranca sin ventana, solo con el ícono de la barra de menú'
      : 'Arranca sin ventana, solo con el ícono junto al reloj');
    $('log').textContent = (s.logs || []).join('\n');
    $('foot').textContent = s.isMac
      ? 'Al cerrar la ventana sigue activo arriba, en la barra de menú. Para cerrarlo del todo: ese ícono → Cerrar del todo.'
      : 'Cerrar la ventana no apaga el control: sigue activo en la bandeja, junto al reloj.';
  }

  $('toggle').addEventListener('change', async (e) => {
    const on = e.target.checked;
    $('subtitle').textContent = on ? 'Encendiendo…' : 'Apagando…';
    render(await window.api.toggle(on));
  });
  $('btnCopy').addEventListener('click', async (e) => {
    await window.api.copy('main');
    e.target.textContent = '¡Copiado!';
    setTimeout(() => { e.target.textContent = 'Copiar'; }, 1400);
  });
  $('btnCopyAlt').addEventListener('click', async (e) => {
    await window.api.copy('alt');
    e.target.textContent = '¡Copiado!';
    setTimeout(() => { e.target.textContent = 'Copiar'; }, 1400);
  });
  $('btnRegen').addEventListener('click', async () => {
    if (!confirm('Se genera un enlace nuevo y el que ya guardaste en el iPhone deja de funcionar. ¿Seguir?')) return;
    render(await window.api.regen());
  });
  $('btnUpd').addEventListener('click', async () => {
    if (last && last.update && last.update.status === 'available') render(await window.api.updateInstall());
    else render(await window.api.updateCheck());
  });
  $('btnAccess').addEventListener('click', () => window.api.access());
  $('login').addEventListener('change', async (e) => {
    loginError = (await window.api.login(e.target.checked)).error;
    render(await window.api.state());
  });

  $('btnTest').addEventListener('click', async (e) => {
    const btn = e.target;
    const out = $('testOut');
    btn.disabled = true;
    btn.textContent = 'Probando…';
    out.hidden = false;
    out.innerHTML = '';
    const res = await window.api.selftest();
    for (const line of res.steps) {
      const li = document.createElement('li');
      const icon = line.startsWith('✓') ? 'check' : line.startsWith('✗') ? 'x' : '';
      if (icon) li.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-${icon}"/></svg> `;
      li.append(icon ? line.slice(1).trim() : line);
      li.className = line.startsWith('✓') ? 'ok' : line.startsWith('✗') ? 'bad' : '';
      out.appendChild(li);
    }
    btn.disabled = false;
    btn.textContent = 'Probar';
    if (res.needsAccess) $('access').hidden = false;
  });

  // Ganchos para la prueba de teclado (los llama la app principal).
  window.__prepareTypeTest = () => { const i = $('typeTest'); i.value = ''; i.focus(); return true; };
  window.__readTypeTest = () => { const i = $('typeTest'); const v = i.value; i.value = ''; i.blur(); return v; };

  window.api.onState(render);
  window.api.state().then(render);
})();
