(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let last = null;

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
    $('login').checked = !!s.login;
    $('log').textContent = (s.logs || []).join('\n');
    $('foot').textContent = s.isMac
      ? 'Cerrar la ventana no apaga el control: sigue activo desde el Dock y la barra de menú.'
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
  $('btnAccess').addEventListener('click', () => window.api.access());
  $('login').addEventListener('change', (e) => window.api.login(e.target.checked));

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
      li.textContent = line;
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
