(() => {
  'use strict';

  const SUPABASE_URL = 'https://vsnjhrisaerohowljnom.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_5fMPhQoDiw7q2NOMVPr7bA_iXZPTUxR';
  const STORAGE_KEY = 'expert-blenders-supabase-admin-session';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js';
  const TABLE = 'expert_blenders_kanban_cards';
  const PAGE_SIZE = 1000;
  const REFRESH_MS = 60000;
  const columns = 'request_id,numero_os,cliente_nome,cliente_cidade,cliente_estado,cliente_endereco,cliente_cep,status_orcamento,valor_orcamento,equipamento,serie,marca,modelo,defeito,solucao_tecnico,observacoes_operacionais,historico,etapa,prioridade,responsavel,logistica,tipo,data_prevista_retirada,data_prevista_entrega,data_prevista_implementacao,cliente_id,modalidade_cliente,created_at,updated_at,forma_pagamento,parcelas,venda_status,venda_numero,venda_mensagem,venda_em,encerramento_status,encerramento_mensagem,encerramento_em';
  let db;
  let user = null;
  let ordersOnlyUser = false;
  let ordersRestrictedAdmin = false;
  let canManageOrders = false;
  const savingRequests = new Set();
  const expandedCards = new Set();
  let cards = [];
  let busy = false;
  let loginBusy = false;
  let searchTerm = '';
  let stageFilter = 'all';
  let priorityFilter = 'all';
  let monthFilter = 'all';
  let serviceTypeFilter = 'all';
  let feedback = '';
  let lastLoadedAt = null;
  let refreshTimer;

  const core = () => window.KanbanSupabaseCore;
  const root = () => document.getElementById('real-kanban-root');
  const active = () => {
    const hash = (location.hash || '').split('?')[0].replace(/\/$/, '');
    return hash ? hash === '#/admin/pedidos' : location.pathname.replace(/\/$/, '') === '/admin/pedidos';
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const text = (value, fallback = '—') => value === null || value === undefined || String(value).trim() === '' ? fallback : String(value);
  function normalized(value) { return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR'); }
  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' }).format(date);
  }
  function monthKey(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(date);
    const year = parts.find(part => part.type === 'year')?.value;
    const month = parts.find(part => part.type === 'month')?.value;
    return year && month ? `${year}-${month}` : '';
  }
  function monthLabel(value) {
    const [year, month] = value.split('-').map(Number);
    return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)));
  }
  function sessionCore() { return core(); }
  function shell(content) {
    const host = root();
    if (!host) return;
    host.innerHTML = `<section class="orders-page"><header class="real-board-header"><div class="real-board-heading"><div><span class="real-mode-label">${canManageOrders ? 'Acesso administrativo · gestão de OS' : 'Acesso restrito · somente leitura'}</span><h1>Ordens de serviço</h1><p>${canManageOrders ? 'Consulte os dados operacionais e edite os campos técnicos. Ao mudar a etapa, a OS vai para a coluna correspondente.' : 'Visualização operacional das OS recebidas, separada do planejamento logístico.'}</p></div></div><div class="real-board-actions">${ordersOnlyUser||ordersRestrictedAdmin ? '' : '<a class="button button-small button-outline" href="/#/admin/logistica">Logística</a>'}<a class="button button-small button-outline" href="/#/home">Voltar ao site</a><button class="button button-small button-outline" id="orders-refresh" type="button" ${busy ? 'disabled' : ''}>${busy ? 'Atualizando…' : 'Atualizar quadro'}</button>${user ? '<button class="button button-small" id="orders-logout" type="button">Sair</button>' : ''}</div></header>${content}<p class="orders-updated">Atualização automática a cada minuto. Última consulta: ${esc(formatDate(lastLoadedAt))}</p></section>`;
  }
  let loginEmail = '';
  let loginNoticeTone = 'error';
  // "Esqueci minha senha": envia o link de redefinição para o email digitado; o link abre a tela de nova senha em /admin/real/.
  document.addEventListener('click', async event => {
    if (!event.target.closest?.('#orders-forgot-password') || !active() || !db) return;
    loginEmail = String(document.getElementById('orders-login-email')?.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginEmail)) {
      loginNoticeTone = 'error'; feedback = 'Digite seu email no campo acima e clique de novo em "Esqueci minha senha".'; renderLogin();
      document.getElementById('orders-login-email')?.focus(); return;
    }
    loginBusy = true; loginNoticeTone = 'info'; feedback = 'Enviando o link para redefinir a senha…'; renderLogin();
    try {
      const { error } = await db.auth.resetPasswordForEmail(loginEmail, { redirectTo: new URL('/admin/real/', location.origin).href });
      loginNoticeTone = error ? 'error' : 'success';
      feedback = error ? 'Não foi possível enviar o link agora. Confira o email ou tente novamente mais tarde.' : 'Se esse email estiver cadastrado, enviaremos um link para redefinir a senha. Confira a caixa de entrada e o spam.';
    } catch { loginNoticeTone = 'error'; feedback = 'Falha de conexão ao solicitar o link. Tente novamente mais tarde.'; }
    loginBusy = false; renderLogin();
  });
  function renderLogin() {
    window.BlendersCalendar?.disconnect?.();
    const error = feedback ? `<div class="real-message" data-tone="${loginNoticeTone}" role="${loginNoticeTone==='error'?'alert':'status'}">${esc(feedback)}</div>` : '';
    shell(`<section class="orders-login-card"><div><span class="real-mode-label">Acesso restrito · Banco de dados</span><h2>Entrar no painel de OS</h2><p>Use sua conta autorizada. As ações disponíveis seguem as permissões do seu perfil.</p></div>${error}<form class="orders-login-form" id="orders-login-form" autocomplete="on"><label for="orders-login-email">Email<input id="orders-login-email" name="email" type="email" placeholder="voce@empresa.com.br" autocomplete="username" value="${esc(loginEmail)}" required></label><label for="orders-login-password">Senha<span class="pw-field"><input id="orders-login-password" name="password" type="password" autocomplete="current-password" required>${window.BlendersPasswordToggle?.() || ''}</span></label><button class="pw-forgot" type="button" id="orders-forgot-password" ${loginBusy?'disabled':''}>Esqueci minha senha</button><button class="button" type="submit" ${loginBusy?'disabled':''}>${loginBusy?'Validando…':'Entrar'}</button></form><p class="orders-login-help">O acesso é individual e limitado às permissões do seu perfil.</p></section>`);
  }
  function filteredCards() {
    const search = normalized(searchTerm.trim());
    return cards.filter(card => {
      const stageMatch = stageFilter === 'all' || card.etapa === stageFilter;
      const priorityMatch = priorityFilter === 'all' || card.prioridade === priorityFilter;
      const monthMatch = monthFilter === 'all' || monthKey(card.created_at) === monthFilter;
      const type = core().normalizeServiceType(card.tipo);
      const typeMatch = serviceTypeFilter === 'all' || type === serviceTypeFilter;
      const haystack = [card.numero_os, card.cliente_nome, card.equipamento, card.marca, card.modelo, card.serie, card.responsavel]
        .map(normalized).join(' ');
      return stageMatch && priorityMatch && monthMatch && typeMatch && (!search || haystack.includes(search));
    });
  }
  const closing = () => window.ExpertBlendersClosingUI;
  function cardHTML(card) {
    const saving = savingRequests.has(String(card.request_id));
    const clientMode = core().CLIENT_MODALITIES[card.modalidade_cliente] ? card.modalidade_cliente : 'a_classificar';
    const type = core().normalizeServiceType(card.tipo);
    const serviceType = core().SERVICE_TYPES[type] || 'A classificar';
    const stage = core().STAGES[card.etapa] || 'Etapa não reconhecida';
    const priority = core().PRIORITIES[card.prioridade] || 'Prioridade não informada';
    const equipment = [card.marca, card.modelo, card.equipamento].filter(Boolean).join(' · ');
    const city = [card.cliente_cidade, card.cliente_estado].filter(Boolean).join(' · ');
    const requestId = esc(String(card.request_id ?? ''));
    const stageOptions = Object.entries(core().STAGES).map(([value,label]) => `<option value="${esc(value)}" ${card.etapa===value?'selected':''}>${esc(label)}</option>`).join('');
    const priorityOptions = Object.entries(core().PRIORITIES).map(([value,label]) => `<option value="${esc(value)}" ${card.prioridade===value?'selected':''}>${esc(label)}</option>`).join('');
    const clientModeOptions = Object.entries(core().CLIENT_MODALITIES).map(([value,label]) => `<option value="${esc(value)}" ${card.modalidade_cliente===value?'selected':''}>${esc(label)}</option>`).join('');
    const serviceTypeOptions = Object.entries(core().SERVICE_TYPES).filter(([value]) => value !== 'a_classificar').map(([value,label]) => `<option value="${esc(value)}" ${type===value?'selected':''}>${esc(label)}</option>`).join('');
    const history = core().normalizeHistory(card.historico);
    const historyHTML = history.length
      ? `<details class="orders-history"><summary>Histórico de alterações (${history.length})</summary><ol>${history.map(event => `<li><strong>${esc(event.action)}</strong><time>${esc(core().formatHistoryTimestamp(event.timestamp))}</time>${event.changes.length ? `<ul>${event.changes.map(change => `<li><strong>${esc(change.label)}:</strong> ${esc(change.before)} → ${esc(change.after)}</li>`).join('')}</ul>` : '<small>Detalhes da alteração não disponíveis.</small>'}</li>`).join('')}</ol></details>`
      : '<details class="orders-history"><summary>Histórico de alterações</summary><p>Nenhum evento registrado.</p></details>';
    const editControls = canManageOrders ? `<details class="orders-edit" open><summary>Gerenciar OS <span>Dados técnicos · andamento · observações</span></summary><div class="orders-edit-grid">
      <label>Etapa<select data-orders-field="etapa" data-request-id="${requestId}" aria-label="Etapa da OS ${esc(text(card.numero_os))}">${stageOptions}</select></label>
      <label>Prioridade<select data-orders-field="prioridade" data-request-id="${requestId}" aria-label="Prioridade da OS ${esc(text(card.numero_os))}">${priorityOptions}</select></label>
      <label>Modalidade do cliente<select data-orders-field="modalidade_cliente" data-request-id="${requestId}" aria-label="Modalidade do cliente da OS ${esc(text(card.numero_os))}">${clientModeOptions}</select></label>
      <label>Logística<select data-orders-field="logistica" data-request-id="${requestId}" aria-label="Logística da OS ${esc(text(card.numero_os))}"><option value="" ${!card.logistica?'selected':''}>Não informado</option>${Object.entries(core().LOGISTICS).map(([value,label]) => `<option value="${value}" ${card.logistica===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
      <label>Endereço do cliente (rua, número, bairro e complemento)<input data-orders-field="cliente_endereco" data-request-id="${requestId}" value="${esc(card.cliente_endereco??'')}" aria-label="Endereço do cliente (rua, número, bairro e complemento) da OS ${esc(text(card.numero_os))}" maxlength="500"></label>
      <label>Cidade do cliente<input data-orders-field="cliente_cidade" data-request-id="${requestId}" value="${esc(card.cliente_cidade??'')}" aria-label="Cidade do cliente da OS ${esc(text(card.numero_os))}" maxlength="120"></label>
      <label>UF do cliente<input data-orders-field="cliente_estado" data-request-id="${requestId}" value="${esc(card.cliente_estado??'')}" aria-label="UF do cliente da OS ${esc(text(card.numero_os))}" maxlength="2"></label>
      <label>CEP do cliente<span class="cep-card-control"><input data-orders-field="cliente_cep" data-request-id="${requestId}" value="${esc(card.cliente_cep??'')}" aria-label="CEP do cliente da OS ${esc(text(card.numero_os))}" inputmode="numeric" autocomplete="postal-code" maxlength="9"><button class="button button-small button-outline" type="button" data-cep-card-search>Buscar CEP</button></span><small data-cep-card-status role="status" aria-live="polite">Digite um CEP válido para preencher endereço, cidade e UF.</small></label>
      <label>Tipo de atendimento<select data-orders-field="tipo" data-request-id="${requestId}" aria-label="Tipo de atendimento da OS ${esc(text(card.numero_os))}"><option value="" ${!card.tipo?'selected':''}>A classificar · selecione</option>${serviceTypeOptions}</select></label>
      <label>Orçamento<select data-orders-field="status_orcamento" data-request-id="${requestId}" aria-label="Status do orçamento da OS ${esc(text(card.numero_os))}"><option value="" ${!card.status_orcamento?'selected':''}>Selecione</option>${Object.entries(core().BUDGET_STATUSES).map(([value,label])=>`<option value="${value}" ${card.status_orcamento===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
      <label>Valor do orçamento<input type="number" data-orders-field="valor_orcamento" data-request-id="${requestId}" value="${card.valor_orcamento??''}" aria-label="Valor do orçamento da OS ${esc(text(card.numero_os))}" min="0" max="999999999999.99" step="0.01" inputmode="decimal"><small>Valor em reais (R$).</small></label>
      <label>Forma de pagamento<select data-orders-field="forma_pagamento" data-request-id="${requestId}" aria-label="Forma de pagamento da OS ${esc(text(card.numero_os))}"><option value="" ${!card.forma_pagamento?'selected':''}>Não informado</option>${Object.entries(core().PAYMENT_METHODS).map(([value,label])=>`<option value="${value}" ${card.forma_pagamento===value?'selected':''}>${esc(label)}</option>`).join('')}</select></label>
      ${card.forma_pagamento==='cartao_credito'?`<label>Parcelas no cartão<select data-orders-field="parcelas" data-request-id="${requestId}" aria-label="Parcelas no cartão da OS ${esc(text(card.numero_os))}"><option value="" ${!card.parcelas?'selected':''}>Selecione</option>${Array.from({length:core().MAX_INSTALLMENTS},(_,i)=>i+1).map(n=>`<option value="${n}" ${Number(card.parcelas)===n?'selected':''}>${n}x${n===1?' (à vista)':''}</option>`).join('')}</select></label>`:''}
      <label>Data prevista de retirada<input type="date" data-orders-field="data_prevista_retirada" data-request-id="${requestId}" value="${esc(card.data_prevista_retirada||'')}" aria-label="Data prevista de retirada da OS ${esc(text(card.numero_os))}"></label>
      <label>Data prevista de entrega<input type="date" data-orders-field="data_prevista_entrega" data-request-id="${requestId}" value="${esc(card.data_prevista_entrega||'')}" aria-label="Data prevista de entrega da OS ${esc(text(card.numero_os))}"></label>
      <label>Data prevista de implementação<input type="date" data-orders-field="data_prevista_implementacao" data-request-id="${requestId}" value="${esc(card.data_prevista_implementacao||'')}" aria-label="Data prevista de implementação da OS ${esc(text(card.numero_os))}"></label>
      <label>Responsável<input data-orders-field="responsavel" data-request-id="${requestId}" value="${esc(card.responsavel??'')}" aria-label="Responsável da OS ${esc(text(card.numero_os))}"></label>
      <label>Equipamento<input data-orders-field="equipamento" data-request-id="${requestId}" value="${esc(card.equipamento??'')}" aria-label="Equipamento da OS ${esc(text(card.numero_os))}"></label>
      <label>Número de série<input data-orders-field="serie" data-request-id="${requestId}" value="${esc(card.serie??'')}" aria-label="Número de série da OS ${esc(text(card.numero_os))}"></label>
      <label>Marca<input data-orders-field="marca" data-request-id="${requestId}" value="${esc(card.marca??'')}" aria-label="Marca da OS ${esc(text(card.numero_os))}"></label>
      <label>Modelo<input data-orders-field="modelo" data-request-id="${requestId}" value="${esc(card.modelo??'')}" aria-label="Modelo da OS ${esc(text(card.numero_os))}"></label>
      <label class="orders-edit-wide">Defeito informado<textarea rows="3" data-orders-field="defeito" data-request-id="${requestId}" aria-label="Defeito informado da OS ${esc(text(card.numero_os))}">${esc(card.defeito??'')}</textarea></label>
      <label class="orders-edit-wide">Solução do técnico<textarea rows="3" data-orders-field="solucao_tecnico" data-request-id="${requestId}" aria-label="Solução do técnico da OS ${esc(text(card.numero_os))}">${esc(card.solucao_tecnico??'')}</textarea></label>
      <label class="orders-edit-wide">Observações operacionais<textarea rows="3" data-orders-field="observacoes_operacionais" data-request-id="${requestId}" aria-label="Observações operacionais da OS ${esc(text(card.numero_os))}">${esc(card.observacoes_operacionais??'')}</textarea></label>
    </div><small>As alterações são salvas ao sair do campo. Cada gravação é confirmada pelo banco e registrada no histórico.</small></details>` : '';
    return `<article class="real-card order-readonly-card" data-real-card="${requestId}" ${canManageOrders&&!savingRequests.has(String(card.request_id))?'draggable="true" title="Arraste para outra coluna para mudar a etapa"':''} data-priority="${esc(card.prioridade)}" data-stage="${esc(card.etapa)}" aria-busy="${savingRequests.has(String(card.request_id))}"><details class="real-card-disclosure" ${expandedCards.has(String(card.request_id))?'open':''}><summary class="real-card-toggle"><span class="real-card-compact-info"><span class="real-compact-top"><strong class="real-os-number">OS ${esc(text(card.numero_os))}</strong><span class="real-compact-priority" data-priority="${esc(card.prioridade||'')}">${esc(core().PRIORITIES[card.prioridade]||'Sem prioridade')}</span></span><span class="real-compact-client">${esc(text(card.cliente_nome, 'Cliente não informado'))}</span>${equipment?`<span class="real-compact-equipment">${esc(equipment)}</span>`:''}<span class="real-compact-meta"><span class="real-service-type-tag" data-service-type="${esc(type)}">${esc(serviceType)}</span><span class="real-compact-client-modality" data-client-modality="${esc(clientMode)}">${esc(core().CLIENT_MODALITIES[clientMode])}</span></span><span class="real-compact-dates"><span class="real-compact-date">Aberta <strong>${esc(core().shortDateLabel(card.created_at)||'—')}</strong></span><span class="real-compact-date" data-empty="${card.data_prevista_entrega?'false':'true'}">Entrega <strong>${esc(core().shortDateLabel(card.data_prevista_entrega)||'sem data')}</strong></span></span><span class="real-compact-assignee"><span>Responsável</span> ${esc(text(card.responsavel, 'Não atribuído'))}</span></span><span class="real-disclosure-action"><span class="real-disclosure-expand">Expandir</span><span class="real-disclosure-collapse">Recolher</span><span class="real-disclosure-chevron" aria-hidden="true">›</span></span></summary><div class="real-card-content"><div class="real-card-identity"><strong class="real-os-number">OS ${esc(text(card.numero_os))}</strong><span class="real-stage-tag" data-priority="${esc(card.prioridade)}" data-stage="${esc(card.etapa)}">${esc(stage)}</span></div><h4>${esc(text(card.cliente_nome, 'Cliente não informado'))}</h4><p class="real-card-city">${esc(text(city, 'Cidade não informada'))}</p><p class="real-card-equipment">${esc(text(equipment, 'Equipamento não informado'))}</p><dl class="orders-detail-list"><div><dt>Endereço do cliente</dt><dd>${esc(text(card.cliente_endereco))}</dd></div><div><dt>Cidade / UF</dt><dd>${esc(text(city))}</dd></div><div><dt>CEP</dt><dd>${esc(text(card.cliente_cep))}</dd></div><div><dt>Logística</dt><dd>${esc(core().LOGISTICS[card.logistica] || 'Não informado')}</dd></div><div><dt>Tipo de atendimento</dt><dd>${esc(serviceType)}</dd></div><div><dt>Orçamento</dt><dd>${esc(core().BUDGET_STATUSES[card.status_orcamento] || "Não informado")}</dd></div><div><dt>Valor do orçamento</dt><dd>${esc(core().formatCurrency(card.valor_orcamento))}</dd></div><div><dt>Modalidade do cliente</dt><dd>${esc(core().CLIENT_MODALITIES[clientMode])}</dd></div><div><dt>Prioridade</dt><dd>${esc(priority)}</dd></div><div><dt>Número de série</dt><dd>${esc(text(card.serie))}</dd></div><div><dt>Defeito informado</dt><dd>${esc(text(card.defeito))}</dd></div><div><dt>Solução do técnico</dt><dd>${esc(text(card.solucao_tecnico))}</dd></div><div><dt>Observações operacionais</dt><dd>${esc(text(card.observacoes_operacionais))}</dd></div><div><dt>Criada</dt><dd>${esc(formatDate(card.created_at))}</dd></div><div><dt>Atualizada</dt><dd>${esc(formatDate(card.updated_at))}</dd></div></dl><div class="real-card-actions"><button class="button button-small button-outline" type="button" data-print-order="${requestId}">Imprimir OS</button><button class="button button-small button-outline" type="button" data-approval-order="${requestId}">Pedir aprovação</button>${canManageOrders?closing().buttonHTML(card,saving):''}</div>${closing().statusHTML(card)}${editControls}${historyHTML}</div></details>${canManageOrders?closing().quickHTML(card,saving):''}</article>`;
  }
  function queueHTML(countedCards = cards) {
    const counts = core().serviceTypeCounts(countedCards);
    const tabs = [['all', 'Conjunto', counts.all], ['manutencao', 'Manutenção', counts.manutencao], ['implementacao', 'Locação', counts.implementacao], ['a_classificar', 'A classificar', counts.a_classificar]];
    return `<p class="real-queue-summary" role="status" aria-live="polite">Distribuição atual: ${counts.manutencao} Manutenção · ${counts.implementacao} Locação · ${counts.a_classificar} A classificar.</p><div class="real-queue-tabs" role="group" aria-label="Filtros de tipo de atendimento">${tabs.map(([value,label,count])=>`<button type="button" class="real-queue-tab ${serviceTypeFilter===value?'is-active':''}" data-orders-type="${value}" aria-pressed="${serviceTypeFilter===value}">${label}<span>${count}</span></button>`).join('')}</div><p class="real-queue-context">${serviceTypeFilter==='all'?'Visão conjunta · Manutenção e Locação identificadas em cada cartão':`Fila selecionada · ${esc(core().SERVICE_TYPES[serviceTypeFilter]||'A classificar')}`}</p>`;
  }
  function render() {
    if (!active()) return;
    root()?.querySelectorAll('.real-card[data-real-card] .real-card-disclosure').forEach(details => {
      const key=String(details.closest('[data-real-card]')?.dataset.realCard||'');
      if(details.open)expandedCards.add(key);else expandedCards.delete(key);
    });
    const visible = filteredCards();
    const monthCards = monthFilter==='all' ? cards : cards.filter(card=>monthKey(card.created_at)===monthFilter);
    const grouped = Object.entries(core().STAGES).map(([key,label]) => {
      const group = visible.filter(card => card.etapa === key);
      return `<section class="real-column" data-drop-stage="${key}" aria-label="${label}"><div class="real-column-head"><h3>${label}</h3><span class="real-column-count">${group.length}</span></div><div class="real-column-stack">${group.length?group.map(cardHTML).join(''):'<div class="real-empty-column">Nenhuma OS nesta etapa.</div>'}</div></section>`;
    }).join('');
    const totals = Object.entries(core().STAGES).map(([key,label])=>`<span class="real-stat"><strong>${visible.filter(card=>card.etapa===key).length}</strong> ${label}</span>`).join('');
    const unknown = visible.filter(card=>!Object.hasOwn(core().STAGES,card.etapa));
    const extra = unknown.length ? `<section class="real-column"><div class="real-column-head"><h3>Etapa não reconhecida · somente leitura</h3><span class="real-column-count">${unknown.length}</span></div><div class="real-column-stack">${unknown.map(cardHTML).join('')}</div></section>` : '';
    const unclassified = core().serviceTypeCounts(monthCards).a_classificar;
    const info = unclassified ? `<div class="real-message" data-tone="info" role="status"><strong>${unclassified} OS aguardam classificação humana.</strong> Estão em A classificar; nenhum tipo foi inferido.</div>` : '';
    const priorities = [['all','Todas'],...Object.entries(core().PRIORITIES).map(([value,label])=>[value,label])];
    const months = [...new Set(cards.map(card=>monthKey(card.created_at)).filter(Boolean))].sort((a,b)=>b.localeCompare(a));
    const monthOptions = months.map(value=>`<option value="${value}" ${monthFilter===value?'selected':''}>${esc(monthLabel(value))}</option>`).join('');
    const message = feedback ? `<div class="real-message" data-tone="${feedback.startsWith('Etapa atualizada')||feedback.startsWith('Alteração salva') ? 'success' : 'error'}" role="status">${esc(feedback)}</div>` : '';
    const body = `${window.BlendersCalendar?.render(cards) || ''}${queueHTML(monthCards)}<div class="real-filter-row orders-filter-row"><input id="orders-search" type="search" value="${esc(searchTerm)}" placeholder="Buscar OS, cliente, equipamento ou responsável" aria-label="Buscar ordens de serviço"><select id="orders-stage" aria-label="Filtrar por etapa"><option value="all" ${stageFilter==='all'?'selected':''}>Todas as etapas</option>${Object.entries(core().STAGES).map(([value,label])=>`<option value="${value}" ${stageFilter===value?'selected':''}>${label}</option>`).join('')}</select><select id="orders-priority" aria-label="Filtrar por prioridade">${priorities.map(([value,label])=>`<option value="${esc(value)}" ${priorityFilter===value?'selected':''}>${esc(label)}</option>`).join('')}</select><label class="orders-month-filter"><span>Mês de abertura</span><select id="orders-month" aria-label="Filtrar pedidos por mês de abertura"><option value="all" ${monthFilter==='all'?'selected':''}>Todos os meses</option>${monthOptions}</select></label></div><div class="real-stats"><span class="real-stat"><strong>${visible.length}</strong> OS visíveis</span>${(()=>{const C=core();return `<div class="real-priority-legend" role="note"><span class="real-priority-legend-title">Cor do card = prioridade</span>${Object.entries(C.PRIORITIES).map(([v,l])=>`<span class="real-priority-legend-item" data-priority="${v}">${l}</span>`).join('')}</div>`;})()}</div>${message}${info}<div class="real-kanban">${grouped}${extra}</div>`;
    shell(body);
  }
  async function loadCards() {
    if (!db || busy || !active()) return;
    busy = true; feedback = ''; render();
    try {
      const result = [];
      for (let offset=0;;offset+=PAGE_SIZE) {
        const {data,error}=await db.from(TABLE).select(columns).order('created_at',{ascending:false}).range(offset,offset+PAGE_SIZE-1);
        if(error) throw error;
        result.push(...(data||[]));
        if(!data||data.length<PAGE_SIZE) break;
      }
      cards=result; lastLoadedAt=new Date().toISOString();
    } catch(error) {
      feedback=`Não foi possível consultar as OS (${error.code||'Banco de dados'}). Confira a sessão e a permissão de leitura.`;
    } finally { busy=false; if(active()) { if(feedback) shell(`<div class="real-message" data-tone="error" role="alert">${esc(feedback)}</div><button class="button button-outline" id="orders-retry" type="button">Tentar novamente</button>`); else render(); } }
  }
  async function initialize() {
    if(!active()||!root()) return;
    if(!window.KanbanSupabaseCore) { feedback='A validação de acesso administrativo não carregou.'; shell(`<div class="real-message" data-tone="error" role="alert">${esc(feedback)}</div>`); return; }
    if(!window.supabase?.createClient) {
      const script=document.createElement('script'); script.src=SDK_URL; script.onload=()=>void initialize(); script.onerror=()=>{feedback='A biblioteca do banco de dados não carregou.'; shell(`<div class="real-message" data-tone="error" role="alert">${esc(feedback)}</div>`);}; document.head.appendChild(script); return;
    }
    db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{db:{schema:'public'},auth:{autoRefreshToken:true,detectSessionInUrl:true,persistSession:true,storageKey:STORAGE_KEY,storage:window.sessionStorage}});
    const {data,error}=await db.auth.getSession();
    if(error||!data?.session?.user?.id){user=null;renderLogin();return;}
    const {data:verified}=await db.auth.getUser();
    if(verified?.user?.id!==data.session.user.id){user=null;renderLogin();return;}
    const {data:profile,error:profileError}=await db.from('profiles').select('role,client_slug').eq('user_id',data.session.user.id).maybeSingle();
    const isGlobalAdmin = profile?.role === 'admin';
    const isBlenderAdmin = profile?.role === 'client_admin' && profile?.client_slug === 'expert-blenders';
    ordersRestrictedAdmin = profile?.role === 'orders_admin' && profile?.client_slug === 'expert-blenders';
    ordersOnlyUser = profile?.role === 'client_user' && profile?.client_slug === 'expert-blenders';
    canManageOrders = isGlobalAdmin || isBlenderAdmin || ordersRestrictedAdmin;
    if(profileError||(!isGlobalAdmin&&!isBlenderAdmin&&!ordersRestrictedAdmin&&!ordersOnlyUser)){ordersOnlyUser=false;ordersRestrictedAdmin=false;canManageOrders=false;feedback='Esta conta não tem acesso ao painel de Ordens de Serviço da Expert Blenders.';shell(`<div class="real-message" data-tone="error" role="alert">${esc(feedback)}</div>`);return;}
    user=data.session.user; if(canManageOrders)window.BlendersCalendar?.connect?.(db,user.id);else window.BlendersCalendar?.disconnect?.(); await loadCards();
    clearInterval(refreshTimer);refreshTimer=setInterval(()=>{if(active()&&document.visibilityState==='visible'&&!document.activeElement?.matches?.('[data-orders-field]'))void loadCards();},REFRESH_MS);
  }
  document.addEventListener('input',event=>{if(active()&&event.target.id==='orders-search'){const cursor=event.target.selectionStart;searchTerm=event.target.value;render();const input=document.getElementById('orders-search');input?.focus({preventScroll:true});if(input&&cursor!==null)input.setSelectionRange(cursor,cursor);}});
  async function updateCardField(control) {
    return updateCardFields(control?.dataset.requestId, {[control?.dataset.ordersField]:control?.value});
  }
  async function updateCardFields(requestId, values) {
    if(!db||!canManageOrders||!user?.id||!active())return;
    const key=String(requestId||'');
    const card=cards.find(row=>String(row.request_id)===key);
    if(!card||savingRequests.has(key))return;
    let target,payload={};
    try{
      target=core().buildCardTarget(card);
      if(!Number.isFinite(Date.parse(card.updated_at)))throw new Error('versão ausente');
      for(const [field,value] of Object.entries(values||{}))Object.assign(payload,core().buildUpdatePayload(field,value));
      if(!Object.keys(payload).length||Object.entries(payload).every(([field,value])=>Object.is(card[field]??null,value)))return;
    }catch{
      feedback='Alteração recusada: campo, valor ou identificador inválido.';render();return;
    }
    savingRequests.add(key);feedback=Object.keys(payload).length===1&&payload.etapa?'Movendo a OS para a nova etapa…':'Salvando a alteração da OS…';render();
    let data,error;
    try{
      ({data,error}=await db.from(TABLE).update(payload)
        .eq('request_id',target.request_id).eq('numero_os',target.numero_os).eq('updated_at',card.updated_at)
        .select(columns).maybeSingle());
    }catch{error=new Error('Falha de rede');}
    savingRequests.delete(key);
    if(error||!data||String(data.request_id)!==String(target.request_id)||String(data.numero_os)!==String(target.numero_os)){
      feedback=error?'Não foi possível salvar o campo. Confira a permissão e tente atualizar o quadro.':'A OS mudou em outra sessão. Atualize o quadro antes de tentar novamente.';
      render();await loadCards();feedback=error?'Falha ao salvar o campo. O quadro foi atualizado com os dados confirmados.':'A OS mudou em outra sessão. O quadro foi atualizado com os dados confirmados.';render();return;
    }
    cards=cards.map(row=>String(row.request_id)===key?{...row,...data}:row);
    feedback=Object.keys(payload).length>1?'Endereço preenchido pelo CEP e confirmado pelo banco.':payload.etapa?`Etapa atualizada: OS ${data.numero_os} agora está em ${core().STAGES[data.etapa]||data.etapa}.`:'Alteração salva: o banco confirmou a atualização.';
    lastLoadedAt=new Date().toISOString();render();
  }
  // Arrastar o card com o mouse para outra coluna muda a etapa (mesma gravação do campo "Etapa").
  let draggingId=null;
  const isFormTarget=target=>target?.closest?.('input,select,textarea,button,a,label');
  const clearDropTargets=()=>root()?.querySelectorAll('.real-column.is-drop-target').forEach(col=>col.classList.remove('is-drop-target'));
  document.addEventListener('dragstart',event=>{
    if(!active()||!canManageOrders)return;
    const article=event.target?.closest?.('.order-readonly-card[draggable="true"]');
    if(!article||isFormTarget(event.target)){return;}
    draggingId=String(article.dataset.realCard||'');
    article.classList.add('is-dragging');
    event.dataTransfer.effectAllowed='move';
    try{event.dataTransfer.setData('text/plain',draggingId);}catch{}
  });
  document.addEventListener('dragover',event=>{
    if(!draggingId||!active())return;
    const column=event.target?.closest?.('.real-column[data-drop-stage]');
    if(!column)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';
    if(!column.classList.contains('is-drop-target')){clearDropTargets();column.classList.add('is-drop-target');}
  });
  document.addEventListener('dragleave',event=>{
    if(!draggingId)return;
    const column=event.target?.closest?.('.real-column[data-drop-stage]');
    if(column&&(!event.relatedTarget||!column.contains(event.relatedTarget)))column.classList.remove('is-drop-target');
  });
  document.addEventListener('drop',event=>{
    if(!draggingId||!active())return;
    const column=event.target?.closest?.('.real-column[data-drop-stage]');
    const requestId=draggingId;draggingId=null;clearDropTargets();
    if(!column)return;
    event.preventDefault();
    const card=cards.find(row=>String(row.request_id)===requestId);
    if(card&&card.etapa!==column.dataset.dropStage)void updateCardFields(requestId,{etapa:column.dataset.dropStage});
  });
  document.addEventListener('dragend',()=>{draggingId=null;clearDropTargets();root()?.querySelectorAll('.real-card.is-dragging').forEach(el=>el.classList.remove('is-dragging'));});
  document.addEventListener('expertblenders:cep-autofilled',event=>{
    const card=event.target.closest('[data-real-card]');
    if(!card||!active())return;
    void updateCardFields(card.dataset.realCard,event.detail?.fields);
  });
  document.addEventListener('submit',async event=>{const form=event.target.closest('#orders-login-form');if(!form||!active()||!db)return;event.preventDefault();const values=new FormData(form);const email=String(values.get('email')||'').trim();const password=String(values.get('password')||'');loginEmail=email;loginNoticeTone='error';loginBusy=true;feedback='';renderLogin();const {error}=await db.auth.signInWithPassword({email,password});loginBusy=false;if(error){feedback='Não foi possível entrar. Confira o email e a senha da conta autorizada.';renderLogin();return;}feedback='';await initialize();});
  document.addEventListener('change',event=>{
    if(!active())return;
    if(event.target.matches('[data-orders-field="cliente_cep"]'))return;
    if(event.target.id==='orders-stage'){stageFilter=event.target.value;render();return;}
    if(event.target.id==='orders-priority'){priorityFilter=event.target.value;render();return;}
    if(event.target.id==='orders-month'){monthFilter=event.target.value;render();return;}
    if(event.target.matches('input[type="date"][data-orders-field]')){
      // Datas digitadas à mão: o navegador dispara "change" a cada dígito do ano.
      // Só salva ao sair do campo (ou Enter), para não redesenhar no meio da digitação.
      if(document.activeElement===event.target){event.target.dataset.pendingDate='1';return;}
      void saveDateField(event.target);return;
    }
    if(event.target.matches('[data-orders-field]'))void updateCardField(event.target);
  });
  function dateYearOk(value){
    if(value==='')return true;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const year=Number(value.slice(0,4));
    return year>=2000&&year<=2100;
  }
  function saveDateField(target){
    delete target.dataset.pendingDate;
    if(target.value===target.defaultValue)return;
    if(!dateYearOk(target.value)){
      target.value=target.defaultValue;
      feedback='Data não salva: o ano precisa ter 4 dígitos, entre 2000 e 2100 (ex.: 20/12/2026).';
      render();return;
    }
    return updateCardField(target);
  }
  document.addEventListener('focusout',event=>{
    if(!active())return;
    if(event.target?.matches?.('input[type="date"][data-orders-field]')&&event.target.dataset.pendingDate)void saveDateField(event.target);
  });
  document.addEventListener('keydown',event=>{
    if(active()&&event.key==='Enter'&&event.target?.matches?.('input[type="date"][data-orders-field]')){event.preventDefault();event.target.blur();}
  });
  document.addEventListener('click',async event=>{
    if(!active())return;
    if(closing().handleClick(event,{cards,client:db,allowed:card=>Boolean(user)&&canManageOrders&&!savingRequests.has(String(card.request_id)),onFinished:()=>loadCards()}))return;
    const approvalButton=event.target.closest('[data-approval-order]');
    if(approvalButton){const card=cards.find(row=>String(row.request_id)===approvalButton.dataset.approvalOrder);if(user&&card){const {data,error}=await db.from(TABLE).select('whatsapp_number,email,contact_name').eq('request_id',card.request_id).eq('numero_os',card.numero_os).single();if(error){feedback='Não foi possível carregar o contato do cliente. Atualize o quadro e tente novamente.';render();return;}window.ExpertBlendersApproval?.({...card,...data});}return;}
    const printButton=event.target.closest('[data-print-order]');
    if(printButton){const card=cards.find(row=>String(row.request_id)===printButton.dataset.printOrder);if(user&&card){const {data,error}=await db.from(TABLE).select('cliente_documento,whatsapp_number,email').eq('request_id',card.request_id).eq('numero_os',card.numero_os).single();if(error){feedback='Não foi possível carregar os dados para impressão. Atualize o quadro e tente novamente.';render();return;}window.ExpertBlendersPrint?.({...card,...data});}return;}
    const tab=event.target.closest('[data-orders-type]');if(tab){serviceTypeFilter=tab.dataset.ordersType;render();return;}
    if(event.target.closest('#orders-refresh')||event.target.closest('#orders-retry')){void loadCards();return;}
    if(event.target.closest('#orders-logout')&&db){await db.auth.signOut();cards=[];user=null;ordersOnlyUser=false;ordersRestrictedAdmin=false;canManageOrders=false;clearInterval(refreshTimer);renderLogin();}
  });
  function start(){if(!active()){clearInterval(refreshTimer);return;}void initialize();}
  window.addEventListener('hashchange',start);
  if(active())document.addEventListener('DOMContentLoaded',start,{once:true});
})();
