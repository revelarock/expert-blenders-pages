(() => {
  'use strict';
  // Botão "Encerrar na Conta Azul" (contrato ativo): pede ao robô para marcar a OS como Concluído.
  // Não cria venda. Repetir é seguro: uma OS já concluída não é gravada de novo.
  const WEBHOOK = 'https://n8n.smartdatatech.com.br/webhook/blender-expert-encerrar-contrato-v1';
  const POLL_MS = 10000;
  const MAX_POLLS = 96; // 16 minutos, um pouco mais que o limite do n8n
  const REASONS = Object.freeze({
    sessao: 'Sua sessão expirou. Entre de novo no painel e tente outra vez. A OS não foi alterada.',
    sem_permissao: 'Seu usuário não tem permissão para encerrar OS. A OS não foi alterada.',
    nao_contrato: 'Este card não está marcado como Contrato ativo. A OS não foi alterada.',
    nao_encontrada: 'Este card não existe mais. Atualize o quadro.',
    sem_os: 'Este card não tem um número de OS válido. A OS não foi alterada.',
    sem_cliente: 'Falta o nome do cliente no card. A OS não foi alterada.',
    ja_concluida: 'Esta OS já foi encerrada pelo robô.',
    processando: 'O robô já está encerrando esta OS. Atualize o quadro em alguns minutos.',
    robo_indisponivel: 'O robô não recebeu o pedido. Tente de novo em alguns minutos.',
    indisponivel: 'O banco de dados não respondeu agora. Atualize o quadro e tente de novo.'
  });
  const reasonText = data => REASONS[data?.motivo] || 'Não foi possível confirmar o pedido. Atualize o quadro e confira a situação antes de tentar de novo.';

  function el(tag, props = {}, css = '', children = []) {
    const node = Object.assign(document.createElement(tag), props);
    node.style.cssText = css;
    node.append(...children);
    return node;
  }

  function open({ card, getToken, getStatus, onFinished }) {
    if (!card?.request_id || document.getElementById('os-contract-closing-dialog')) return;
    const dialog = el('dialog', { id: 'os-contract-closing-dialog' }, 'width:min(520px,94vw);max-height:92vh;box-sizing:border-box;padding:22px;border:1px solid #d9cfc2;border-radius:16px;background:#fff;color:#2a1f19;font:16px/1.5 Inter,Poppins,system-ui,sans-serif');
    dialog.setAttribute('aria-labelledby', 'os-contract-closing-title');
    const title = el('h2', { id: 'os-contract-closing-title', textContent: `Encerrar OS ${card.numero_os} na Conta Azul` }, 'margin:0 0 6px;font-size:22px;font-family:Poppins,system-ui,sans-serif');
    const intro = el('p', { textContent: 'Contrato ativo: não será criada venda. O robô abre a OS na Conta Azul, muda a situação para Concluído e o card vai para Finalizado.' }, 'margin:0 0 14px;color:#6b5d52;font-size:15px');
    const client = el('p', { textContent: `Cliente: ${card.cliente_nome || 'Não informado'}` }, 'margin:0 0 16px;font-weight:600;overflow-wrap:anywhere');
    const notice = el('div', { hidden: true });
    notice.setAttribute('role', 'status');
    const say = (tone, text) => { notice.hidden = false; notice.textContent = text; notice.style.cssText = `margin:0 0 14px;padding:10px 12px;border-radius:10px;font-size:15px;${{ success: 'background:#e3f3ea;color:#14573a', info: 'background:#f6efe4;color:#24160f' }[tone] || 'background:#fff3dd;color:#7a4a08'}`; };
    const css = 'min-height:44px;padding:0 18px;border-radius:999px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer';
    const confirm = el('button', { type: 'button', textContent: 'Encerrar com o robô' }, `${css};border:0;background:#1f7a4d;color:#fff`);
    const cancel = el('button', { type: 'button', textContent: 'Cancelar' }, `${css};border:1.5px solid #cbb69e;background:#fff;color:#24160f`);

    async function follow() {
      for (let i = 0; i < MAX_POLLS && dialog.open; i += 1) {
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
        if (!dialog.open) return;
        const now = await getStatus().catch(() => null);
        if (now?.encerramento_status === 'concluida') { say('success', `OS ${card.numero_os} concluída na Conta Azul. O card foi finalizado.`); void onFinished?.(); return; }
        if (now?.encerramento_status === 'erro') { say('error', now.encerramento_mensagem || reasonText(null)); void onFinished?.(); return; }
      }
      if (dialog.open) say('error', 'O robô ainda não respondeu. Atualize o quadro mais tarde e confira a OS na Conta Azul.');
    }

    confirm.addEventListener('click', async () => {
      confirm.disabled = true;
      say('info', 'Enviando o pedido ao robô…');
      let data = null;
      try {
        const token = await getToken();
        data = !token ? { motivo: 'sessao' } : await (await fetch(WEBHOOK, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ request_id: card.request_id }),
          signal: AbortSignal.timeout(60000)
        })).json();
      } catch { data = null; }
      confirm.style.display = 'none';
      cancel.textContent = 'Fechar';
      if (data?.ok) {
        say('info', 'Pedido entregue ao robô. Leva alguns minutos. Você pode fechar esta janela: o resultado aparece no card.');
        void follow();
      } else say('error', reasonText(data));
      void onFinished?.();
    });
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove());
    dialog.append(title, intro, client, notice, el('div', {}, 'display:flex;flex-wrap:wrap;gap:10px', [confirm, cancel]));
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  }

  window.ExpertBlendersContractClosing = open;
})();
