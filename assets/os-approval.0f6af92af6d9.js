(() => {
  'use strict';
  // Pedido de aprovação do orçamento: prepara a mensagem e abre o WhatsApp ou o
  // e-mail de quem está operando o painel. Nada é enviado automaticamente.
  const COMPANY_WHATSAPP = '(11) 91000-4223';
  const serviceTypes = { manutencao: 'manutenção', implementacao: 'implementação' };
  const clean = value => String(value ?? '').trim();
  const digits = value => String(value ?? '').replace(/\D/g, '');

  function money(value) {
    const number = Number(value);
    if (value === null || value === undefined || value === '' || !Number.isFinite(number)) return '';
    return number.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function whatsappDigits(value) {
    let phone = digits(value);
    if (phone.startsWith('00')) phone = phone.slice(2);
    if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
    return /^55\d{10,11}$/.test(phone) ? phone : '';
  }

  function validEmail(value) {
    const email = clean(value);
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
  }

  function firstName(card) {
    const name = clean(card.contact_name) || clean(card.cliente_nome);
    return name ? name.split(/\s+/)[0] : '';
  }

  function buildMessage(card) {
    const equipment = [card.equipamento, card.marca, card.modelo].map(clean).filter(Boolean).join(' · ');
    const value = money(card.valor_orcamento);
    const greeting = firstName(card) ? `Olá, ${firstName(card)}! Tudo bem?` : 'Olá! Tudo bem?';
    const lines = [
      greeting,
      '',
      `Aqui é da Expert Blenders. Concluímos a análise do seu equipamento na OS ${card.numero_os}${card.tipo && serviceTypes[card.tipo] ? ` (${serviceTypes[card.tipo]})` : ''}.`,
      ''
    ];
    if (equipment) lines.push(`Equipamento: ${equipment}`);
    if (clean(card.serie)) lines.push(`Número de série: ${clean(card.serie)}`);
    if (clean(card.defeito)) lines.push(`Defeito informado: ${clean(card.defeito)}`);
    if (clean(card.solucao_tecnico)) lines.push(`Serviço proposto: ${clean(card.solucao_tecnico)}`);
    lines.push(`Valor do orçamento: ${value || '[informe o valor]'}`);
    lines.push('', 'Podemos seguir com o serviço? Responda *SIM* para aprovar ou nos chame se tiver qualquer dúvida.', '', `Expert Blenders · WhatsApp ${COMPANY_WHATSAPP}`);
    return lines.join('\n');
  }

  function el(tag, props = {}, children = []) {
    const node = Object.assign(document.createElement(tag), props);
    for (const child of [].concat(children)) if (child) node.append(child);
    return node;
  }

  function ensureStyles() {
    if (document.getElementById('os-approval-style')) return;
    const style = document.createElement('style');
    style.id = 'os-approval-style';
    style.textContent = '#os-approval-dialog::backdrop{background:rgba(36,22,15,.55);backdrop-filter:blur(2px)}#os-approval-dialog button:not(:disabled):hover{filter:brightness(1.08)}#os-approval-dialog button:focus-visible,#os-approval-dialog textarea:focus-visible{outline:3px solid #a8642f;outline-offset:2px}';
    document.head.append(style);
  }

  window.ExpertBlendersApproval = card => {
    ensureStyles();
    if (!card?.request_id || !card?.numero_os) return;
    document.getElementById('os-approval-dialog')?.remove();
    const phone = whatsappDigits(card.whatsapp_number || card.whatsapp);
    const email = validEmail(card.email);
    const hasValue = money(card.valor_orcamento) !== '';

    const dialog = el('dialog', { id: 'os-approval-dialog' });
    dialog.setAttribute('aria-labelledby', 'os-approval-title');
    dialog.style.cssText = 'width:min(620px,94vw);max-height:92vh;padding:22px;border:1px solid #d9cfc2;border-radius:16px;background:#fff;color:#2a1f19;font:16px/1.5 Inter,Poppins,system-ui,sans-serif';

    const title = el('h2', { id: 'os-approval-title', textContent: `Pedir aprovação · OS ${card.numero_os}` });
    title.style.cssText = 'margin:0;font-size:22px;font-family:Poppins,system-ui,sans-serif';
    const closeX = el('button', { type: 'button', textContent: '×' });
    closeX.setAttribute('aria-label', 'Fechar');
    closeX.style.cssText = 'width:40px;height:40px;border:0;border-radius:50%;background:#f6efe4;color:#24160f;font-size:24px;line-height:1;cursor:pointer;flex:0 0 auto';
    const header = el('div', {}, [title, closeX]);
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:6px';
    const intro = el('p', { textContent: 'Confira e ajuste a mensagem. Ela abre no seu WhatsApp ou e-mail para você enviar; nada é enviado automaticamente.' });
    intro.style.cssText = 'margin:0 0 14px;color:#6b5d52;font-size:15px';

    const notices = [];
    if (!hasValue) notices.push('O valor do orçamento ainda não foi preenchido nesta OS. Salve o valor em "Gerenciar OS" ou escreva-o na mensagem.');
    if (!phone) notices.push('Esta OS não tem um WhatsApp válido cadastrado.');
    if (!email) notices.push('Esta OS não tem e-mail cadastrado.');
    const notice = notices.length ? el('div', { role: 'status', textContent: notices.join(' ') }) : null;
    if (notice) notice.style.cssText = 'margin:0 0 12px;padding:10px 12px;border-radius:10px;background:#fff3dd;color:#7a4a08;font-size:14px';

    const label = el('label', { htmlFor: 'os-approval-text', textContent: 'Mensagem ao cliente' });
    label.style.cssText = 'display:block;font-weight:600;font-size:14px;margin-bottom:6px';
    const text = el('textarea', { id: 'os-approval-text', value: buildMessage(card), rows: 15 });
    text.style.cssText = 'width:100%;box-sizing:border-box;padding:12px;border:1px solid #d9cfc2;border-radius:10px;font:15px/1.5 Inter,system-ui,sans-serif;resize:vertical';

    const contact = el('p', { textContent: `Enviar para: ${phone ? `WhatsApp +${phone}` : 'sem WhatsApp cadastrado'} · ${email || 'sem e-mail cadastrado'}` });
    contact.style.cssText = 'margin:8px 0 16px;color:#6b5d52;font-size:13px';

    const buttonCss = 'min-height:44px;padding:0 18px;border-radius:999px;font:600 15px Inter,system-ui,sans-serif;cursor:pointer';
    const waButton = el('button', { type: 'button', textContent: 'Abrir no WhatsApp', disabled: !phone });
    waButton.style.cssText = `${buttonCss};border:0;background:#1f7a4d;color:#fff${phone ? '' : ';background:#e8e1d8;color:#8a7c70;cursor:not-allowed'}`;
    const mailButton = el('button', { type: 'button', textContent: 'Abrir e-mail', disabled: !email });
    mailButton.style.cssText = `${buttonCss};border:0;background:#24160f;color:#fff${email ? '' : ';background:#e8e1d8;color:#8a7c70;cursor:not-allowed'}`;
    const copyButton = el('button', { type: 'button', textContent: 'Copiar mensagem' });
    copyButton.style.cssText = `${buttonCss};border:1.5px solid #cbb69e;background:#fff;color:#24160f`;

    waButton.addEventListener('click', () => {
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text.value)}`, '_blank', 'noopener');
    });
    mailButton.addEventListener('click', () => {
      const subject = `Expert Blenders · Aprovação do orçamento da OS ${card.numero_os}`;
      const body = text.value.replace(/\*(.+?)\*/g, '$1');
      window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    });
    copyButton.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text.value); copyButton.textContent = 'Copiado ✓'; }
      catch { text.select(); copyButton.textContent = 'Selecione e copie (Ctrl+C)'; }
      setTimeout(() => { copyButton.textContent = 'Copiar mensagem'; }, 2500);
    });

    if (!email) mailButton.title = 'Sem e-mail cadastrado nesta OS';
    if (!phone) waButton.title = 'Sem WhatsApp válido nesta OS';
    const actions = el('div', {}, [waButton, mailButton, copyButton]);
    actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;align-items:center';

    const previous = document.activeElement;
    closeX.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); if (previous?.isConnected) previous.focus(); });
    dialog.append(header, intro, ...(notice ? [notice] : []), label, text, contact, actions);
    document.body.append(dialog);
    dialog.showModal();
    text.focus();
    text.setSelectionRange(0, 0);
    text.scrollTop = 0;
  };

  window.ExpertBlendersApproval.buildMessage = buildMessage;
  window.ExpertBlendersApproval.whatsappDigits = whatsappDigits;
})();
