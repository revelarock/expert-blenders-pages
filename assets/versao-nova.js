(() => {
  'use strict';
  // Avisa, nas telas administrativas, quando o painel aberto ficou mais antigo que o publicado.
  // Compara os arquivos (nome com hash do build) da página aberta com os do site no ar.
  const CHECK_MS = 5 * 60 * 1000, MIN_GAP_MS = 30 * 1000, SAVE_WAIT_MS = 10 * 1000;
  const assets = html => [...new Set(html.match(/\/assets\/[\w.-]+\.[0-9a-f]{12}\.(?:js|css)/g) || [])];
  const loaded = new Set(assets([...document.querySelectorAll('script[src],link[rel="stylesheet"]')]
    .map(node => node.getAttribute('src') || node.getAttribute('href')).join('\n')));
  if (!loaded.size) return; // Desenvolvimento local, sem hash.
  const isAdmin = () => /\/admin(\/|$|\?)/.test(location.hash || location.pathname);
  let lastCheck = 0, banner = null;

  async function check() {
    if (banner || !isAdmin() || document.visibilityState !== 'visible' || Date.now() - lastCheck < MIN_GAP_MS) return;
    lastCheck = Date.now();
    try {
      const response = await fetch(`/?versao=${lastCheck}`, { cache: 'no-store', credentials: 'omit' });
      if (response.ok && assets(await response.text()).some(file => !loaded.has(file))) show();
    } catch { /* Sem internet: tenta de novo na próxima verificação. */ }
  }

  function show() {
    if (banner) return;
    banner = document.createElement('div');
    banner.className = 'new-version-banner';
    banner.setAttribute('role', 'status');
    banner.innerHTML = '<span>Há uma versão nova do painel.</span><button class="button button-small" type="button">Atualizar agora</button>';
    banner.querySelector('button').addEventListener('click', update);
    document.body.append(banner);
  }

  async function update(event) {
    event.currentTarget.disabled = true;
    event.currentTarget.textContent = 'Atualizando…';
    // O clique tira o foco do campo em edição e dispara a gravação: espera ela terminar.
    const limit = Date.now() + SAVE_WAIT_MS;
    do await new Promise(done => setTimeout(done, 300));
    while (document.querySelector('[data-real-card][aria-busy="true"]') && Date.now() < limit);
    try { await fetch(location.pathname + location.search, { cache: 'reload' }); } catch { /* A recarga abaixo tenta de novo. */ }
    location.reload();
  }

  setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  window.addEventListener('hashchange', check);
  setTimeout(check, 3000);
})();
