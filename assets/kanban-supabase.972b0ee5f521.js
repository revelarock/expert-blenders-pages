(() => {
  'use strict';

  const SUPABASE_URL = 'https://vsnjhrisaerohowljnom.supabase.co';
  // Chave publishable fornecida pelo usuário; a segurança de dados depende das políticas RLS do banco.
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_5fMPhQoDiw7q2NOMVPr7bA_iXZPTUxR';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js';
  const REAL_HASH = '#/admin/real';
  const SESSION_STORAGE_KEY = 'expert-blenders-supabase-admin-session';
  const REVENUE_SALES_TABLE = 'expert_blenders_logistica_pedidos';
  const REVENUE_SALES_PAGE_SIZE = 1000;
  const REVENUE_SALES_STATUSES = Object.freeze(['APROVADO', 'FATURADO']);
  const PRIORITY_ORDER_FOR_REVENUE_TIE_BREAK = Object.freeze({ urgente: 0, alta: 1, media: 2, baixa: 3 });
  const UPDATE_RETURN_COLUMNS = 'tipo,data_prevista_retirada,data_prevista_entrega,data_prevista_implementacao,cliente_id,logistica,cliente_endereco,cliente_cidade,cliente_estado,cliente_cep,status_orcamento,valor_orcamento,request_id,numero_os,etapa,prioridade,responsavel,updated_at,solucao_tecnico,equipamento,serie,marca,modelo,defeito,modalidade_cliente,observacoes_operacionais,forma_pagamento,parcelas';
  const REMINDER_COLUMNS = 'id,request_id,texto,lembrar_em,ativo,updated_at';
  const REMINDER_CHECK_MS = 15000;
  const REMINDER_SNOOZE_MS = 10 * 60 * 1000;
  const WHATSAPP_STATUS_TABLE = 'expert_blenders_whatsapp_status';
  // SmartTest fica para o histórico; os envios novos saem pela Blender Suporte.
  const WHATSAPP_STATUS_INSTANCES = ['Blender Suporte', 'SmartTest'];
  const WHATSAPP_STATUS_COLUMNS = 'instance_name,message_id,request_id,status,status_at,registered_at';
  const WHATSAPP_REQUEST_ID_BATCH_SIZE = 100;

  let core = null;
  let client = null;
  let initPromise = null;
  let session = null;
  let authorizedUserId = null;
  let passwordRecovery = false;
  let state = 'idle';
  let cards = [];
  let customerRevenueById = new Map();
  let customerRevenueState = 'idle';
  let whatsappStatuses = new Map();
  let whatsappStatusState = 'idle';
  let feedback = null;
  let searchTerm = '';
  let stageFilter = 'all';
  let priorityFilter = 'all';
  let serviceTypeFilter = 'all';
  let lastLoginEmail = '';
  let dashboardFilters = { period: 'all', anchor: '', serviceType: 'all' };
  let profileChecks = new Map();
  let activeCardLoads = 0;
  let activeWhatsappLoads = 0;
  let routeRevision = 0;
  let authRevision = 0;
  let loginRevision = 0;
  const savingRequests = new Set();
  let activeDragRequestId = null;
  // Lembretes pessoais (cada usuário só lê/grava os seus; o RLS garante isso no banco).
  let reminders = new Map();
  let reminderState = 'idle';
  const reminderDrafts = new Map();
  const reminderSaving = new Set();
  const reminderNotices = new Map();
  const reminderPopupShown = new Set();

  function isRealRoute() {
    const hash = window.location.hash || '';
    if (hash) return hash.split('?')[0].replace(/\/$/, '') === REAL_HASH;
    return window.location.pathname?.replace(/\/$/, '') === '/admin/real';
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function text(value, fallback = '—') {
    return value === null || value === undefined || String(value).trim() === ''
      ? fallback
      : String(value);
  }

  function invalidateWhatsAppStatus(nextState = 'idle') {
    activeWhatsappLoads += 1;
    whatsappStatuses = new Map();
    whatsappStatusState = nextState;
    return activeWhatsappLoads;
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo'
      }).format(date);
    } catch {
      return String(value);
    }
  }

  function setEnvironmentRibbon(realMode) {
    const title = document.querySelector('[data-mode-title]');
    const description = document.querySelector('[data-mode-description]');
    if (!title || !description) return;
    if (realMode) {
      title.textContent = 'ORDEM DE SERVIÇO';
      description.textContent = 'Banco de dados · acesso administrativo';
    } else {
      title.textContent = 'ATENDIMENTO E ORDENS DE SERVIÇO';
      description.textContent = 'Painel interno com acesso restrito';
    }
  }

  function headerHTML(title, description, showLogout = false) {
    return `<header class="real-board-header">
      <div class="real-board-heading"><div><span class="real-mode-label">Acesso administrativo · Banco de dados</span>
        <h1>${escapeHTML(title)}</h1><p>${escapeHTML(description)}</p></div></div>
      <div class="real-board-actions"><a class="button button-small button-outline" href="/#/admin/logistica">Planejar rotas</a><a class="button button-small button-outline" href="/#/home">Voltar ao site</a>
        ${showLogout ? '<button class="button button-small" type="button" id="real-logout">Sair</button>' : ''}</div>
    </header>`;
  }

  function safeMessageHTML() {
    if (!feedback) return '';
    return `<div class="real-message" data-tone="${escapeHTML(feedback.tone || 'info')}" role="status" aria-live="polite">${escapeHTML(feedback.text)}</div>`;
  }

  function commonNoticeHTML() {
    return `<div class="real-panel-notice"><strong>Integração de entrada pendente de validação em produção.</strong>
      Este painel consulta a Data API HTTPS do banco de dados somente após validar sessão e perfil admin. Não chama a fila Docker, não envia mensagens e não cria OS; só os botões de encerrar acionam o n8n, para concluir a OS de contrato pelo robô ou para criar a venda no Conta Azul após confirmação.
      A publicação do workflow de homologação sem execuções registradas não comprova ingestão de produção. As OS exibidas são exclusivamente as retornadas pela tabela existente.
      As políticas RLS e os privilégios de coluna do banco de dados continuam sendo a barreira de segurança; a verificação no navegador não os substitui.</div>`;
  }

  function loginHTML() {
    return `${headerHTML('Quadro de ordens de serviço', 'Entre com uma conta existente do banco de dados. A tela exige sessão válida e perfil public.profiles.role = admin; sem isso, nenhum cartão é consultado.')}
      ${commonNoticeHTML()}${safeMessageHTML()}
      <section class="real-login-card" aria-labelledby="real-login-title">
        <span class="real-mode-label">Acesso restrito · somente admin</span>
        <h2 id="real-login-title">Entrar no painel</h2>
        <p>Use o email e a senha de uma conta já cadastrada no banco de dados. O painel não oferece cadastro de usuário.</p>
        <form class="real-login-form" id="real-admin-login" autocomplete="on">
          <label for="real-login-email">Email<input id="real-login-email" name="email" type="email" autocomplete="username" value="${escapeHTML(lastLoginEmail)}" required></label>
          <label for="real-login-password">Senha<span class="pw-field"><input id="real-login-password" name="password" type="password" autocomplete="current-password" required>${window.BlendersPasswordToggle?.() || ''}</span></label>
          <button class="pw-forgot" type="button" id="real-forgot-password">Esqueci minha senha</button>
          <button class="button" type="submit" id="real-login-submit">Entrar</button>
          <p class="real-form-caption">A senha não é salva pelo aplicativo. Somente a sessão de autenticação é persistida pela SDK; dados de OS não são salvos localmente.</p>
        </form>
        <div class="real-recovery-box">
          <h3>Primeiro acesso ou esqueceu a senha?</h3>
          <p>Informe o email que recebeu o convite. Enviaremos um link seguro para criar ou redefinir a senha.</p>
          <form class="real-login-form" id="real-admin-recovery" autocomplete="on">
            <label for="real-recovery-email">Email<input id="real-recovery-email" name="email" type="email" autocomplete="email" required></label>
            <button class="button button-outline" type="submit" id="real-recovery-submit">Enviar link para definir senha</button>
          </form>
        </div>
      </section>`;
  }

  function passwordRecoveryHTML() {
    return `${headerHTML('Definir senha do painel', 'Crie uma senha para concluir o acesso administrativo.')}
      ${commonNoticeHTML()}${safeMessageHTML()}
      <section class="real-login-card" aria-labelledby="real-password-update-title">
        <span class="real-mode-label">Link de recuperação validado · Banco de dados</span>
        <h2 id="real-password-update-title">Escolha sua senha</h2>
        <p>Use uma senha exclusiva com pelo menos 10 caracteres. Depois de salvar, o painel validará seu perfil administrativo.</p>
        <form class="real-login-form" id="real-admin-password-update" autocomplete="new-password">
          <label for="real-new-password">Nova senha<span class="pw-field"><input id="real-new-password" name="password" type="password" autocomplete="new-password" minlength="10" required>${window.BlendersPasswordToggle?.() || ''}</span></label>
          <label for="real-confirm-password">Confirme a nova senha<span class="pw-field"><input id="real-confirm-password" name="confirmPassword" type="password" autocomplete="new-password" minlength="10" required>${window.BlendersPasswordToggle?.() || ''}</span></label>
          <button class="button" type="submit" id="real-password-update-submit">Salvar senha</button>
        </form>
      </section>`;
  }

  function deniedHTML() {
    return `${headerHTML('Acesso não autorizado', 'O quadro real exige sessão do banco de dados válida e perfil admin.', Boolean(session))}
      ${commonNoticeHTML()}${safeMessageHTML()}
      <section class="real-unauthorized" role="alert"><h2>Sem acesso ao quadro real</h2>
        <p>${escapeHTML(feedback?.text || 'O perfil não foi confirmado. Nenhum cartão foi consultado ou exibido.')}</p>
        ${session ? '<button class="button button-small" type="button" id="real-logout">Sair</button>' : '<a class="button button-small" href="/admin/real">Voltar ao login</a>'}
      </section>`;
  }

  function loadingHTML(label) {
    return `${headerHTML('Quadro de ordens de serviço', 'Verificação de acesso antes de consultar a tabela real.')}
      ${commonNoticeHTML()}<div class="real-loading" role="status">${escapeHTML(label)}</div>`;
  }

  function errorHTML() {
    const showLogout = Boolean(session);
    return `${headerHTML('Quadro de ordens de serviço', 'O quadro não exibirá dados sem que o acesso seja confirmado.', showLogout)}
      ${commonNoticeHTML()}${safeMessageHTML()}
      <section class="real-unauthorized" role="alert"><h2>Integração pendente · quadro indisponível</h2>
        <p>${escapeHTML(feedback?.text || 'A verificação falhou; nenhum cartão está sendo exibido.')}</p>
        ${authorizedUserId ? '<button class="button button-small button-outline" type="button" id="real-refresh">Tentar novamente</button>' : ''}
        ${showLogout ? '<button class="button button-small" type="button" id="real-logout">Sair</button>' : '<a class="button button-small" href="/#/home">Voltar ao site</a>'}
      </section>`;
  }

  function historyHTML(value) {
    const events = core.normalizeHistory(value);
    const content = events.length
      ? `<ol class="real-history-events">${events.map(event => {
        const changes = event.changes.length
          ? `<ul class="real-history-changes">${event.changes.map(change => `<li><strong>${escapeHTML(change.label)}:</strong> ${escapeHTML(change.before)} → ${escapeHTML(change.after)}</li>`).join('')}</ul>`
          : '<p class="real-history-empty-detail">Detalhes da alteração não disponíveis.</p>';
        return `<li class="real-history-event"><div class="real-history-event-head"><strong>${escapeHTML(event.action)}</strong><time>${escapeHTML(core.formatHistoryTimestamp(event.timestamp))}</time></div>${changes}</li>`;
      }).join('')}</ol>`
      : `<p class="real-history-empty-detail">${Array.isArray(value) ? 'Nenhum evento registrado.' : 'Histórico indisponível.'}</p>`;
    return `<details class="real-card-details" open><summary>Histórico · somente leitura</summary>
      ${content}</details>`;
  }

  function whatsappStatusSlotHTML(card) {
    const requestId = String(card.request_id ?? '').trim();
    const selected = whatsappStatuses.get(requestId);
    let tone = 'neutro';
    let badge = 'Sem confirmação registrada';
    let details = '';

    if (whatsappStatusState === 'loading') {
      badge = 'Consultando status…';
    } else if (whatsappStatusState === 'error') {
      tone = 'indisponivel';
      badge = 'Indisponível';
      details = 'A consulta WhatsApp falhou; os cartões de OS continuam disponíveis.';
    } else if (selected?.kind === 'ambiguous') {
      tone = 'indisponivel';
      badge = 'Indisponível';
      details = 'Não foi possível identificar uma tentativa mais recente pela data de registro.';
    } else if (selected?.kind === 'status') {
      tone = selected.tone;
      badge = selected.label;
      details = `Verificado em ${core.formatWhatsAppObservedAt(selected.statusAt)}.`;
      if (selected.attemptTimeMissing) details += ' Data de registro da tentativa não informada.';
      if (selected.statusKey === 'desconhecido') details += ' Estado não reconhecido; nenhuma decisão automática foi tomada.';
    }

    const timingNote = selected?.kind === 'status'
      ? '<small class="real-whatsapp-observed-note">Horário de observação/verificação; não prova o instante exato de entrega.</small>'
      : '';
    return `<div class="real-whatsapp-status-slot" data-whatsapp-status-slot role="group" aria-label="Status WhatsApp, separado da etapa da OS">
      <span class="real-whatsapp-status-label">WhatsApp · separado da etapa OS</span>
      <span class="real-whatsapp-status-badge" data-tone="${escapeHTML(tone)}">${escapeHTML(badge)}</span>
      ${details ? `<span class="real-whatsapp-status-detail">${escapeHTML(details)}</span>` : ''}
      ${timingNote}
    </div>`;
  }

  function paymentControlsHTML(card, identity, disabled) {
    const os = escapeHTML(text(card.numero_os));
    const method = core.PAYMENT_METHODS[card.forma_pagamento] ? card.forma_pagamento : '';
    const methodOptions = Object.entries(core.PAYMENT_METHODS).map(([value, label]) =>
      `<option value="${value}" ${method === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('');
    const installmentOptions = Array.from({ length: core.MAX_INSTALLMENTS }, (_, i) => i + 1).map(n =>
      `<option value="${n}" ${Number(card.parcelas) === n ? 'selected' : ''}>${n}x${n === 1 ? ' (à vista)' : ''}</option>`).join('');
    return `<label>Forma de pagamento<select data-real-field="forma_pagamento" data-request-id="${identity}" aria-label="Forma de pagamento da OS ${os}" ${disabled ? 'disabled' : ''}><option value="" ${!method ? 'selected' : ''}>Não informado</option>${methodOptions}</select></label>
        ${method === 'cartao_credito' ? `<label>Parcelas no cartão<select data-real-field="parcelas" data-request-id="${identity}" aria-label="Parcelas no cartão da OS ${os}" ${disabled ? 'disabled' : ''}><option value="" ${!card.parcelas ? 'selected' : ''}>Selecione</option>${installmentOptions}</select></label>` : ''}`;
  }

  // Avulso gera venda (Encerrar). Contrato ativo nunca gera venda: a OS é encerrada na Conta Azul pelo robô.
  const CONTRACT_CLOSE_STUCK_MS = 20 * 60 * 1000; // Mesmo prazo do banco para liberar nova tentativa.
  const contractCloseRunning = card => card.encerramento_status === 'processando' && Date.now() - Date.parse(card.encerramento_em) < CONTRACT_CLOSE_STUCK_MS;
  function closingButtonHTML(card, identity, disabled) {
    if (card.modalidade_cliente === 'contrato_ativo') {
      if (card.encerramento_status === 'concluida' || contractCloseRunning(card)) return '';
      return `<button class="button button-small" type="button" data-close-contract-os="${identity}" ${disabled ? 'disabled' : ''}>Encerrar na Conta Azul</button>`;
    }
    if (['criada', 'processando', 'revisar'].includes(card.venda_status)) return '';
    return `<button class="button button-small" type="button" data-close-os="${identity}" ${disabled ? 'disabled' : ''}>Encerrar</button>`;
  }

  function closingStatusHTML(card) {
    return saleStatusHTML(card) + contractCloseStatusHTML(card);
  }

  function contractCloseStatusHTML(card) {
    if (!card.encerramento_status) return '';
    const label = core.CONTRACT_CLOSE_STATUSES[card.encerramento_status] || 'Situação do encerramento não reconhecida';
    const tone = { concluida: 'success', processando: 'info' }[card.encerramento_status] || 'error';
    const detail = card.encerramento_status === 'processando'
      ? contractCloseRunning(card) ? '. Leva alguns minutos; atualize o quadro para ver o resultado.' : ' há mais de 20 minutos. Confira a OS na Conta Azul; você já pode tentar de novo.'
      : card.encerramento_mensagem ? `. ${card.encerramento_mensagem}` : '';
    return `<div class="real-message" data-contract-close-status="${escapeHTML(card.encerramento_status)}" data-tone="${tone}">${escapeHTML(label + detail)}</div>`;
  }

  function saleStatusHTML(card) {
    if (!card.venda_status) return '';
    const label = core.SALE_STATUSES[card.venda_status] || 'Situação da venda não reconhecida';
    const tone = { criada: 'success', processando: 'info' }[card.venda_status] || 'error';
    let detail = card.venda_status === 'criada' ? ` nº ${text(card.venda_numero)}` : card.venda_mensagem ? `. ${card.venda_mensagem}` : '';
    if (card.venda_status === 'processando') detail = Date.now() - Date.parse(card.venda_em) > 5 * 60 * 1000
      ? ' há mais de 5 minutos. Confira no Conta Azul se a venda existe antes de criar outra.' : '. Atualize o quadro em instantes.';
    return `<div class="real-message" data-sale-status="${escapeHTML(card.venda_status)}" data-tone="${tone}">${escapeHTML(label + detail)}</div>`;
  }

  function reminderDraft(requestId) {
    const row = reminders.get(requestId);
    return reminderDrafts.get(requestId) || { texto: row?.texto ?? '', at: row ? core.reminderIsoToLocal(row.lembrar_em) : '' };
  }

  function reminderCompactHTML(requestId) {
    const row = reminders.get(requestId);
    if (!row?.ativo) return '';
    return `<span class="real-compact-reminder" title="Seu lembrete: ${escapeHTML(row.texto)}"><span aria-hidden="true">🔔</span> ${escapeHTML(core.formatReminderTime(row.lembrar_em))}</span>`;
  }

  function reminderControlsHTML(card, identity) {
    const requestId = String(card.request_id ?? '');
    const os = escapeHTML(text(card.numero_os));
    const row = reminders.get(requestId);
    const active = row?.ativo === true;
    const draft = reminderDraft(requestId);
    const busy = reminderSaving.has(requestId);
    const unavailable = reminderState !== 'ready';
    const lockInputs = busy || active || unavailable;
    const notice = reminderNotices.get(requestId);
    let status = active ? `Ativo para ${core.formatReminderTime(row.lembrar_em)}. Desative para mudar o texto ou o horário.` : 'Escreva o lembrete, escolha o dia e o horário e clique em Ativar.';
    if (reminderState === 'loading' || reminderState === 'idle') status = 'Carregando seus lembretes…';
    if (reminderState === 'error') status = 'Não foi possível carregar seus lembretes. Clique em Atualizar no topo do quadro.';
    if (busy) status = 'Salvando lembrete…';
    if (notice && !busy) status = notice.text;
    return `<div class="real-reminder" data-active="${active}">
          <div class="real-reminder-head"><strong>Lembrete</strong><span class="real-reminder-private">Só você vê</span></div>
          <label>Texto do lembrete<textarea rows="2" maxlength="500" data-reminder-text="${identity}" aria-label="Texto do lembrete da OS ${os}" placeholder="Ex.: ligar para o cliente confirmando a entrega" ${lockInputs ? 'disabled' : ''}>${escapeHTML(draft.texto)}</textarea></label>
          <label>Dia e horário<input type="datetime-local" data-reminder-at="${identity}" value="${escapeHTML(draft.at)}" aria-label="Dia e horário do lembrete da OS ${os}" ${lockInputs ? 'disabled' : ''}></label>
          <div class="real-reminder-actions"><button class="button button-small ${active ? 'button-outline' : ''}" type="button" data-reminder-toggle="${identity}" ${busy || unavailable ? 'disabled' : ''}>${active ? 'Desativar lembrete' : 'Ativar lembrete'}</button></div>
          <small role="status" aria-live="polite" data-tone="${escapeHTML(notice && !busy ? notice.tone : 'info')}">${escapeHTML(status)}</small>
        </div>`;
  }

  async function loadReminders(snapshot) {
    if (!client || !core || authorizedUserId !== snapshot.userId) return;
    if (reminderState !== 'ready') reminderState = 'loading';
    try {
      const { data, error } = await client.from(core.REMINDER_TABLE).select(REMINDER_COLUMNS).eq('user_id', snapshot.userId);
      if (!isCurrentAccess(snapshot.authRevision, snapshot.userId) || authorizedUserId !== snapshot.userId) return;
      if (error) {
        reminderState = 'error';
      } else {
        reminders = new Map((Array.isArray(data) ? data : []).map(row => [String(row.request_id), row]));
        reminderState = 'ready';
      }
    } catch {
      if (!isCurrentAccess(snapshot.authRevision, snapshot.userId)) return;
      reminderState = 'error';
    }
    if (state === 'admin') render();
    checkDueReminders();
  }

  async function writeReminder(requestId, values, successText) {
    if (!client || !core || state !== 'admin' || !session?.user?.id || authorizedUserId !== session.user.id) return false;
    if (reminderSaving.has(requestId)) return false;
    const revision = authRevision;
    const userId = session.user.id;
    const row = reminders.get(requestId);
    reminderSaving.add(requestId);
    reminderNotices.delete(requestId);
    render();
    let ok = false;
    try {
      const query = row
        ? client.from(core.REMINDER_TABLE).update(values).eq('id', row.id)
        : client.from(core.REMINDER_TABLE).insert({ request_id: requestId, ...values });
      const { data, error } = await query.select(REMINDER_COLUMNS).single();
      if (!isCurrentAccess(revision, userId)) return false;
      if (error || !data) {
        reminderNotices.set(requestId, { tone: 'error', text: isPermissionError(error || {}) ? 'Sem permissão para salvar lembretes neste perfil.' : 'Não foi possível salvar o lembrete. Tente novamente.' });
      } else {
        reminders.set(requestId, data);
        window.BlendersCalendar?.refresh?.();
        reminderDrafts.delete(requestId);
        reminderNotices.set(requestId, { tone: 'success', text: successText });
        ok = true;
      }
    } catch {
      if (!isCurrentAccess(revision, userId)) return false;
      reminderNotices.set(requestId, { tone: 'error', text: 'Erro de rede ao salvar o lembrete. Tente novamente.' });
    } finally {
      reminderSaving.delete(requestId);
    }
    if (state === 'admin') render();
    return ok;
  }

  function toggleReminder(requestId) {
    const row = reminders.get(requestId);
    if (row?.ativo) {
      void writeReminder(requestId, { ativo: false }, 'Lembrete desativado.');
      return;
    }
    const draft = reminderDraft(requestId);
    let payload;
    try {
      payload = core.buildReminderPayload(draft.texto, draft.at);
    } catch (error) {
      reminderNotices.set(requestId, { tone: 'error', text: error.message });
      render();
      return;
    }
    void writeReminder(requestId, { ...payload, ativo: true }, `Lembrete ativado para ${core.formatReminderTime(payload.lembrar_em)}.`);
  }

  function closeReminderPopup() {
    document.getElementById('real-reminder-popup')?.remove();
  }

  function checkDueReminders() {
    if (state !== 'admin' || reminderState !== 'ready' || !isRealRoute() || !authorizedUserId) return;
    if (document.getElementById('real-reminder-popup') || document.querySelector('dialog[open]')) return;
    const next = core.dueReminders([...reminders.values()])
      .find(row => !reminderPopupShown.has(`${row.id}|${row.lembrar_em}`) && !reminderSaving.has(String(row.request_id)));
    if (next) showReminderPopup(next);
  }

  function showReminderPopup(row) {
    const requestId = String(row.request_id);
    reminderPopupShown.add(`${row.id}|${row.lembrar_em}`);
    const card = cards.find(item => String(item.request_id) === requestId);
    const popup = document.createElement('div');
    popup.id = 'real-reminder-popup';
    popup.className = 'real-reminder-popup';
    popup.dataset.reminderRequest = requestId;
    popup.innerHTML = `<div class="real-reminder-dialog" role="alertdialog" aria-modal="true" aria-labelledby="real-reminder-popup-title" aria-describedby="real-reminder-popup-text">
      <p class="real-reminder-kicker"><span aria-hidden="true">🔔</span> Lembrete · ${escapeHTML(core.formatReminderTime(row.lembrar_em))}</p>
      <h3 id="real-reminder-popup-title">${card ? `OS ${escapeHTML(text(card.numero_os))} · ${escapeHTML(text(card.cliente_nome, 'Cliente não informado'))}` : 'OS fora do quadro carregado'}</h3>
      <p id="real-reminder-popup-text" class="real-reminder-popup-text">${escapeHTML(row.texto)}</p>
      <div class="real-reminder-popup-actions">
        <button class="button button-small" type="button" data-reminder-popup="done">Concluir</button>
        <button class="button button-small button-outline" type="button" data-reminder-popup="snooze">Lembrar em 10 min</button>
        ${card ? '<button class="button button-small button-outline" type="button" data-reminder-popup="open">Abrir OS</button>' : ''}
        <button class="button button-small button-outline" type="button" data-reminder-popup="close">Fechar</button>
      </div>
      <small>Fechar mantém o lembrete ativo; ele volta a aparecer quando você abrir o painel de novo.</small>
    </div>`;
    document.body.appendChild(popup);
    popup.querySelector('[data-reminder-popup="done"]')?.focus();
  }

  function openReminderCard(requestId) {
    const find = () => [...document.querySelectorAll('[data-real-card]')].find(node => node.dataset.realCard === requestId);
    let node = find();
    if (!node) {
      searchTerm = '';
      stageFilter = 'all';
      priorityFilter = 'all';
      serviceTypeFilter = 'all';
      render();
      node = find();
    }
    if (!node) return;
    const disclosure = node.querySelector('.real-card-disclosure');
    if (disclosure) disclosure.open = true;
    const manage = node.querySelector('.real-card-manage');
    if (manage) manage.open = true;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.querySelector('[data-reminder-toggle]')?.focus({ preventScroll: true });
  }

  async function onReminderPopupAction(action) {
    const popup = document.getElementById('real-reminder-popup');
    const requestId = popup?.dataset.reminderRequest;
    if (!requestId) return;
    closeReminderPopup();
    if (action === 'done') await writeReminder(requestId, { ativo: false }, 'Lembrete concluído.');
    else if (action === 'snooze') {
      const when = new Date(Date.now() + REMINDER_SNOOZE_MS).toISOString();
      await writeReminder(requestId, { lembrar_em: when, ativo: true }, `Lembrete adiado para ${core.formatReminderTime(when)}.`);
    } else if (action === 'open') openReminderCard(requestId);
    setTimeout(checkDueReminders, 300);
  }

  function cardHTML(card) {
    const requestId = String(card.request_id ?? '');
    const stage = core.STAGES[card.etapa] ? card.etapa : '';
    const priority = core.PRIORITIES[card.prioridade] ? card.prioridade : '';
    let identityValid = true;
    try { core.buildCardTarget(card); } catch { identityValid = false; }
    const readOnly = !stage || !identityValid;
    const saving = savingRequests.has(requestId);
    const stageOptions = Object.entries(core.STAGES).map(([value, label]) =>
      `<option value="${value}" ${stage === value ? 'selected' : ''}>${label}</option>`).join('');
    const priorityOptions = Object.entries(core.PRIORITIES).map(([value, label]) =>
      `<option value="${value}" ${priority === value ? 'selected' : ''}>${label}</option>`).join('');
    const equipment = [card.marca, card.modelo, card.equipamento].filter(Boolean).join(' · ');
    const serviceType = core.normalizeServiceType(card.tipo);
    const clientModality = core.CLIENT_MODALITIES[card.modalidade_cliente] ? card.modalidade_cliente : 'a_classificar';
    const revenueTag = customerRevenueTagHTML(card);
    const identity = escapeHTML(requestId);
    const serviceTypeOptions = Object.entries(core.SERVICE_TYPES)
      .filter(([value]) => value !== 'a_classificar')
      .map(([value, label]) => `<option value="${value}" ${serviceType === value ? 'selected' : ''}>${label}</option>`).join('');
    const solution = typeof card.solucao_tecnico === 'string' ? card.solucao_tecnico : '';
    const operationalNotes = typeof card.observacoes_operacionais === 'string' ? card.observacoes_operacionais : '';
    const clientModalityOptions = Object.entries(core.CLIENT_MODALITIES).map(([value, label]) =>
      `<option value="${value}" ${clientModality === value ? 'selected' : ''}>${label}</option>`).join('');
    return `<article class="real-card" data-real-card="${identity}" ${saving || readOnly ? '' : `draggable="true" data-drag-request-id="${identity}" title="Arraste para outra coluna para mudar a etapa"`} data-priority="${escapeHTML(priority)}" data-stage="${stage || 'desconhecida'}" aria-busy="${saving}">
      <details class="real-card-disclosure"><summary class="real-card-toggle">
        <span class="real-card-compact-info"><span class="real-compact-top"><strong class="real-os-number">OS ${escapeHTML(text(card.numero_os))}</strong><span class="real-compact-priority" data-priority="${escapeHTML(priority)}">${escapeHTML(core.PRIORITIES[priority]||'Sem prioridade')}</span></span>
          <span class="real-compact-client">${escapeHTML(text(card.cliente_nome, 'Cliente não informado'))}</span>${[card.marca, card.modelo, card.equipamento].filter(Boolean).length?`<span class="real-compact-equipment">${escapeHTML([card.marca, card.modelo, card.equipamento].filter(Boolean).join(' · '))}</span>`:''}
          <span class="real-compact-meta"><span class="real-service-type-tag" data-service-type="${serviceType}">${escapeHTML(core.SERVICE_TYPES[serviceType])}</span><span class="real-compact-client-modality" data-client-modality="${escapeHTML(clientModality)}">${escapeHTML(core.CLIENT_MODALITIES[clientModality])}</span></span><span class="real-compact-dates"><span class="real-compact-date">Aberta <strong>${escapeHTML(core.shortDateLabel(card.created_at)||'—')}</strong></span><span class="real-compact-date" data-empty="${card.data_prevista_entrega?'false':'true'}">Entrega <strong>${escapeHTML(core.shortDateLabel(card.data_prevista_entrega)||'sem data')}</strong></span></span>
          ${reminderCompactHTML(requestId)}<span class="real-compact-assignee"><span>Responsável</span> ${escapeHTML(text(card.responsavel, 'Não atribuído'))}</span></span>
        <span class="real-disclosure-action"><span class="real-disclosure-expand">Expandir</span><span class="real-disclosure-collapse">Recolher</span><span class="real-disclosure-chevron" aria-hidden="true">›</span></span>
      </summary><div class="real-card-content">
      <div class="real-card-actions"><button class="button button-small button-outline" type="button" data-print-kanban="${identity}">Imprimir OS</button><button class="button button-small button-outline" type="button" data-approval-kanban="${identity}">Pedir aprovação</button>${closingButtonHTML(card, identity, saving || readOnly)}</div>${closingStatusHTML(card)}<div class="real-card-head"><div class="real-card-tags">
        <span class="real-contract-tag" data-client-modality="${escapeHTML(clientModality)}">${escapeHTML(core.CLIENT_MODALITIES[clientModality])}</span>
        <span class="real-service-type-tag" data-service-type="${serviceType}">${escapeHTML(core.SERVICE_TYPES[serviceType])}</span>
        <span class="real-priority-tag" data-priority="${priority || 'desconhecida'}">${priority ? escapeHTML(core.PRIORITIES[priority]) : 'Prioridade não informada'}</span>${revenueTag}</div>
        <div class="real-card-head-side">
          <button class="real-drag-handle" type="button" draggable="true" data-drag-request-id="${identity}"
            aria-label="Arrastar OS ${escapeHTML(text(card.numero_os))} para outra etapa" title="Arraste este controle para mudar a etapa" ${saving || readOnly ? 'disabled' : ''}>
            <span aria-hidden="true">⠿</span></button></div></div>
      <div class="real-card-identity"><div class="real-os-number">OS ${escapeHTML(text(card.numero_os))}</div>
        <span class="real-stage-tag" data-priority="${escapeHTML(priority)}" data-stage="${stage || 'desconhecida'}">${escapeHTML(core.STAGES[stage] || 'Etapa não reconhecida')}</span></div>
      <h4>${escapeHTML(text(card.cliente_nome, 'Cliente não informado'))}</h4>
      <p class="real-card-city"><span aria-hidden="true">⌖</span> ${escapeHTML([card.cliente_cidade, card.cliente_estado].filter(Boolean).join(' · ') || 'Cidade não informada')}</p>
      <p class="real-card-equipment">${escapeHTML(text(equipment, 'Equipamento não informado'))}</p>
      <p class="real-card-defect" title="Resumo; texto completo em Dados oficiais">${escapeHTML(text(card.defeito, 'Defeito não informado'))}</p>
      ${solution.trim() ? `<div class="real-card-solution"><strong>Solução do técnico</strong><p title="Resumo; texto completo em Gerenciar OS">${escapeHTML(solution)}</p></div>` : ''}
      <div class="real-card-meta"><span><span class="real-meta-label">Responsável</span>${escapeHTML(text(card.responsavel, 'Não atribuído'))}</span>
        <span><span class="real-meta-label">Série</span>${escapeHTML(text(card.serie))}</span></div>
      ${whatsappStatusSlotHTML(card)}
      <div class="real-card-footer"><span>Criada ${escapeHTML(formatDate(card.created_at))}</span>${saving ? '<strong role="status">Salvando…</strong>' : ''}</div>
      <details class="real-card-manage" open><summary>Gerenciar OS <span>Dados técnicos · andamento · observações</span></summary>
        <div class="real-card-controls">
        <label>Etapa<select data-real-field="etapa" data-request-id="${identity}" aria-label="Etapa da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}>${stageOptions}</select></label>
        <label>Prioridade<select data-real-field="prioridade" data-request-id="${identity}" aria-label="Prioridade da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly || !priority ? 'disabled' : ''}>${priorityOptions}</select></label>
        <label class="real-modality-control">Modalidade do chamado<select data-real-field="modalidade_cliente" data-request-id="${identity}" aria-label="Modalidade do chamado da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}>${clientModalityOptions}</select>
          <small>Confirme na Conta Azul se o cliente tem contrato vigente.</small></label>
        <label>Logística<select data-real-field="logistica" data-request-id="${identity}" aria-label="Logística da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}><option value="" ${!card.logistica?'selected':''}>Não informado</option>${Object.entries(core.LOGISTICS).map(([value,label]) => `<option value="${value}" ${card.logistica===value?'selected':''}>${escapeHTML(label)}</option>`).join('')}</select></label>
        <label>Endereço do cliente (rua, número, bairro e complemento)<input data-real-field="cliente_endereco" data-request-id="${identity}" value="${escapeHTML(card.cliente_endereco??'')}" aria-label="Endereço do cliente (rua, número, bairro e complemento) da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''} maxlength="500"></label>
        <label>Cidade do cliente<input data-real-field="cliente_cidade" data-request-id="${identity}" value="${escapeHTML(card.cliente_cidade??'')}" aria-label="Cidade do cliente da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''} maxlength="120"></label>
        <label>UF do cliente<input data-real-field="cliente_estado" data-request-id="${identity}" value="${escapeHTML(card.cliente_estado??'')}" aria-label="UF do cliente da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''} maxlength="2"></label>
        <label>CEP do cliente<span class="cep-card-control"><input data-real-field="cliente_cep" data-request-id="${identity}" value="${escapeHTML(card.cliente_cep??'')}" aria-label="CEP do cliente da OS ${escapeHTML(text(card.numero_os))}" inputmode="numeric" autocomplete="postal-code" ${saving || readOnly ? 'disabled' : ''} maxlength="9"><button class="button button-small button-outline" type="button" data-cep-card-search ${saving || readOnly ? 'disabled' : ''}>Buscar CEP</button></span><small data-cep-card-status role="status" aria-live="polite">Digite um CEP válido para preencher endereço, cidade e UF.</small></label>
        <label>Tipo de atendimento<select data-real-field="tipo" data-request-id="${identity}" aria-label="Tipo de atendimento da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}><option value="" ${!card.tipo?'selected':''}>A classificar · selecione</option>${serviceTypeOptions}</select></label>
        <label>Orçamento<select data-real-field="status_orcamento" data-request-id="${identity}" aria-label="Status do orçamento da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}><option value="" ${!card.status_orcamento?'selected':''}>Selecione</option>${Object.entries(core.BUDGET_STATUSES).map(([value,label])=>`<option value="${value}" ${card.status_orcamento===value?'selected':''}>${escapeHTML(label)}</option>`).join('')}</select></label>
        <label>Valor do orçamento<input type="number" data-real-field="valor_orcamento" data-request-id="${identity}" value="${card.valor_orcamento??''}" aria-label="Valor do orçamento da OS ${escapeHTML(text(card.numero_os))}" min="0" max="999999999999.99" step="0.01" inputmode="decimal" ${saving || readOnly ? 'disabled' : ''}><small>Valor em reais (R$).</small></label>
        ${paymentControlsHTML(card, identity, saving || readOnly)}
        <label>Data prevista de retirada<input type="date" data-real-field="data_prevista_retirada" data-request-id="${identity}" value="${escapeHTML(card.data_prevista_retirada||'')}" aria-label="Data prevista de retirada da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Data prevista de entrega<input type="date" data-real-field="data_prevista_entrega" data-request-id="${identity}" value="${escapeHTML(card.data_prevista_entrega||'')}" aria-label="Data prevista de entrega da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Data prevista de implementação<input type="date" data-real-field="data_prevista_implementacao" data-request-id="${identity}" value="${escapeHTML(card.data_prevista_implementacao||'')}" aria-label="Data prevista de implementação da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label class="real-assignee">Responsável<input type="text" data-real-field="responsavel" data-request-id="${identity}" value="${escapeHTML(card.responsavel ?? '')}" aria-label="Responsável da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Equipamento<input type="text" data-real-field="equipamento" data-request-id="${identity}" value="${escapeHTML(card.equipamento ?? '')}" aria-label="Equipamento da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Número de série<input type="text" data-real-field="serie" data-request-id="${identity}" value="${escapeHTML(card.serie ?? '')}" aria-label="Número de série da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Marca<input type="text" data-real-field="marca" data-request-id="${identity}" value="${escapeHTML(card.marca ?? '')}" aria-label="Marca da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label>Modelo<input type="text" data-real-field="modelo" data-request-id="${identity}" value="${escapeHTML(card.modelo ?? '')}" aria-label="Modelo da OS ${escapeHTML(text(card.numero_os))}" ${saving || readOnly ? 'disabled' : ''}></label>
        <label class="real-solution-control">Defeito informado<textarea rows="3" data-real-field="defeito" data-request-id="${identity}" aria-label="Defeito da OS ${escapeHTML(text(card.numero_os))}" placeholder="Descreva o problema relatado" ${saving || readOnly ? 'disabled' : ''}>${escapeHTML(card.defeito ?? '')}</textarea>
          <small>Use para completar ou corrigir os dados depois da inspeção técnica.</small></label>
        <label class="real-solution-control">Solução do técnico<textarea rows="3" data-real-field="solucao_tecnico" data-request-id="${identity}" aria-label="Solução do técnico da OS ${escapeHTML(text(card.numero_os))}" placeholder="Descreva a solução aplicada" ${saving || readOnly ? 'disabled' : ''}>${escapeHTML(solution)}</textarea>
          <small>Salvo ao sair do campo após alterar. Limpar o texto remove a solução registrada.</small></label>
        <label class="real-solution-control">Observações operacionais<textarea rows="3" data-real-field="observacoes_operacionais" data-request-id="${identity}" aria-label="Observações operacionais da OS ${escapeHTML(text(card.numero_os))}" placeholder="Ex.: aguardando peça; peça solicitada em 25/11" ${saving || readOnly ? 'disabled' : ''}>${escapeHTML(operationalNotes)}</textarea>
          <small>O texto atual fica no card; cada alteração entra no histórico.</small></label>
        ${reminderControlsHTML(card, identity)}
        </div></details>
      <details class="real-card-details"><summary>Dados de referência</summary><dl>
        <dt>Cidade</dt><dd>${escapeHTML([card.cliente_cidade, card.cliente_estado].filter(Boolean).join(' · ') || 'Não informada na Conta Azul')}</dd>
        <dt>Orçamento</dt><dd>${escapeHTML(core.BUDGET_STATUSES[card.status_orcamento] || 'Não informado')}</dd>
        <dt>Valor do orçamento</dt><dd>${escapeHTML(core.formatCurrency(card.valor_orcamento))}</dd>
        <dt>Pagamento</dt><dd>${escapeHTML(core.paymentLabel(card.forma_pagamento, card.parcelas))}</dd>
        <dt>Modalidade</dt><dd>${escapeHTML(core.CLIENT_MODALITIES[clientModality])}</dd>
        <dt>Documento</dt><dd>${escapeHTML(core.maskDocument(card.cliente_documento))}</dd>
        <dt>Identificador</dt><dd>${identity}</dd><dt>Número OS</dt><dd>${escapeHTML(text(card.numero_os))}</dd>
        <dt>Atualizada</dt><dd>${escapeHTML(formatDate(card.updated_at))} · BRT</dd>
      </dl></details>
      ${historyHTML(card.historico)}
      </div></details>
    </article>`;
  }

  function filteredCards() {
    const search = searchTerm.trim().toLocaleLowerCase('pt-BR');
    return cards.filter(card => {
      const stageMatch = stageFilter === 'all' || card.etapa === stageFilter;
      const priorityMatch = priorityFilter === 'all' || card.prioridade === priorityFilter;
      const cardType = core.normalizeServiceType(card.tipo);
      const serviceTypeMatch = serviceTypeFilter === 'all' || cardType === serviceTypeFilter;
      const haystack = [card.numero_os, card.request_id, card.cliente_nome,
        card.equipamento, card.marca, card.modelo, card.serie, card.defeito, card.responsavel]
        .map(value => String(value ?? '').toLocaleLowerCase('pt-BR')).join(' ');
      return stageMatch && priorityMatch && serviceTypeMatch && (!search || haystack.includes(search));
    });
  }

  function serviceTypeQueueHTML() {
    const counts = core.serviceTypeCounts(cards);
    const tabs = [
      ['all', 'Conjunto', counts.all],
      ['manutencao', 'Manutenção', counts.manutencao],
      ['implementacao', 'Locação', counts.implementacao],
      ['a_classificar', 'A classificar', counts.a_classificar]
    ];
    return `<p class="real-queue-summary" role="status" aria-live="polite">Distribuição atual: ${counts.manutencao} Manutenção · ${counts.implementacao} Locação · ${counts.a_classificar} A classificar.</p>
      <div class="real-queue-tabs" role="group" aria-label="Filas de atendimento">${tabs.map(([value, label, count]) =>
      `<button type="button" class="real-queue-tab ${serviceTypeFilter === value ? 'is-active' : ''}"
        data-real-service-type-filter="${value}" aria-pressed="${serviceTypeFilter === value}">${label}<span>${count}</span></button>`).join('')}</div>`;
  }

  function donutChartHTML(id, title, items, total) {
    let offset = 0;
    const percentageFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
    const segments = items.map(([key, , count]) => {
      const percentage = total > 0 ? count / total * 100 : 0;
      const start = offset;
      offset += percentage;
      if (count === 0 || total === 0) return '';
      return `<circle class="real-donut-segment" data-segment="${key}" cx="60" cy="60" r="44" pathLength="100"
        stroke-dasharray="${percentage} ${100 - percentage}" stroke-dashoffset="${-start}" />`;
    }).join('');
    const legend = items.map(([key, label, count]) => {
      const percentage = total > 0 ? count / total * 100 : 0;
      return `<li data-segment="${key}"><span class="real-donut-key"><span class="real-donut-swatch" aria-hidden="true"></span>${escapeHTML(label)}</span>
        <strong>${count}<span class="real-sr-only"> OS</span></strong><span class="real-donut-percent">${percentageFormatter.format(percentage)}%</span></li>`;
    }).join('');
    return `<figure class="real-donut-panel" aria-labelledby="${id}-title" data-chart="${id}">
      <figcaption id="${id}-title">${escapeHTML(title)}</figcaption>
      <p class="real-sr-only">Total de ${total} OS no recorte. Quantidades e percentuais aproximados na legenda.</p>
      <div class="real-donut-content"><div class="real-donut-visual" aria-hidden="true">
        <svg viewBox="0 0 120 120" focusable="false" aria-hidden="true"><circle class="real-donut-background" cx="60" cy="60" r="44" />
          <g transform="rotate(-90 60 60)">${segments}</g></svg>
        <div class="real-donut-center"><strong>${total}</strong><span>OS no recorte</span></div></div>
        <ul class="real-donut-legend" aria-label="${escapeHTML(title)}: quantidades e percentuais">${legend}</ul></div>
      ${total === 0 ? '<p class="real-dashboard-empty">Nenhuma OS no recorte selecionado.</p>' : ''}</figure>`;
  }

  function stalledCallsHTML() {
    const stalled = core.stalledCalls(cards, Date.now());
    const list = stalled.items.length
      ? `<ul class="real-stalled-list">${stalled.items.map(item => {
        const equipment = [item.equipamento, item.modelo].filter(Boolean).join(' · ');
        return `<li><div class="real-stalled-identity"><strong>OS ${escapeHTML(text(item.numero_os))}</strong><span>${escapeHTML(text(equipment, 'Equipamento/modelo não informado'))}</span></div>
          <dl><div><dt>Etapa</dt><dd>${escapeHTML(core.STAGES[item.etapa] || 'Etapa não reconhecida')}</dd></div>
          <div><dt>Responsável</dt><dd>${escapeHTML(text(item.responsavel, 'Não atribuído'))}</dd></div>
          <div><dt>Última atualização</dt><dd><time datetime="${escapeHTML(new Date(item.updatedMs).toISOString())}">${escapeHTML(core.formatHistoryTimestamp(item.updated_at))}</time></dd></div>
          <div><dt>Tempo parado</dt><dd class="real-stalled-duration">${escapeHTML(core.formatStalledDuration(item.elapsedMs))}</dd></div></dl></li>`;
      }).join('')}</ul>`
      : '<p class="real-stalled-empty">Nenhum chamado parado há mais de 24 horas nos cartões carregados.</p>';
    return `<section class="real-stalled-panel" aria-labelledby="real-stalled-title">
      <details class="real-stalled-disclosure"><summary class="real-stalled-toggle"><span class="real-stalled-heading">
        <span id="real-stalled-title" class="real-stalled-title" role="heading" aria-level="2">Chamados parados há mais de 24 horas</span><span class="real-stalled-count" role="status" aria-live="polite"><strong>${stalled.items.length}</strong> chamado(s)</span></span>
        <span class="real-disclosure-action"><span class="real-disclosure-expand">Expandir lista</span><span class="real-disclosure-collapse">Recolher lista</span><span class="real-disclosure-chevron" aria-hidden="true">›</span></span>
      </summary><div class="real-stalled-content">
      <p class="real-stalled-note">Todos os cartões carregados, sem os filtros do quadro ou dos gráficos. Não finalizados com updated_at anterior a agora menos 24 horas. Cálculo em UTC; datas exibidas em America/Sao_Paulo. Atualizado junto com os dados do quadro.</p>
      ${stalled.validNow ? list : '<p class="real-stalled-empty">Relógio indisponível; não foi possível calcular chamados parados.</p>'}
      ${stalled.invalidUpdatedAt ? `<p class="real-stalled-note">${stalled.invalidUpdatedAt} chamado(s) não finalizado(s) sem timestamp válido em updated_at: tempo parado não calculado.</p>` : ''}
      </div></details>
    </section>`;
  }

  function slaCallsHTML() {
    const unclassified = core.slaCalls(cards, Date.now()).unclassified;
    return slaPanelHTML('manutencao', 'SLA de Manutenção · prazo de 15 dias corridos', unclassified)
      + slaPanelHTML('implementacao', 'SLA de Locação · prazo de 48 horas corridas', unclassified);
  }

  function slaPanelHTML(type, title, unclassified) {
    const sla = core.slaCalls(cards.filter(card => core.normalizeServiceType(card.tipo) === type), Date.now());
    const typeLabel = core.SERVICE_TYPES[type];
    const list = sla.items.length
      ? `<ul class="real-stalled-list">${sla.items.map(item => `<li data-sla-overdue="${item.overdue}"><div class="real-stalled-identity"><strong>OS ${escapeHTML(text(item.numero_os))}</strong><span>${escapeHTML(text(item.cliente_nome, 'Cliente não informado'))}</span></div>
          <dl><div><dt>Etapa</dt><dd>${escapeHTML(core.STAGES[item.etapa] || 'Etapa não reconhecida')}</dd></div>
          <div><dt>Prazo final</dt><dd>${escapeHTML(formatDate(new Date(item.dueMs).toISOString()))}</dd></div>
          <div><dt>Situação</dt><dd class="real-sla-status">${item.overdue ? 'Vencido há' : 'Vence em'} ${escapeHTML(core.formatSlaDuration(item.remainingMs))}</dd></div></dl></li>`).join('')}</ul>`
      : '<p class="real-stalled-empty">Nenhuma OS aberta deste tipo.</p>';
    return `<section class="real-stalled-panel real-sla-panel" aria-labelledby="real-sla-title-${type}" data-sla-type="${type}" data-sla-alert="${sla.overdue > 0}">
      <details class="real-stalled-disclosure"><summary class="real-stalled-toggle"><span class="real-stalled-heading">
        <span id="real-sla-title-${type}" class="real-stalled-title" role="heading" aria-level="2">${title}</span><span class="real-stalled-count" role="status" aria-live="polite"><strong>${sla.overdue}</strong> fora do prazo</span></span>
        <span class="real-disclosure-action"><span class="real-disclosure-expand">Expandir lista</span><span class="real-disclosure-collapse">Recolher lista</span><span class="real-disclosure-chevron" aria-hidden="true">›</span></span>
      </summary><div class="real-stalled-content">
      <p class="real-stalled-note">Somente OS de ${typeLabel}. Prazo contado da abertura da OS até ela ser finalizada. ${sla.items.length - sla.overdue} OS dentro do prazo.${unclassified ? ` ${unclassified} OS em A classificar, sem SLA até o tipo ser escolhido.` : ''}</p>
      ${sla.validNow ? list : '<p class="real-stalled-empty">Relógio indisponível; não foi possível calcular o SLA.</p>'}
      ${sla.invalidCreatedAt ? `<p class="real-stalled-note">${sla.invalidCreatedAt} OS sem data de abertura válida: SLA não calculado.</p>` : ''}
      </div></details>
    </section>`;
  }

  function dashboardHTML() {
    const anchor = dashboardFilters.anchor || core.saoPauloDateKey(new Date());
    const metrics = core.dashboardMetrics(cards, {
      period: dashboardFilters.period,
      anchor,
      serviceType: dashboardFilters.serviceType
    });
    const startLabel = metrics.range?.startDate?.split('-').reverse().join('/') || '';
    const endLabel = metrics.range?.endDateExclusive?.split('-').reverse().join('/') || '';
    const hasDateWindow = Boolean(startLabel && endLabel);
    const periodText = hasDateWindow
      ? `Calendário de ${startLabel} (incl.) até ${endLabel} (excl.), fuso America/Sao_Paulo.`
      : dashboardFilters.period === 'all' ? 'Todo o histórico carregado, sem corte por data.' : 'Selecione uma data de referência válida para o período.';
    const olderOpen = metrics.olderOpen.length
      ? `<ul class="real-older-pending-list">${metrics.olderOpen.map(card => `<li><strong>OS ${escapeHTML(text(card.numero_os))}</strong>
          <span>${escapeHTML(core.STAGES[card.etapa] || 'Etapa não reconhecida')} · criada ${escapeHTML(formatDate(card.created_at))}</span></li>`).join('')}</ul>`
      : '<p class="real-dashboard-empty">Nenhuma OS aberta anterior ao período escolhido.</p>';
    const missingDates = metrics.withoutDate.length
      ? `<p class="real-dashboard-warning">${metrics.withoutDate.length} OS sem data válida de criação não entram nas métricas da janela selecionada.</p>`
      : '';
    const serviceTypes = [['all', 'Todos'], ...Object.entries(core.SERVICE_TYPES).map(([value, label]) => [value, label])];
    const chartStages = [...Object.entries(core.STAGES), ...(metrics.counts.desconhecida ? [['desconhecida', 'Não reconhecida']] : [])];
    const charts = `<div class="real-chart-panel"><p>Os dois gráficos usam o mesmo período e tipo de atendimento das contagens acima.</p><div class="real-donut-grid">
      ${donutChartHTML('real-donut-stage', 'Distribuição por etapa', chartStages.map(([key, label]) => [key, label, metrics.counts[key]]), metrics.total)}
      ${donutChartHTML('real-donut-service-type', 'Distribuição por tipo de atendimento', Object.entries(core.SERVICE_TYPES).map(([key, label]) => [key, label, metrics.serviceTypes[key]]), metrics.total)}
      </div></div>`;
    return `<section class="real-ops-dashboard" aria-labelledby="real-ops-dashboard-title">
      <div class="real-dashboard-heading"><div><span class="real-mode-label">Painel operacional · mesma base de OS</span>
        <h2 id="real-ops-dashboard-title">Dashboard conjunto</h2><p>${escapeHTML(periodText)} O recorte temporal usa a data de criação (created_at). As métricas consideram somente os cartões já carregados nesta sessão admin.</p></div></div>
      <div class="real-dashboard-controls" aria-label="Filtros do dashboard">
        <label>Tipo de atendimento<select id="real-dashboard-service-type">${serviceTypes.map(([value, label]) =>
          `<option value="${escapeHTML(value)}" ${dashboardFilters.serviceType === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('')}</select></label>
        <label>Período<select id="real-dashboard-period">
          <option value="all" ${dashboardFilters.period === 'all' ? 'selected' : ''}>Todo o histórico</option>
          <option value="week" ${dashboardFilters.period === 'week' ? 'selected' : ''}>Semana</option>
          <option value="month" ${dashboardFilters.period === 'month' ? 'selected' : ''}>Mês</option>
          <option value="year" ${dashboardFilters.period === 'year' ? 'selected' : ''}>Ano</option>
        </select></label>
        <label>Data de referência<input id="real-dashboard-anchor" type="date" value="${escapeHTML(anchor)}" ${dashboardFilters.period === 'all' ? 'disabled' : ''}></label>
      </div>
      <div class="real-dashboard-stats" aria-live="polite">
        <div class="real-dashboard-stat"><span>OS no período</span><strong>${metrics.total}</strong></div>
        <div class="real-dashboard-stat"><span>A fazer</span><strong>${metrics.counts.a_fazer}</strong></div>
        <div class="real-dashboard-stat"><span>Sendo feito</span><strong>${metrics.counts.sendo_feito}</strong></div>
        <div class="real-dashboard-stat"><span>Finalizado</span><strong>${metrics.counts.finalizado}</strong></div>
        ${metrics.counts.desconhecida ? `<div class="real-dashboard-stat is-warning"><span>Etapa não reconhecida</span><strong>${metrics.counts.desconhecida}</strong></div>` : ''}
      </div>
      ${charts}
      ${hasDateWindow ? `<section class="real-older-pending"><div><h3>Pendências abertas anteriores ao período</h3>
        <span>${metrics.olderOpen.length} OS em A fazer ou Sendo feito; fora da contagem do período.</span></div>${olderOpen}</section>` : ''}
      ${missingDates}</section>`;
  }

  function boardHTML() {
    const visible = filteredCards();
    const columns = Object.entries(core.STAGES).map(([stage, label]) => {
      const group = cardsByTechnicalPriorityAndRevenue(visible.filter(card => card.etapa === stage));
      return `<section class="real-column" data-drop-stage="${stage}" aria-label="${label}"><div class="real-column-head"><h3>${label}</h3><span class="real-column-count">${group.length}</span></div>
        <div class="real-column-stack">${group.length ? group.map(cardHTML).join('') : '<div class="real-empty-column">Nenhuma OS retornada nesta etapa.</div>'}</div></section>`;
    }).join('');
    const unknown = visible.filter(card => !Object.hasOwn(core.STAGES, card.etapa));
    const unknownNotice = unknown.length ? `<div class="real-message" data-tone="error" role="alert">${unknown.length} OS têm etapa fora do contrato; elas não serão alteradas automaticamente.</div>` : '';
    const unknownCards = unknown.length ? `<section class="real-column" aria-label="Etapa não reconhecida, somente leitura"><div class="real-column-head"><h3>Etapa não reconhecida · somente leitura</h3><span class="real-column-count">${unknown.length}</span></div><div class="real-column-stack">${unknown.map(cardHTML).join('')}</div></section>` : '';
    const invalidOptions = [['all', 'Todas'], ...Object.entries(core.PRIORITIES).map(([key, value]) => [key, value])];
    const priorityOptions = invalidOptions.map(([value, label]) => `<option value="${escapeHTML(value)}" ${priorityFilter === value ? 'selected' : ''}>${escapeHTML(label)}</option>`).join('');
    const totals = Object.entries(core.STAGES).map(([key, label]) => `<span class="real-stat"><strong>${visible.filter(card => card.etapa === key).length}</strong> ${label}</span>`).join('');
    const unrecognized = unknown.length ? `<span class="real-stat"><strong>${unknown.length}</strong> etapa não reconhecida</span>` : '';
    const unclassifiedCount = core.serviceTypeCounts(cards).a_classificar;
    const unclassifiedNotice = unclassifiedCount
      ? `<div class="real-message" data-tone="info" role="status"><strong>${unclassifiedCount} OS aguardam classificação humana.</strong> Estão em A classificar; nenhum tipo foi inferido.</div>`
      : '';
    return `${headerHTML('Ordem de Serviço', `${cards.length} cartão(ões) retornado(s) da tabela real · sessão ${escapeHTML(session?.user?.email || 'admin')}`, true)}
      ${safeMessageHTML()}
      ${stalledCallsHTML()}
      ${slaCallsHTML()}
      ${dashboardHTML()}
      ${window.BlendersCalendar?.render(cards) || ''}
      <div class="real-board-summary"><h2>Ordens de serviço</h2><span class="real-summary-count">${visible.length} visível(is) · apenas dados retornados do banco de dados</span></div>
      ${serviceTypeQueueHTML()}
      <p class="real-queue-context">${serviceTypeFilter === 'all' ? 'Visão conjunta · Manutenção e Locação identificadas em cada cartão' : `Fila selecionada · ${escapeHTML(core.SERVICE_TYPES[serviceTypeFilter] || 'A classificar')}`}</p>
      <div class="real-filter-row" aria-label="Filtros do quadro real">
        <input id="real-card-search" type="search" value="${escapeHTML(searchTerm)}" placeholder="Buscar OS, cliente, equipamento ou responsável" aria-label="Buscar cartões reais">
        <select id="real-stage-filter" aria-label="Filtrar por etapa"><option value="all" ${stageFilter === 'all' ? 'selected' : ''}>Todas as etapas</option>${Object.entries(core.STAGES).map(([value, label]) => `<option value="${value}" ${stageFilter === value ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <select id="real-priority-filter" aria-label="Filtrar por prioridade">${priorityOptions}</select>
      </div>
      ${customerRevenueNoticeHTML()}
      <div class="real-stats"><span class="real-stat"><strong>${visible.length}</strong> OS visíveis</span>${unrecognized}${`<div class="real-priority-legend" role="note"><span class="real-priority-legend-title">Cor do card = prioridade</span>${Object.entries(core.PRIORITIES).map(([v,l])=>`<span class="real-priority-legend-item" data-priority="${v}">${l}</span>`).join('')}</div>`}</div>
      ${unknownNotice}${unclassifiedNotice}<div class="real-kanban">${columns}${unknownCards}</div>
      <details class="real-system-info"><summary>Integração, classificação e segurança · OS reais</summary>${commonNoticeHTML()}
        <div class="real-panel-notice"><strong>Classificação de atendimento ativa.</strong> Admins podem escolher Manutenção ou Locação para uma OS existente; as alterações são auditadas pelo trigger do banco. OS sem tipo permanecem em A classificar. A coluna antiga de modalidade foi preservada para compatibilidade com integrações existentes.</div>
        <div class="real-panel-notice"><strong>Dados do card:</strong> administradores podem completar equipamento, série, marca, modelo, defeito, solução e observações operacionais. O trigger registra alterações no histórico. Número da OS, cliente, documento e cidade de origem permanecem como referência; cards já existentes não são modificados por esta atualização.</div></details>
      <div class="real-board-actions"><button class="button button-small button-outline" id="real-refresh" type="button">Atualizar quadro</button><a class="button button-small button-outline" href="/#/home">Voltar ao site</a></div>`;
  }

  // Guarda o que o usuário estava vendo (cards/seções abertos, rolagem, campo em foco) para o quadro não "pular" a cada render.
  function detailsKey(details) {
    const card = details.closest('[data-real-card]')?.dataset.realCard || '';
    return card + '|' + (details.className || '') + '|' + (details.querySelector(':scope > summary')?.textContent || '').trim().slice(0, 40);
  }
  function captureView(host) {
    if (!host.querySelector('.real-kanban, [data-real-card]')) return null;
    const open = new Map();
    host.querySelectorAll('details').forEach(details => open.set(detailsKey(details), details.open));
    const scrollers = [...host.querySelectorAll('.real-kanban, .real-column-stack')].map(el => [el.scrollLeft, el.scrollTop]);
    const active = document.activeElement;
    let focus = active && host.contains(active) && active.dataset?.realField
      ? { field: active.dataset.realField, id: active.dataset.requestId } : null;
    if (!focus && active && host.contains(active)) {
      const attr = ['data-reminder-text', 'data-reminder-at', 'data-reminder-toggle'].find(name => active.hasAttribute(name));
      if (attr) focus = { attr, id: active.getAttribute(attr), caret: typeof active.selectionStart === 'number' ? active.selectionStart : null };
    }
    return { open, scrollers, x: window.scrollX, y: window.scrollY, focus };
  }
  function restoreView(host, view) {
    if (!view) return;
    host.querySelectorAll('details').forEach(details => {
      const key = detailsKey(details);
      if (view.open.has(key)) details.open = view.open.get(key);
    });
    [...host.querySelectorAll('.real-kanban, .real-column-stack')].forEach((el, i) => {
      const pos = view.scrollers[i];
      if (pos) { el.scrollLeft = pos[0]; el.scrollTop = pos[1]; }
    });
    window.scrollTo(view.x, view.y);
    if (view.focus?.attr) {
      const el = [...host.querySelectorAll(`[${view.focus.attr}]`)].find(node => node.getAttribute(view.focus.attr) === view.focus.id);
      if (el && !el.disabled) {
        el.focus({ preventScroll: true });
        if (view.focus.caret !== null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(view.focus.caret, view.focus.caret); } catch {} }
      }
    } else if (view.focus) {
      const el = [...host.querySelectorAll('[data-real-field]')].find(node => node.dataset.realField === view.focus.field && node.dataset.requestId === view.focus.id);
      if (el && !el.disabled) el.focus({ preventScroll: true });
    }
  }

  function render() {
    if (!isRealRoute()) return;
    const host = document.getElementById('real-kanban-root');
    if (!host) return;
    if (['signedOut', 'denied', 'passwordRecovery'].includes(state)) window.BlendersCalendar?.disconnect?.();
    if (state === 'idle' || state === 'loadingSdk') {
      host.innerHTML = loadingHTML(state === 'loadingSdk' ? 'Carregando SDK e verificando sessão…' : 'Inicializando acesso…');
    } else if (state === 'signedOut') {
      host.innerHTML = loginHTML();
    } else if (state === 'passwordRecovery') {
      host.innerHTML = passwordRecoveryHTML();
    } else if (state === 'checkingRole') {
      host.innerHTML = loadingHTML('Validando sessão no banco de dados e perfil admin…');
    } else if (state === 'denied') {
      host.innerHTML = deniedHTML();
    } else if (state === 'loadingCards') {
      host.innerHTML = loadingHTML('Perfil admin confirmado. Carregando somente a tabela de OS reais…');
    } else if (state === 'loadError') {
      host.innerHTML = errorHTML();
    } else if (state === 'admin') {
      window.BlendersCalendar?.connect?.(client, authorizedUserId);
      const view = captureView(host);
      host.innerHTML = boardHTML();
      restoreView(host, view);
    } else {
      host.innerHTML = errorHTML();
    }
  }

  function loadSdk() {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      return Promise.resolve(window.supabase);
    }
    return new Promise((resolve, reject) => {
      const existing = document.getElementById('supabase-js-sdk-v2');
      const script = existing || document.createElement('script');
      const timeout = window.setTimeout(() => reject(new Error('Supabase SDK timeout')), 20000);
      script.onload = () => {
        window.clearTimeout(timeout);
        if (window.supabase && typeof window.supabase.createClient === 'function') resolve(window.supabase);
        else reject(new Error('Supabase SDK global unavailable'));
      };
      script.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Supabase SDK failed to load'));
      };
      if (!existing) {
        script.id = 'supabase-js-sdk-v2';
        script.src = SDK_URL;
        script.async = true;
        script.crossOrigin = 'anonymous';
        document.head.appendChild(script);
      }
    });
  }

  function invalidateAccess() {
    authRevision += 1;
    activeCardLoads += 1;
    invalidateWhatsAppStatus();
    authorizedUserId = null;
    cards = [];
    customerRevenueById = new Map();
    customerRevenueState = 'idle';
    profileChecks.clear();
    savingRequests.clear();
    activeDragRequestId = null;
    reminders = new Map();
    reminderState = 'idle';
    reminderDrafts.clear();
    reminderSaving.clear();
    reminderNotices.clear();
    reminderPopupShown.clear();
    closeReminderPopup();
  }

  function isCurrentAccess(revision, userId) {
    return authRevision === revision && isRealRoute() && session?.user?.id === userId;
  }

  function enterSignedOut(message = '') {
    loginRevision += 1;
    invalidateAccess();
    session = null;
    state = 'signedOut';
    feedback = message ? { tone: 'info', text: message } : null;
    render();
  }

  function handleAuthEvent(event, nextSession) {
    if (event === 'PASSWORD_RECOVERY' && nextSession) {
      passwordRecovery = true;
      invalidateAccess();
      session = nextSession;
      state = 'passwordRecovery';
      feedback = { tone: 'success', text: 'Link validado. Agora escolha uma nova senha para sua conta.' };
      render();
      return;
    }
    if (passwordRecovery && ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED'].includes(event)) {
      session = nextSession;
      state = 'passwordRecovery';
      render();
      return;
    }
    if (event === 'USER_UPDATED') passwordRecovery = false;
    if (!nextSession) {
      enterSignedOut(event === 'SIGNED_OUT' ? 'Sessão encerrada. Nenhum cartão está carregado.' : '');
      return;
    }
    if (['INITIAL_SESSION', 'SIGNED_IN', 'USER_UPDATED', 'TOKEN_REFRESHED'].includes(event)) {
      invalidateAccess();
      session = nextSession;
      state = 'checkingRole';
      feedback = null;
      render();
      // A callback do Auth não aguarda consultas Supabase dentro do próprio lock.
      const revision = authRevision;
      queueMicrotask(() => {
        if (isCurrentAccess(revision, nextSession.user?.id)) void verifyAdmin(nextSession);
      });
    }
  }

  async function initialize() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      state = 'loadingSdk';
      render();
      try {
        core = window.KanbanSupabaseCore;
        if (!core) throw new Error('Kanban core not loaded');
        const sdk = await loadSdk();
        client = sdk.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
          db: { schema: 'public' },
          auth: {
            autoRefreshToken: true,
            detectSessionInUrl: true,
            persistSession: true,
            storageKey: SESSION_STORAGE_KEY,
            storage: window.sessionStorage
          }
        });
        const { data: authEvents } = client.auth.onAuthStateChange(handleAuthEvent);
        if (authEvents?.subscription) window.addEventListener('beforeunload', () => authEvents.subscription.unsubscribe(), { once: true });
        const expectedAuthRevision = authRevision;
        const { data, error } = await client.auth.getSession();
        if (authRevision !== expectedAuthRevision || !isRealRoute()) return;
        if (error) {
          enterSignedOut('Não foi possível ler a sessão do banco de dados. Entre novamente; nenhum cartão foi consultado.');
          return;
        }
        session = data?.session || null;
        if (passwordRecovery && session) {
          state = 'passwordRecovery';
          render();
          return;
        }
        if (!session) {
          enterSignedOut();
          return;
        }
        state = 'checkingRole';
        feedback = null;
        render();
        await verifyAdmin(session);
      } catch {
        state = 'loadError';
        cards = [];
        feedback = { tone: 'error', text: 'Integração pendente: não foi possível carregar a SDK ou configurar o acesso ao banco de dados. O quadro permanece fechado.' };
        render();
      }
    })();
    return initPromise;
  }

  async function verifyAdmin(candidateSession) {
    const userId = candidateSession?.user?.id;
    if (!client || !core || !userId) {
      enterSignedOut('Sessão do banco de dados inválida. Entre novamente; nenhum cartão foi consultado.');
      return;
    }
    const revision = authRevision;
    const checkKey = `${revision}:${userId}`;
    if (profileChecks.has(checkKey)) return profileChecks.get(checkKey);

    const check = (async () => {
      state = 'checkingRole';
      cards = [];
      feedback = null;
      render();
      try {
        const { data: verified, error: authError } = await client.auth.getUser();
        if (!isCurrentAccess(revision, userId)) return;
        if (authError || verified?.user?.id !== userId) {
          authorizedUserId = null;
          cards = [];
          state = 'denied';
          feedback = { tone: 'error', text: 'A sessão não foi validada pelo banco de dados. Acesso negado; nenhum cartão foi consultado.' };
          render();
          return;
        }
        const { data: profile, error: profileError } = await client
          .from(core.PROFILE_TABLE)
          .select('role, client_slug')
          .eq('user_id', userId)
          .maybeSingle();
        if (!isCurrentAccess(revision, userId)) return;
        if (profileError) {
          authorizedUserId = null;
          cards = [];
          state = 'denied';
          feedback = { tone: 'error', text: 'Não foi possível validar o perfil de acesso. Acesso negado; nenhum cartão foi consultado. Verifique a política de leitura do próprio perfil.' };
          render();
          return;
        }
        if (!core.isAdminSession({ user: verified.user }, profile)) {
          authorizedUserId = null;
          cards = [];
          state = 'denied';
          feedback = { tone: 'error', text: 'Sem acesso ao painel Expert Blenders. Nenhum cartão foi consultado.' };
          render();
          return;
        }
        authorizedUserId = userId;
        state = 'admin';
        feedback = null;
        await loadCards();
      } catch {
        if (!isCurrentAccess(revision, userId)) return;
        authorizedUserId = null;
        cards = [];
        state = 'denied';
        feedback = { tone: 'error', text: 'Falha ao validar sessão/perfil. Acesso negado; nenhum cartão foi consultado.' };
        render();
      }
    })();
    profileChecks.set(checkKey, check);
    try {
      await check;
    } finally {
      if (profileChecks.get(checkKey) === check) profileChecks.delete(checkKey);
    }
  }

  function isPermissionError(error) {
    const code = String(error?.code || '');
    const message = String(error?.message || '').toLocaleLowerCase('pt-BR');
    return code === '42501' || code === 'PGRST301' || code === '401' || code === '403'
      || message.includes('permission') || message.includes('row-level security') || message.includes('rls');
  }

  function revenueCutoffDate() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).filter(part => part.type !== 'literal');
    const today = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
    const cutoffYear = today.year - 1;
    const cutoffMonthLength = new Date(Date.UTC(cutoffYear, today.month, 0)).getUTCDate();
    const cutoff = new Date(Date.UTC(cutoffYear, today.month - 1, Math.min(today.day, cutoffMonthLength)));
    return cutoff.toISOString().slice(0, 10);
  }

  function customerRevenueForCard(card) {
    const customerId = String(card?.cliente_id ?? '').trim();
    if (!customerId) return null;
    return customerRevenueById.get(customerId) || 0;
  }

  function customerRevenueTagHTML(card) {
    if (customerRevenueState === 'loading') {
      return '<span class="real-commercial-revenue-tag" data-tone="loading">Calculando receita…</span>';
    }
    if (customerRevenueState === 'error') {
      return '<span class="real-commercial-revenue-tag" data-tone="error">Vendas 12m indisponíveis</span>';
    }
    if (customerRevenueState !== 'ready') return '';
    const amount = customerRevenueForCard(card);
    if (amount === null) {
      return '<span class="real-commercial-revenue-tag" data-tone="unknown">Cliente sem vínculo</span>';
    }
    return amount > 0
      ? `<span class="real-commercial-revenue-tag" data-tone="recorded">Vendas 12m · ${escapeHTML(core.formatCurrency(amount))}</span>`
      : '<span class="real-commercial-revenue-tag" data-tone="zero">Sem venda elegível em 12m</span>';
  }

  function customerRevenueNoticeHTML() {
    if (customerRevenueState === 'loading') {
      return '<div class="real-panel-notice real-revenue-notice" role="status">Consultando vendas aprovadas ou faturadas dos últimos 12 meses. A prioridade técnica continua em primeiro lugar.</div>';
    }
    if (customerRevenueState === 'error') {
      return '<div class="real-panel-notice real-revenue-notice" data-tone="error" role="status">Não foi possível consultar as vendas. A ordem comercial foi desativada; o quadro mantém sua ordenação atual.</div>';
    }
    if (customerRevenueState === 'ready') {
      return '<div class="real-panel-notice real-revenue-notice" role="note">Desempate comercial: dentro de cada etapa, OS Urgentes, Altas, Médias e Baixas vêm nessa ordem; em cada prioridade, clientes com maior total vendido nos últimos 12 meses aparecem primeiro. Considera vendas Conta Azul do tipo venda aprovadas ou faturadas; exclui canceladas e vendas recorrentes/agendadas. Na mesma prioridade, cards sem vínculo ou sem venda elegível ficam após os clientes com vendas.</div>';
    }
    return '';
  }

  function cardsByTechnicalPriorityAndRevenue(rows) {
    if (customerRevenueState !== 'ready') return rows;
    return [...rows].sort((left, right) => {
      const leftPriority = Object.hasOwn(PRIORITY_ORDER_FOR_REVENUE_TIE_BREAK, left.prioridade)
        ? PRIORITY_ORDER_FOR_REVENUE_TIE_BREAK[left.prioridade] : 4;
      const rightPriority = Object.hasOwn(PRIORITY_ORDER_FOR_REVENUE_TIE_BREAK, right.prioridade)
        ? PRIORITY_ORDER_FOR_REVENUE_TIE_BREAK[right.prioridade] : 4;
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return (customerRevenueForCard(right) || 0) - (customerRevenueForCard(left) || 0);
    });
  }

  function isCurrentRevenueSnapshot(snapshot) {
    return snapshot.cardRevision === activeCardLoads
      && snapshot.routeRevision === routeRevision
      && isCurrentAccess(snapshot.authRevision, snapshot.userId)
      && authorizedUserId === snapshot.userId
      && state === 'admin';
  }

  async function loadCustomerRevenue(snapshot) {
    const totals = new Map();
    const cutoff = revenueCutoffDate();
    try {
      let offset = 0;
      while (true) {
        if (!isCurrentRevenueSnapshot(snapshot)) return;
        const { data, error } = await client
          .from(REVENUE_SALES_TABLE)
          .select('cliente_id,total')
          .gte('data_venda', cutoff)
          .eq('tipo', 'SALE')
          .in('situacao', REVENUE_SALES_STATUSES)
          .order('venda_id', { ascending: true })
          .range(offset, offset + REVENUE_SALES_PAGE_SIZE - 1);
        if (!isCurrentRevenueSnapshot(snapshot)) return;
        if (error) throw error;
        const rows = Array.isArray(data) ? data : [];
        for (const row of rows) {
          const customerId = String(row.cliente_id ?? '').trim();
          const amount = Number(row.total);
          if (!customerId || !Number.isFinite(amount)) continue;
          totals.set(customerId, Math.round(((totals.get(customerId) || 0) + amount) * 100) / 100);
        }
        if (rows.length < REVENUE_SALES_PAGE_SIZE) break;
        offset += REVENUE_SALES_PAGE_SIZE;
      }
      if (!isCurrentRevenueSnapshot(snapshot)) return;
      customerRevenueById = totals;
      customerRevenueState = 'ready';
      render();
    } catch {
      if (!isCurrentRevenueSnapshot(snapshot)) return;
      customerRevenueById = new Map();
      customerRevenueState = 'error';
      render();
    }
  }

  function isWhatsAppSnapshotCurrent(snapshot) {
    return Boolean(core?.canApplyWhatsAppResult(snapshot, {
      statusRevision: activeWhatsappLoads,
      cardRevision: activeCardLoads,
      routeRevision,
      sessionUserId: session?.user?.id,
      authorizedUserId,
      state,
      isRealRoute: isRealRoute()
    }));
  }

  async function loadWhatsAppStatuses(cardRows, snapshot) {
    const requestIds = [...new Set((Array.isArray(cardRows) ? cardRows : [])
      .map(card => String(card?.request_id ?? '').trim())
      .filter(Boolean))];
    if (!isWhatsAppSnapshotCurrent(snapshot)) return;
    if (!requestIds.length) {
      whatsappStatuses = new Map();
      whatsappStatusState = 'ready';
      render();
      return;
    }

    try {
      const rows = [];
      for (let offset = 0; offset < requestIds.length; offset += WHATSAPP_REQUEST_ID_BATCH_SIZE) {
        const batch = requestIds.slice(offset, offset + WHATSAPP_REQUEST_ID_BATCH_SIZE);
        const { data, error } = await client
          .from(WHATSAPP_STATUS_TABLE)
          .select(WHATSAPP_STATUS_COLUMNS)
          .in('instance_name', WHATSAPP_STATUS_INSTANCES)
          .in('request_id', batch);
        if (!isWhatsAppSnapshotCurrent(snapshot)) return;
        if (error) throw error;
        if (Array.isArray(data)) rows.push(...data);
      }
      if (!isWhatsAppSnapshotCurrent(snapshot)) return;
      whatsappStatuses = core.selectLatestWhatsAppStatuses(rows, requestIds, WHATSAPP_STATUS_INSTANCES);
      whatsappStatusState = 'ready';
      render();
    } catch {
      if (!isWhatsAppSnapshotCurrent(snapshot)) return;
      whatsappStatuses = new Map();
      whatsappStatusState = 'error';
      render();
    }
  }

  async function loadCards({ silent = false } = {}) {
    if (!client || !core || !session?.user?.id || authorizedUserId !== session.user.id || state !== 'admin') return;
    const revision = ++activeCardLoads;
    const currentAuthRevision = authRevision;
    const currentRouteRevision = routeRevision;
    if (!isRealRoute()) return;
      const currentUserId = session.user.id;
      const statusRevision = invalidateWhatsAppStatus('loading');
      // silent: relê do banco sem trocar o quadro pela tela de carregamento (mantém cards abertos e rolagem).
      if (!silent) {
        state = 'loadingCards';
        cards = [];
        customerRevenueById = new Map();
        customerRevenueState = 'idle';
        render();
      }
    try {
      const response = await client
        .from(core.CARD_TABLE)
        .select(core.CARD_OPERATIONAL_COLUMNS.join(','))
        .order('updated_at', { ascending: false });
      if (revision !== activeCardLoads || currentRouteRevision !== routeRevision || !isCurrentAccess(currentAuthRevision, currentUserId)) return;
      const { data, error } = response;
      if (revision !== activeCardLoads || currentRouteRevision !== routeRevision || !isCurrentAccess(currentAuthRevision, currentUserId)) return;
      if (!session?.user?.id || session.user.id !== authorizedUserId) {
        cards = [];
        state = 'signedOut';
        render();
        return;
      }
      if (error) {
        cards = [];
        state = 'loadError';
        feedback = isPermissionError(error)
          ? { tone: 'error', text: 'Sem permissão para ler as OS. O RLS da tabela deve permitir SELECT somente a sessão admin; nenhum cartão foi exibido.' }
          : { tone: 'error', text: `Falha ao carregar a tabela de OS (${escapeHTML(error.code ||'Banco de dados')}). Confira Data API, sessão e RLS.` };
        render();
        return;
      }
      cards = Array.isArray(data) ? data : [];
      state = 'admin';
      customerRevenueState = 'loading';
      render();
      void loadCustomerRevenue({
        cardRevision: revision,
        authRevision: currentAuthRevision,
        routeRevision: currentRouteRevision,
        userId: currentUserId
      });
      void loadWhatsAppStatuses(cards, {
        statusRevision,
        cardRevision: revision,
        routeRevision: currentRouteRevision,
        userId: currentUserId
      });
      void loadReminders({ authRevision: currentAuthRevision, userId: currentUserId });
    } catch {
      if (revision !== activeCardLoads || currentRouteRevision !== routeRevision || !isCurrentAccess(currentAuthRevision, currentUserId)) return;
      cards = [];
      state = 'loadError';
      feedback = { tone: 'error', text: 'Integração pendente: erro de rede ao consultar as OS. Nenhum registro substituto foi usado.' };
      render();
    }
  }

  async function updateCard(fieldControl) {
    return updateCardFields(fieldControl?.dataset.requestId, { [fieldControl?.dataset.realField]: fieldControl?.value });
  }

  async function updateCardFields(requestId, values) {
    if (!client || !core || state !== 'admin' || !session?.user?.id || authorizedUserId !== session.user.id || !isRealRoute()) return;
    const accessRevision = authRevision;
    const accessUserId = session.user.id;
    const updateRouteRevision = routeRevision;
    const currentUpdate = () => isCurrentAccess(accessRevision, accessUserId)
      && authorizedUserId === accessUserId && routeRevision === updateRouteRevision;
    const card = cards.find(row => String(row.request_id) === String(requestId));
    if (!card) {
      feedback = { tone: 'error', text: 'A OS não está mais no quadro carregado. Atualize e tente novamente.' };
      render();
      return;
    }
    if (savingRequests.has(requestId)) return;
    let payload = {};
    let target;
    try {
      for (const [field, value] of Object.entries(values || {})) {
        Object.assign(payload, core.buildUpdatePayload(field, value));
      }
      if (!Object.keys(payload).length) return;
      target = core.buildCardTarget(card);
      if (typeof card.updated_at !== 'string' || !Number.isFinite(Date.parse(card.updated_at))) throw new Error('Sem versão confirmada');
      if (Object.entries(payload).every(([field, value]) => Object.is(card[field] ?? null, value))) return;
    } catch {
      feedback = { tone: 'error', text: 'Alteração recusada: campo, valor ou identificador fora da allowlist.' };
      render();
      return;
    }

    savingRequests.add(requestId);
    feedback = { tone: 'info', text: 'Salvando os dados de endereço autorizados…' };
    const feedbackNode = document.querySelector('#real-kanban-root .real-message');
    if (feedbackNode) {
      feedbackNode.dataset.tone = 'info';
      feedbackNode.textContent = feedback.text;
    }
    render();
    try {
      const { data, error } = await client
        .from(core.CARD_TABLE)
        .update(payload)
        .eq('request_id', target.request_id)
        .eq('numero_os', target.numero_os)
        .eq('updated_at', card.updated_at)
        .select(UPDATE_RETURN_COLUMNS)
        .maybeSingle();
      if (!currentUpdate()) return;
      if (error) {
        feedback = isPermissionError(error)
          ? { tone: 'error', text: 'Sem permissão para atualizar esse campo. Nenhuma policy/grant foi contornada; confirme a autorização da coluna e o perfil admin no banco.' }
          : { tone: 'error', text: `Falha ao salvar (${escapeHTML(error.code ||'Banco de dados')}). Nenhum outro campo foi enviado.` };
        savingRequests.delete(requestId);
        render();
        await reloadConfirmedCardsAfterUpdateFailure();
        return;
      }
      if (!data || String(data.request_id) !== String(target.request_id) || String(data.numero_os) !== String(target.numero_os)) {
        feedback = { tone: 'error', text: 'Não houve confirmação da atualização. A OS pode ter mudado por outro operador ou o acesso foi recusado. Recarregue o estado confirmado antes de tentar novamente.' };
        savingRequests.delete(requestId);
        render();
        await reloadConfirmedCardsAfterUpdateFailure();
        return;
      }
      feedback = { tone: 'success', text: 'Atualização confirmada pelo banco de dados. O histórico será relido do trigger do banco.' };
      savingRequests.delete(requestId);
      state = 'admin';
      cards = cards.map(row => String(row.request_id) === String(requestId) ? { ...row, ...data } : row);
      render();
      await loadCards({ silent: true });
    } catch {
      if (!currentUpdate()) return;
      savingRequests.delete(requestId);
      feedback = { tone: 'error', text: 'Erro de rede ao atualizar a OS. Nenhuma mudança foi confirmada; recarregando o estado do banco de dados.' };
      render();
      await reloadConfirmedCardsAfterUpdateFailure();
    }
  }

  document.addEventListener('expertblenders:cep-autofilled', event => {
    const card = event.target.closest('[data-real-card]');
    if (!card || !isRealRoute()) return;
    void updateCardFields(card.dataset.realCard, event.detail?.fields);
  });

  async function reloadConfirmedCardsAfterUpdateFailure() {
    if (!isRealRoute() || state !== 'admin' || !session?.user?.id || authorizedUserId !== session.user.id) return;
    await loadCards();
  }

  function moveCardToStage(requestId, targetStage) {
    if (!client || !core || state !== 'admin' || !session?.user?.id || authorizedUserId !== session.user.id) return;
    const card = cards.find(row => String(row.request_id) === String(requestId));
    if (!card || card.etapa === targetStage) return;
    if (!core.canMoveCardToStage(card, targetStage)) {
      feedback = { tone: 'error', text: 'Movimentação recusada: etapa, request_id ou número da OS fora do contrato.' };
      render();
      return;
    }
    void updateCard({
      dataset: { requestId: String(card.request_id), realField: 'etapa' },
      value: targetStage
    });
  }

  function clearDragIndicators() {
    document.querySelectorAll('.real-column.is-drag-over').forEach(column => column.classList.remove('is-drag-over'));
    document.querySelectorAll('.real-card.is-dragging').forEach(card => card.classList.remove('is-dragging'));
  }

  function onDragStart(event) {
    if (event.target?.closest?.('input,select,textarea,a') && !event.target?.closest?.('.real-drag-handle')) return;
    const handle = event.target?.closest?.('[data-drag-request-id]');
    if (!handle) return;
    const requestId = handle.dataset.dragRequestId;
    const card = cards.find(row => String(row.request_id) === String(requestId));
    if (!event.dataTransfer || state !== 'admin' || !session?.user?.id || authorizedUserId !== session.user.id
      || !card || !core.STAGES[card.etapa] || savingRequests.has(requestId)) {
      event.preventDefault();
      return;
    }
    try {
      core.buildCardTarget(card);
    } catch {
      event.preventDefault();
      return;
    }
    activeDragRequestId = String(card.request_id);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', activeDragRequestId);
    handle.closest('.real-card')?.classList.add('is-dragging');
  }

  function onDragOver(event) {
    if (!activeDragRequestId || state !== 'admin') return;
    const column = event.target?.closest?.('.real-column[data-drop-stage]');
    if (!column) return;
    const card = cards.find(row => String(row.request_id) === activeDragRequestId);
    if (!card || !core.canMoveCardToStage(card, column.dataset.dropStage)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    column.classList.add('is-drag-over');
  }

  function onDragLeave(event) {
    const column = event.target?.closest?.('.real-column[data-drop-stage]');
    if (column && (!event.relatedTarget || !column.contains(event.relatedTarget))) column.classList.remove('is-drag-over');
  }

  function onDrop(event) {
    const column = event.target?.closest?.('.real-column[data-drop-stage]');
    if (!column || !activeDragRequestId) return;
    event.preventDefault();
    const requestId = activeDragRequestId;
    const transferredId = event.dataTransfer?.getData('text/plain');
    activeDragRequestId = null;
    clearDragIndicators();
    if (transferredId && transferredId !== requestId) return;
    moveCardToStage(requestId, column.dataset.dropStage);
  }

  function onDragEnd() {
    activeDragRequestId = null;
    clearDragIndicators();
  }

  async function login(form) {
    if (!client || !isRealRoute()) return;
    const attempt = ++loginRevision;
    const currentRoute = routeRevision;
    const formData = new FormData(form);
    const email = String(formData.get('email') || '').trim();
    const password = String(formData.get('password') || '');
    const button = document.getElementById('real-login-submit');
    if (button) button.disabled = true;
    feedback = { tone: 'info', text: 'Validando credenciais no banco de dados…' };
    render();
    try {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (attempt !== loginRevision || currentRoute !== routeRevision || !isRealRoute()) return;
      const passwordField = document.getElementById('real-login-password');
      if (passwordField) passwordField.value = '';
      if (error || !data?.session) {
        invalidateWhatsAppStatus();
        session = null;
        cards = [];
        state = 'signedOut';
        feedback = { tone: 'error', text: 'Não foi possível entrar. Confira email, senha e a configuração do banco de dados.' };
        render();
        return;
      }
      session = data.session;
      state = 'checkingRole';
      feedback = null;
      render();
      await verifyAdmin(data.session);
    } catch {
      if (attempt !== loginRevision || currentRoute !== routeRevision || !isRealRoute()) return;
      const passwordField = document.getElementById('real-login-password');
      if (passwordField) passwordField.value = '';
      state = 'signedOut';
      feedback = { tone: 'error', text: 'Falha de rede durante o login. Nenhum cartão foi consultado.' };
      render();
    }
  }

  async function requestPasswordRecovery(form, emailOverride) {
    if (!client || !isRealRoute()) return;
    const email = String(emailOverride ?? new FormData(form).get('email') ?? '').trim();
    const button = document.getElementById(form ? 'real-recovery-submit' : 'real-forgot-password');
    if (button) button.disabled = true;
    feedback = { tone: 'info', text: 'Solicitando o envio do link seguro…' };
    render();
    try {
      const redirectTo = new URL('/admin/real/', window.location.origin).href;
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
      state = 'signedOut';
      feedback = error
        ? { tone: 'error', text: 'Não foi possível enviar o link agora. Confira o email ou tente novamente mais tarde.' }
        : { tone: 'success', text: 'Se esse email estiver cadastrado, enviaremos um link para criar ou redefinir a senha. Confira a caixa de entrada e o spam.' };
      render();
    } catch {
      state = 'signedOut';
      feedback = { tone: 'error', text: 'Falha de conexão ao solicitar o link. Tente novamente mais tarde.' };
      render();
    }
  }

  async function updatePassword(form) {
    if (!client || !session || !isRealRoute()) return;
    const values = new FormData(form);
    const password = String(values.get('password') || '');
    const confirmPassword = String(values.get('confirmPassword') || '');
    if (password.length < 10) {
      feedback = { tone: 'error', text: 'A senha precisa ter pelo menos 10 caracteres.' };
      render();
      return;
    }
    if (password !== confirmPassword) {
      feedback = { tone: 'error', text: 'As senhas não coincidem. Confira os dois campos.' };
      render();
      return;
    }
    const button = document.getElementById('real-password-update-submit');
    if (button) button.disabled = true;
    feedback = { tone: 'info', text: 'Salvando sua nova senha no banco de dados…' };
    render();
    try {
      const { data, error } = await client.auth.updateUser({ password });
      if (error) {
        state = 'passwordRecovery';
        feedback = { tone: 'error', text: 'Não foi possível salvar a senha. O link pode ter expirado; solicite um novo link.' };
        render();
        return;
      }
      passwordRecovery = false;
      session = data?.user ? { ...session, user: data.user } : session;
      state = 'checkingRole';
      feedback = { tone: 'success', text: 'Senha definida. Validando seu acesso administrativo…' };
      render();
      await verifyAdmin(session);
    } catch {
      state = 'passwordRecovery';
      feedback = { tone: 'error', text: 'Falha de conexão ao salvar a senha. Tente novamente ou solicite um novo link.' };
      render();
    }
  }

  async function logout() {
    if (!client) { enterSignedOut(); return; }
    enterSignedOut('Sessão encerrada localmente. Nenhum cartão está carregado.');
    try { window.sessionStorage?.removeItem(SESSION_STORAGE_KEY); } catch { /* A UI já está fechada. */ }
    const revision = authRevision;
    try {
      const { error } = await client.auth.signOut();
      if (error && state === 'signedOut' && authRevision === revision) {
        feedback = { tone: 'error', text: 'Painel fechado localmente. A revogação remota da sessão falhou; entre novamente somente após verificar a conexão.' };
        render();
      }
    } catch {
      if (state !== 'signedOut' || authRevision !== revision) return;
      feedback = { tone: 'error', text: 'Painel fechado localmente; falha de rede ao revogar a sessão remota.' };
      render();
    }
  }

  function renderAfterSearch(input) {
    const start = input.selectionStart;
    const end = input.selectionEnd;
    searchTerm = input.value;
    render();
    const restored = document.getElementById('real-card-search');
    if (restored) {
      restored.focus({ preventScroll: true });
      if (typeof start === 'number' && restored.setSelectionRange) restored.setSelectionRange(start, end);
    }
  }

  function onInput(event) {
    const reminderField = event.target?.closest?.('[data-reminder-text], [data-reminder-at]');
    if (reminderField) {
      const requestId = reminderField.dataset.reminderText ?? reminderField.dataset.reminderAt;
      const draft = { ...reminderDraft(requestId) };
      if (reminderField.dataset.reminderText !== undefined) draft.texto = reminderField.value;
      else draft.at = reminderField.value;
      reminderDrafts.set(requestId, draft);
      reminderNotices.delete(requestId);
      return;
    }
    if (event.target?.id === 'real-card-search' && state === 'admin') renderAfterSearch(event.target);
  }

  function onChange(event) {
    const target = event.target;
    if (target?.matches('[data-real-field="cliente_cep"]')) return;
    if (target?.id === 'real-dashboard-service-type') {
      dashboardFilters.serviceType = target.value;
      render();
      return;
    }
    if (target?.id === 'real-dashboard-period') {
      dashboardFilters.period = target.value;
      render();
      return;
    }
    if (target?.id === 'real-dashboard-anchor') {
      // Enquanto o ano está sendo digitado (0002, 0020…) não redesenha, senão a digitação se perde.
      if (!target.value || !dateYearOk(target.value)) return;
      dashboardFilters.anchor = target.value;
      render();
      return;
    }
    if (target?.id === 'real-stage-filter') {
      stageFilter = target.value;
      render();
      return;
    }
    if (target?.id === 'real-priority-filter') {
      priorityFilter = target.value;
      render();
      return;
    }
    if (target?.matches('input[type="date"][data-real-field]')) {
      // Datas digitadas à mão: o navegador dispara "change" a cada dígito do ano.
      // Só salva ao sair do campo (ou Enter), para não redesenhar no meio da digitação.
      if (document.activeElement === target) { target.dataset.pendingDate = '1'; return; }
      void saveDateField(target);
      return;
    }
    if (target?.matches('[data-real-field]')) void updateCard(target);
  }

  function dateYearOk(value) {
    if (value === '') return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const year = Number(value.slice(0, 4));
    return year >= 2000 && year <= 2100;
  }

  function saveDateField(target) {
    delete target.dataset.pendingDate;
    if (target.value === target.defaultValue) return;
    if (!dateYearOk(target.value)) {
      target.value = target.defaultValue;
      feedback = { tone: 'error', text: 'Data não salva: o ano precisa ter 4 dígitos, entre 2000 e 2100 (ex.: 20/12/2026).' };
      render();
      return;
    }
    return updateCard(target);
  }

  function onDateFocusOut(event) {
    const target = event.target;
    if (target?.matches?.('input[type="date"][data-real-field]') && target.dataset.pendingDate) void saveDateField(target);
  }

  function onDateKeydown(event) {
    if (event.key === 'Enter' && event.target?.matches?.('input[type="date"][data-real-field]')) { event.preventDefault(); event.target.blur(); }
  }

  function onSubmit(event) {
    const form = event.target;
    if (!['real-admin-login', 'real-admin-recovery', 'real-admin-password-update'].includes(form?.id)) return;
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (form.id === 'real-admin-login') void login(form);
    else if (form.id === 'real-admin-recovery') void requestPasswordRecovery(form);
    else void updatePassword(form);
  }

  async function onClick(event) {
    if (event.target.closest('#real-forgot-password')) {
      const email = String(document.getElementById('real-login-email')?.value || '').trim();
      lastLoginEmail = email;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        feedback = { tone: 'error', text: 'Digite seu email no campo acima e clique de novo em "Esqueci minha senha".' };
        render();
        document.getElementById('real-login-email')?.focus();
        return;
      }
      void requestPasswordRecovery(null, email);
      return;
    }
    const reminderToggle = event.target.closest('[data-reminder-toggle]');
    if (reminderToggle) {
      toggleReminder(reminderToggle.dataset.reminderToggle);
      return;
    }
    const reminderPopupButton = event.target.closest('[data-reminder-popup]');
    if (reminderPopupButton) {
      void onReminderPopupAction(reminderPopupButton.dataset.reminderPopup);
      return;
    }
    const contractCloseButton = event.target.closest('[data-close-contract-os]');
    if (contractCloseButton) {
      const card = cards.find(row => String(row.request_id) === contractCloseButton.dataset.closeContractOs);
      if (card && authorizedUserId && !savingRequests.has(String(card.request_id))) window.ExpertBlendersContractClosing?.({
        card,
        getToken: async () => (await client.auth.getSession()).data?.session?.access_token || '',
        getStatus: async () => (await client.from(core.CARD_TABLE).select('encerramento_status,encerramento_mensagem').eq('request_id', card.request_id).single()).data,
        onFinished: () => loadCards({ silent: true })
      });
      return;
    }
    const closeButton = event.target.closest('[data-close-os]');
    if (closeButton) {
      const card = cards.find(row => String(row.request_id) === closeButton.dataset.closeOs);
      if (card && authorizedUserId && !savingRequests.has(String(card.request_id))) window.ExpertBlendersClosing?.({
        card, core,
        getToken: async () => (await client.auth.getSession()).data?.session?.access_token || '',
        onFinished: () => loadCards({ silent: true })
      });
      return;
    }
    const approvalButton=event.target.closest("[data-approval-kanban]");
    if(approvalButton){const card=cards.find(row=>String(row.request_id)===approvalButton.dataset.approvalKanban);if(authorizedUserId&&card){const {data,error}=await client.from(core.CARD_TABLE).select('whatsapp_number,email,contact_name').eq('request_id',card.request_id).eq('numero_os',card.numero_os).single();if(error){window.alert('Não foi possível carregar o contato do cliente. Atualize o quadro e tente novamente.');return;}window.ExpertBlendersApproval?.({...card,...data});}return;}
    const printButton=event.target.closest("[data-print-kanban]");
    if(printButton){const card=cards.find(row=>String(row.request_id)===printButton.dataset.printKanban);if(authorizedUserId&&card){const {data,error}=await client.from(core.CARD_TABLE).select('cliente_documento,whatsapp_number,email').eq('request_id',card.request_id).eq('numero_os',card.numero_os).single();if(error){window.alert('Não foi possível carregar os dados para impressão. Atualize o quadro e tente novamente.');return;}window.ExpertBlendersPrint?.({...card,...data});}return;}
    const serviceTypeButton = event.target.closest('[data-real-service-type-filter]');
    if (serviceTypeButton) {
      serviceTypeFilter = serviceTypeButton.dataset.realServiceTypeFilter;
      render();
      return;
    }
    if (event.target.closest('#real-logout')) {
      void logout();
      return;
    }
    if (event.target.closest('#real-refresh')) {
      feedback = null;
      if (authorizedUserId && session?.user?.id === authorizedUserId) {
        state = 'admin';
        void loadCards();
      } else if (session) {
        void verifyAdmin(session);
      }
    }
  }

  function routeChanged() {
    const active = isRealRoute();
    setEnvironmentRibbon(active);
    if (!active) {
      routeRevision += 1;
      loginRevision += 1;
      invalidateAccess();
      state = session ? 'checkingRole' : 'signedOut';
      clearDragIndicators();
      return;
    }
    render();
    if (!initPromise) {
      void initialize();
      return;
    }
    if (state === 'admin' && authorizedUserId && session?.user?.id === authorizedUserId) {
      void loadCards();
    } else if (session?.user?.id && client && core) {
      void verifyAdmin(session);
    } else if (state === 'loadError' && !client) {
      initPromise = null;
      state = 'idle';
      void initialize();
    }
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.getElementById('real-reminder-popup')) void onReminderPopupAction('close');
  });
  setInterval(checkDueReminders, REMINDER_CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDueReminders(); });
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('focusout', onDateFocusOut);
  document.addEventListener('keydown', onDateKeydown);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('click', onClick);
  document.addEventListener('dragstart', onDragStart);
  document.addEventListener('dragover', onDragOver);
  document.addEventListener('dragleave', onDragLeave);
  document.addEventListener('drop', onDrop);
  document.addEventListener('dragend', onDragEnd);
  window.addEventListener('hashchange', routeChanged);
  // Espera o app.js montar a página (DOMContentLoaded); com a SDK em cache, o painel ficava
  // pronto antes e a tela travava em "Inicializando acesso protegido".
  if (document.readyState !== 'complete') {
    document.addEventListener('DOMContentLoaded', routeChanged, { once: true });
  } else {
    routeChanged();
  }
})();
