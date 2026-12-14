(() => {
  'use strict';
  // Botão de olho para mostrar/ocultar a senha nos formulários de login do painel.
  // Uso no HTML: <span class="pw-field"><input type="password" ...><button type="button" class="pw-toggle" data-pw-toggle ...></button></span>
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 3l18 18M10.6 5.1A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';

  window.BlendersPasswordToggle = () =>
    `<button type="button" class="pw-toggle" data-pw-toggle aria-label="Mostrar senha" aria-pressed="false" title="Mostrar senha">${EYE}</button>`;

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-pw-toggle]');
    if (!button) return;
    event.preventDefault();
    const input = button.closest('.pw-field')?.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    const label = show ? 'Ocultar senha' : 'Mostrar senha';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(show));
    button.title = label;
    button.innerHTML = show ? EYE_OFF : EYE;
    input.focus({ preventScroll: true });
  });
})();
