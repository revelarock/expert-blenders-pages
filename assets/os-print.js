(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const val = value => esc(String(value ?? '').trim() || 'Não informado');
  function date(value) {
    const d = new Date(value);
    return value && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('pt-BR', {timeZone:'America/Sao_Paulo'}) : 'Não informada';
  }
  window.ExpertBlendersPrint = card => {
    if (!card?.request_id || !card?.numero_os) return;
    document.getElementById('os-print-preview')?.remove();
    const dialog = document.createElement('dialog');
    dialog.id = 'os-print-preview';
    dialog.setAttribute('aria-label', 'Prévia de impressão da ordem de serviço');
    dialog.style.cssText = 'width:min(960px,96vw);height:92vh;max-width:96vw;padding:16px;border:1px solid #aaa;border-radius:12px;background:white;color:#171717';
    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:space-between;gap:16px;margin-bottom:12px;align-items:center';
    const title = document.createElement('strong');
    title.textContent = `Imprimir OS ${card.numero_os}`;
    const print = document.createElement('button');
    print.type = 'button'; print.className = 'button button-small'; print.textContent = 'Imprimir / Salvar PDF'; print.disabled = true;
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'button button-small button-outline'; close.textContent = 'Fechar';
    const frame = document.createElement('iframe');
    frame.title = `Ficha de impressão da OS ${card.numero_os}`;
    frame.style.cssText = 'width:100%;height:calc(100% - 60px);border:1px solid #ddd;background:white';
    const field = (label, value) => `<div class="field"><b>${esc(label)}</b><div>${val(value)}</div></div>`;
    const section = (label, value, lines = false) => `<section><h2>${esc(label)}</h2><div class="content ${lines && !value ? 'lines' : ''}">${value ? val(value) : ' '}</div></section>`;
    const serviceTypes = {manutencao:'Manutenção',implementacao:'Implementação'};
    const logo = new URL('/assets/expert-blenders-logo.webp', location.origin).href;
    const cep = String(card.cliente_cep || '').replace(/^(\d{5})(\d{3})$/, '$1-$2');
    frame.srcdoc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>OS ${esc(card.numero_os)} — Expert Blenders</title><style>
      @page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#111;margin:0;padding:18px;background:#fff}header{display:flex;gap:16px;align-items:flex-start;justify-content:space-between;border-bottom:2px solid #222;padding-bottom:12px}.company{flex:1}.company img{width:190px;height:auto;display:block;margin-bottom:8px}.company h1{font-size:19px}.company p{font-size:11px}.os-heading{min-width:125px;text-align:right}h1{font-size:24px;margin:0 0 5px}h2{font-size:12px;margin:0;background:#eee;padding:6px;text-transform:uppercase}p{margin:4px 0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.field{overflow-wrap:anywhere}.field b{display:block;font-size:10px;text-transform:uppercase;margin-bottom:3px}section{border:1px solid #bbb;margin-top:10px;break-inside:avoid}.content{padding:8px;white-space:pre-wrap;overflow-wrap:anywhere;min-height:38px}.lines{min-height:68px;background:repeating-linear-gradient(white,white 22px,#ddd 23px)}.signatures{display:flex;gap:30px;margin-top:35px}.signatures div{flex:1;border-top:1px solid #444;text-align:center;padding-top:6px}footer{font-size:9px;margin-top:16px;overflow-wrap:anywhere}@media print{body{padding:0}h2{print-color-adjust:exact}}
      </style></head><body><header><div class="company"><img src="${esc(logo)}" alt="Logotipo Expert Blenders"><h1>Expert Blenders</h1><p>Rua Jose Lucas, 69 - Centro - Atibaia - SP - CEP 12940-700</p><p>Expert Blenders Cafe Ltda EPP</p><p>CNPJ 10.222.053/0001-00 · IE 190198933112</p><p>WhatsApp: (11) 95417-5547</p></div><div class="os-heading"><h1>OS ${esc(card.numero_os)}</h1><p>Abertura: ${esc(date(card.created_at))}</p><p>Tipo de atendimento: ${val(serviceTypes[card.tipo] || 'A classificar')}</p></div></header>
      <section><h2>Cliente e contato</h2><div class="content grid">${field('Cliente',card.cliente_nome)}${field('CPF / CNPJ',card.cliente_documento)}${field('WhatsApp',card.whatsapp_number || card.whatsapp)}${field('E-mail',card.email)}${field('Endereço',card.cliente_endereco)}${field('CEP',cep)}${field('Cidade / UF',[card.cliente_cidade,card.cliente_estado].filter(Boolean).join(' / '))}${field('Responsável técnico',card.responsavel)}${field('Retirada prevista',card.data_prevista_retirada ? date(card.data_prevista_retirada+'T12:00:00Z') : '')}${field('Entrega prevista',card.data_prevista_entrega ? date(card.data_prevista_entrega+'T12:00:00Z') : '')}${field('Implementação prevista',card.data_prevista_implementacao ? date(card.data_prevista_implementacao+'T12:00:00Z') : '')}</div></section>
      <section><h2>Equipamento</h2><div class="content grid">${field('Equipamento',card.equipamento)}${field('Marca',card.marca)}${field('Modelo',card.modelo)}${field('Número de série',card.serie)}</div></section>
      ${section('Defeito relatado',card.defeito)}${section('Diagnóstico técnico','',true)}${section('Serviço realizado / solução técnica',card.solucao_tecnico,true)}${section('Observações',card.observacoes_operacionais,true)}
      <div class="signatures"><div>Responsável técnico · Data: ____/____/______</div><div>Cliente / responsável · Data: ____/____/______</div></div><footer>Protocolo: ${esc(card.request_id)} · Confira os dados antes da assinatura. Esta ficha não substitui nota fiscal.</footer></body></html>`;
    frame.addEventListener('load', async () => { await Promise.all([...frame.contentDocument.images].map(img => img.decode().catch(() => {}))); print.disabled = false; });
    print.addEventListener('click', () => { frame.contentWindow.focus(); frame.contentWindow.print(); });
    const previous = document.activeElement;
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); if (previous?.isConnected) previous.focus(); });
    actions.append(title, print, close); dialog.append(actions, frame); document.body.append(dialog); dialog.showModal();
  };
})();
