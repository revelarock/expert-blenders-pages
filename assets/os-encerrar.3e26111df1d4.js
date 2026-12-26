(() => {
  'use strict';
  // Botão "Encerrar": mostra o resumo, pede confirmação e aciona o n8n, que cria a
  // venda no Conta Azul e finaliza o card. O banco impede duas vendas para a mesma OS.
  const WEBHOOK = 'https://n8n.smartdatatech.com.br/webhook/blender-expert-encerrar-os-v1';
  const TIMEOUT_MS = 120000;
  const REASONS = Object.freeze({
    sessao: 'Sua sessão expirou. Entre de novo no painel e tente outra vez. Nenhuma venda foi criada.',
    sem_permissao: 'Seu usuário não tem permissão para encerrar OS. Nenhuma venda foi criada.',
    dados_mudaram: 'O valor ou o pagamento mudou enquanto esta janela estava aberta. Feche, confira o card e tente de novo. Nenhuma venda foi criada.',
    orcamento_nao_aprovado: 'O orçamento desta OS não está aprovado. Nenhuma venda foi criada.',
    contrato_ativo: 'Este card é de contrato ativo: a OS não gera venda. Nenhuma venda foi criada.',
    sem_modalidade: 'Falta marcar a modalidade do chamado como Avulso. Nenhuma venda foi criada.',
    sem_valor: 'Falta o valor do orçamento. Nenhuma venda foi criada.',
    sem_pagamento: 'Falta a forma de pagamento ou o número de parcelas. Nenhuma venda foi criada.',
    sem_cliente: 'Este card não está vinculado a um cliente do Conta Azul. Nenhuma venda foi criada.',
    venda_processando: 'A venda desta OS já está sendo criada. Atualize o quadro em instantes.',
    venda_revisar: 'Sem confirmação do Conta Azul. Confira lá se a venda existe antes de tentar de novo.',
    venda_erro: 'O Conta Azul recusou a venda. Nenhuma venda foi criada.',
    indisponivel: 'O banco de dados não respondeu agora. Atualize o quadro e confira a situação antes de tentar de novo.'
  });

  function resultMessage(data) {
    if (data?.ok) return { tone: 'success', text: `Venda nº ${data.venda_numero} criada no Conta Azul.${data.card_atualizado ? ' O card foi finalizado.' : ' O card não foi atualizado: anote o número da venda e avise o suporte. Não crie outra.'}` };
    if (data?.motivo === 'venda_criada') return { tone: 'error', text: `Esta OS já tem a venda nº ${data.venda_numero ?? '—'}. Nenhuma outra foi criada.` };
    return { tone: 'error', text: data?.mensagem || REASONS[data?.motivo] || 'Não foi possível confirmar. Atualize o quadro e confira a situação da venda antes de tentar de novo.' };
  }

  function el(tag, props = {}, children = []) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...[].concat(children).filter(Boolean));
    return node;
  }

  function open({ card, core, getToken, onFinished }) {
    if (!card?.request_id || document.getElementById('os-closing-dialog')?.open) return;
    document.getElementById('os-closing-dialog')?.remove();
    const missing = core.closingPendencies(card);
    const dialog = el('dialog', { id: 'os-closing-dialog' });
    dialog.setAttribute('aria-labelledby', 'os-closing-title');
    dialog.style.cssText = 'width:min(520px,94vw);max-height:92vh;box-sizing:border-box;padding:22px;border:1px solid #d9cfc2;border-radius:16px;background:#fff;color:#2a1f19;font:16px/1.5 Inter,Poppins,system-ui,sans-serif';
    const title = el('h2', { id: 'os-closing-title', textContent: `Encerrar OS ${card.numero_os}` });
    title.style.cssText = 'margin:0 0 6px;font-size:22px;font-family:Poppins,system-ui,sans-serif';
    const intro = el('p', { textContent: missing.length ? 'Esta OS ainda não pode ser encerrada.' : 'Será criada uma venda aprovada no Conta Azul e a OS irá para Finalizado. Confira:' });
    intro.style.cssText = 'margin:0 0 14px;color:#6b5d52;font-size:15px';
    const list = el('dl');
    list.style.cssText = 'display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:0 0 16px';
    for (const [name, value] of [['Cliente', card.cliente_nome || 'Não informado'], ['Valor', core.formatCurrency(card.valor_orcamento)], ['Pagamento', core.paymentLabel(card.forma_pagamento, card.parcelas)], ['Vendedor', 'H4P'], ['Item', 'Visita técnica - manutenção simples']]) {
      const dt = el('dt', { textContent: name }), dd = el('dd', { textContent: value });
      dt.style.cssText = 'color:#6b5d52'; dd.style.cssText = 'margin:0;font-weight:600;overflow-wrap:anywhere';
      list.append(dt, dd);
    }
    const notice = el('div', { textContent: missing.length ? `Falta no card: ${missing.join(', ')}.` : '' });
    notice.setAttribute('role', 'status');
    const paint = tone => { notice.hidden = !notice.textContent; notice.style.cssText = `margin:0 0 14px;padding:10px 12px;border-radius:10px;font-size:15px;${{ success: 'background:#e3f3ea;color:#14573a', info: 'background:#f6efe4;color:#24160f' }[tone] || 'background:#fff3dd;color:#7a4a08'}`; };
    paint('error');
    const css = 'min-height:44px;padding:0 18px;border-radius:999px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer';
    const confirm = el('button', { type: 'button', textContent: 'Criar venda e encerrar', hidden: missing.length > 0 });
    confirm.style.cssText = `${css};border:0;background:#1f7a4d;color:#fff`;
    const cancel = el('button', { type: 'button', textContent: missing.length ? 'Fechar' : 'Cancelar' });
    cancel.style.cssText = `${css};border:1.5px solid #cbb69e;background:#fff;color:#24160f`;
    const actions = el('div', {}, [confirm, cancel]);
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px';
    if (missing.length) confirm.style.display = 'none';

    let busy = false, sent = false;
    confirm.addEventListener('click', async () => {
      if (sent || missing.length) return;
      busy = sent = true; confirm.disabled = cancel.disabled = true;
      notice.textContent = 'Criando a venda no Conta Azul… Isso pode levar até 1 minuto. Não feche a página.'; paint('info');
      let result;
      try {
        const token = await getToken();
        if (!token) result = resultMessage({ motivo: 'sessao' });
        else {
          const response = await fetch(WEBHOOK, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ request_id: card.request_id, valor: Number(card.valor_orcamento), forma_pagamento: card.forma_pagamento, parcelas: card.parcelas ?? null }),
            signal: AbortSignal.timeout(TIMEOUT_MS)
          });
          result = resultMessage(await response.json().catch(() => null));
        }
      } catch { result = resultMessage(null); }
      busy = false;
      confirm.style.display = 'none'; cancel.disabled = false; cancel.textContent = 'Fechar'; cancel.focus();
      notice.textContent = result.text; paint(result.tone);
      void onFinished?.();
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
    dialog.addEventListener('close', () => dialog.remove());
    dialog.append(title, intro, list, notice, actions);
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  }

  window.ExpertBlendersClosing = open;
  window.ExpertBlendersClosing.resultMessage = resultMessage;
})();
