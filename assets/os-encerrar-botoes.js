(() => {
  'use strict';
  // Botões e avisos de encerramento, iguais em /admin/real e /admin/pedidos.
  // Avulso gera venda. Contrato ativo nunca gera venda: o robô conclui a OS na Conta Azul.
  const CONTRACT_CLOSE_STUCK_MS = 20 * 60 * 1000; // Mesmo prazo do banco para liberar nova tentativa.
  const SALE_LOCKED = ['criada', 'processando', 'revisar'];
  const core = () => window.KanbanSupabaseCore;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const isContract = card => card.modalidade_cliente === 'contrato_ativo';
  const contractRunning = card => card.encerramento_status === 'processando' && Date.now() - Date.parse(card.encerramento_em) < CONTRACT_CLOSE_STUCK_MS;

  function buttonHTML(card, disabled) {
    const id = esc(card.request_id), off = disabled ? 'disabled' : '';
    if (isContract(card)) {
      if (card.encerramento_status === 'concluida' || contractRunning(card)) return '';
      return `<button class="button button-small" type="button" data-close-contract-os="${id}" ${off}>Encerrar na Conta Azul</button>`;
    }
    if (SALE_LOCKED.includes(card.venda_status)) return '';
    return `<button class="button button-small" type="button" data-close-os="${id}" ${off}>Encerrar</button>`;
  }

  // Com o card fechado: só onde há o que encerrar (cards "A confirmar" e avulsos já finalizados ficam sem atalho).
  function quickHTML(card, disabled) {
    if (!isContract(card) && (card.modalidade_cliente !== 'avulso' || card.etapa === 'finalizado')) return '';
    const button = buttonHTML(card, disabled);
    return button ? `<div class="real-card-quick-close">${button}</div>` : '';
  }

  function contractStatusHTML(card) {
    if (!card.encerramento_status) return '';
    const label = core().CONTRACT_CLOSE_STATUSES[card.encerramento_status] || 'Situação do encerramento não reconhecida';
    const tone = { concluida: 'success', processando: 'info' }[card.encerramento_status] || 'error';
    const detail = card.encerramento_status === 'processando'
      ? contractRunning(card) ? '. Leva alguns minutos; atualize o quadro para ver o resultado.' : ' há mais de 20 minutos. Confira a OS na Conta Azul; você já pode tentar de novo.'
      : card.encerramento_mensagem ? `. ${card.encerramento_mensagem}` : '';
    return `<div class="real-message" data-contract-close-status="${esc(card.encerramento_status)}" data-tone="${tone}">${esc(label + detail)}</div>`;
  }

  function saleStatusHTML(card) {
    if (!card.venda_status) return '';
    const label = core().SALE_STATUSES[card.venda_status] || 'Situação da venda não reconhecida';
    const tone = { criada: 'success', processando: 'info' }[card.venda_status] || 'error';
    let detail = card.venda_status === 'criada' ? ` nº ${card.venda_numero ?? '—'}` : card.venda_mensagem ? `. ${card.venda_mensagem}` : '';
    if (card.venda_status === 'processando') detail = Date.now() - Date.parse(card.venda_em) > 5 * 60 * 1000
      ? ' há mais de 5 minutos. Confira no Conta Azul se a venda existe antes de criar outra.' : '. Atualize o quadro em instantes.';
    return `<div class="real-message" data-sale-status="${esc(card.venda_status)}" data-tone="${tone}">${esc(label + detail)}</div>`;
  }

  // Devolve true quando o clique era num botão de encerrar.
  function handleClick(event, { cards, client, allowed, onFinished }) {
    const contract = event.target.closest('[data-close-contract-os]');
    const button = contract || event.target.closest('[data-close-os]');
    if (!button) return false;
    const id = contract ? button.dataset.closeContractOs : button.dataset.closeOs;
    const card = cards.find(row => String(row.request_id) === id);
    if (!card || !client || !allowed(card)) return true;
    const getToken = async () => (await client.auth.getSession()).data?.session?.access_token || '';
    if (contract) {
      const getStatus = async () => (await client.from(core().CARD_TABLE).select('encerramento_status,encerramento_mensagem').eq('request_id', card.request_id).single()).data;
      window.ExpertBlendersContractClosing?.({ card, getToken, getStatus, onFinished });
    } else window.ExpertBlendersClosing?.({ card, core: core(), getToken, onFinished });
    return true;
  }

  window.ExpertBlendersClosingUI = Object.freeze({ buttonHTML, quickHTML, statusHTML: card => saleStatusHTML(card) + contractStatusHTML(card), handleClick });
})();
