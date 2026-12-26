(function exposeKanbanCore(root, factory) {
  const api = factory();
  root.KanbanSupabaseCore = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function createKanbanCore() {
  const cardColumns = Object.freeze([
    'request_id',
    'numero_os',
    'whatsapp_number',
    'cliente_nome',
    'cliente_documento',
    'equipamento',
    'serie',
    'marca',
    'modelo',
    'defeito',
    'etapa',
    'prioridade',
    'responsavel',
    'historico',
    'created_at',
    'updated_at'
  ]);

  const typeColumn = 'tipo';
  const cardColumnsWithType = Object.freeze([...cardColumns, typeColumn]);
  const solutionColumn = 'solucao_tecnico';
  const newOrderColumns = Object.freeze([
    'cliente_cidade', 'cliente_estado', 'modalidade_cliente', 'observacoes_operacionais', 'logistica', 'cliente_endereco', 'cliente_cep', 'cliente_id', 'data_prevista_retirada', 'data_prevista_entrega', 'data_prevista_implementacao', 'status_orcamento', 'valor_orcamento', 'forma_pagamento', 'parcelas', 'venda_status', 'venda_numero', 'venda_mensagem', 'venda_em', 'encerramento_status', 'encerramento_mensagem', 'encerramento_em'
  ]);
  const cardColumnsWithSolution = Object.freeze([...cardColumnsWithType, solutionColumn, ...newOrderColumns]);
  const operationalColumns = Object.freeze(cardColumnsWithSolution.filter(column =>
    column !== 'whatsapp_number' && column !== 'cliente_documento'));
  const serviceTypes = Object.freeze({
    manutencao: 'Manutenção',
    implementacao: 'Locação', // valor antigo no banco; o nome mostrado mudou em 22/12/2026
    a_classificar: 'A classificar'
  });
  const logistics = Object.freeze({ a_retirar: 'A Retirar', a_entregar: 'A Entregar', manutencao_no_local: 'Manutenção no local' });
  const saoPauloTimeZone = 'America/Sao_Paulo';

  const stages = Object.freeze({
    a_fazer: 'A fazer',
    sendo_feito: 'Sendo feito',
    finalizado: 'Finalizado'
  });

  const priorities = Object.freeze({
    baixa: 'Baixa',
    media: 'Média',
    alta: 'Alta',
    urgente: 'Urgente'
  });

  const whatsappStates = Object.freeze({
    falha: Object.freeze({ label: 'Falha', tone: 'falha' }),
    pendente: Object.freeze({ label: 'Pendente', tone: 'pendente' }),
    enviado: Object.freeze({ label: 'Enviado', tone: 'enviado' }),
    entregue: Object.freeze({ label: 'Entregue', tone: 'entregue' }),
    lido: Object.freeze({ label: 'Lido', tone: 'lido' }),
    reproduzido: Object.freeze({ label: 'Reproduzido', tone: 'reproduzido' })
  });

  const historyActions = Object.freeze({ atualizado: 'Atualização da OS' });
  const budgetStatuses = Object.freeze({
    aguardando_orcamento: 'Aguardando Orçamento',
    aguardando_aprovacao: 'Aguardando Aprovação',
    aprovado: 'Aprovado',
    rejeitado: 'Rejeitado'
  });
  const historyFields = Object.freeze({
    etapa: 'Etapa',
    prioridade: 'Prioridade',
    responsavel: 'Responsável',
    tipo_atendimento: 'Classificação anterior (legado)',
    tipo: 'Tipo de atendimento', data_prevista_retirada: 'Previsão de retirada', data_prevista_entrega: 'Previsão de entrega', data_prevista_implementacao: 'Previsão de implementação',
    logistica: 'Logística',
    cliente_endereco: 'Endereço do cliente', cliente_cep: 'CEP do cliente', cliente_cidade: 'Cidade do cliente', cliente_estado: 'UF do cliente',
    solucao_tecnico: 'Solução do técnico',
    equipamento: 'Equipamento',
    serie: 'Número de série',
    marca: 'Marca',
    modelo: 'Modelo',
    defeito: 'Defeito informado',
    modalidade_cliente: 'Modalidade do chamado',
    observacoes_operacionais: 'Observações operacionais',
    status_orcamento: 'Orçamento',
    valor_orcamento: 'Valor do orçamento',
    forma_pagamento: 'Forma de pagamento',
    parcelas: 'Parcelas',
    venda_status: 'Venda no Conta Azul',
    encerramento_status: 'Encerramento na Conta Azul',
    venda_numero: 'Número da venda'
  });

  const clientModalities = Object.freeze({
    a_classificar: 'A confirmar',
    avulso: 'Avulso',
    contrato_ativo: 'Contrato ativo'
  });
  const paymentMethods = Object.freeze({ pix: 'Pix', dinheiro: 'Dinheiro', boleto: 'Boleto', cartao_credito: 'Cartão de crédito', cartao_debito: 'Cartão de débito' });
  const maxInstallments = 12;
  const contractCloseStatuses = Object.freeze({ processando: 'Robô encerrando a OS na Conta Azul', concluida: 'OS concluída na Conta Azul', erro: 'OS não encerrada pelo robô' });
  const saleStatuses = Object.freeze({ processando: 'Criando venda', criada: 'Venda criada', erro: 'Venda não criada', revisar: 'Conferir no Conta Azul' });
  const legacyAttendanceTypes = Object.freeze({balcao:'Loja',externo:'Locação'});

  function formatCurrency(value) {
    if (value === null || value === undefined || value === '') return 'Não informado';
    const amount = Number(value);
    return Number.isFinite(amount) ? new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(amount) : 'Valor não reconhecido';
  }

  function historyValue(field, value, present) {
    if (!present) return 'Valor indisponível';
    if (value === null) return field === 'responsavel' ? 'Sem responsável' : 'Não informado';
    if (typeof value !== 'string' && typeof value !== 'number') return 'Valor indisponível';
    const normalized = String(value).trim();
    if (!normalized) return field === 'responsavel' ? 'Sem responsável' : 'Não informado';
    if (field === 'etapa') return stages[normalized] || 'Valor não reconhecido';
    if (field === 'prioridade') return priorities[normalized] || 'Valor não reconhecido';
    if (field === 'tipo') return serviceTypes[normalized] || 'Não informado';
    if (field.startsWith('data_prevista_') && /^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized.split('-').reverse().join('/');
    if (field === 'logistica') return logistics[normalized] || 'Não informado';
    if (field === 'tipo_atendimento') return legacyAttendanceTypes[normalized] || 'Valor não reconhecido';
    if (field === 'modalidade_cliente') return clientModalities[normalized] || 'Valor não reconhecido';
    if (field === 'status_orcamento') return budgetStatuses[normalized] || 'Não informado';
    if (field === 'valor_orcamento') return formatCurrency(normalized);
    if (field === 'forma_pagamento') return paymentMethods[normalized] || 'Valor não reconhecido';
    if (field === 'encerramento_status') return contractCloseStatuses[normalized] || 'Valor não reconhecido';
    if (field === 'venda_status') return saleStatuses[normalized] || 'Valor não reconhecido';
    if (field === 'parcelas') return /^\d+$/.test(normalized) ? `${normalized}x` : 'Valor não reconhecido';
    return normalized;
  }

  function normalizeHistory(value) {
    if (!Array.isArray(value)) return [];
    return value.map(rawEvent => {
      const event = rawEvent && typeof rawEvent === 'object' && !Array.isArray(rawEvent) ? rawEvent : {};
      const actionKey = typeof event.acao === 'string' ? event.acao : '';
      const action = Object.prototype.hasOwnProperty.call(historyActions, actionKey)
        ? historyActions[actionKey]
        : 'Evento registrado';
      const timestampValue = typeof event.em === 'string' ? event.em : '';
      const timestamp = timestampValue && Number.isFinite(Date.parse(timestampValue)) ? timestampValue : null;
      const alterations = event.alteracoes && typeof event.alteracoes === 'object' && !Array.isArray(event.alteracoes)
        ? event.alteracoes
        : {};
      const changes = [];
      for (const [field, label] of Object.entries(historyFields)) {
        const change = alterations[field];
        if (!change || typeof change !== 'object' || Array.isArray(change)) continue;
        const hasBefore = Object.prototype.hasOwnProperty.call(change, 'de');
        const hasAfter = Object.prototype.hasOwnProperty.call(change, 'para');
        if (!hasBefore && !hasAfter) continue;
        changes.push({
          field,
          label,
          before: historyValue(field, change.de, hasBefore),
          after: historyValue(field, change.para, hasAfter)
        });
      }
      return Object.freeze({ action, timestamp, changes: Object.freeze(changes) });
    });
  }

  function formatHistoryTimestamp(value) {
    if (typeof value !== 'string' || !value.trim()) return 'Data e hora não informadas';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Data e hora não informadas';
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short'
      }).format(date);
    } catch {
      return 'Data e hora não informadas';
    }
  }

  function formatWhatsAppObservedAt(value) {
    if (typeof value !== 'string' || !value.trim()) return 'Horário não informado';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Horário não informado';
    try {
      return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short'
      }).format(date);
    } catch {
      return 'Horário não informado';
    }
  }

  function validTimestamp(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : null;
  }

  function selectLatestWhatsAppStatuses(rows, requestIds, expectedInstances) {
    const requestedIds = [...new Set((Array.isArray(requestIds) ? requestIds : [])
      .filter(value => typeof value === 'string')
      .map(value => value.trim())
      .filter(Boolean))];
    const allowedIds = new Set(requestedIds);
    const grouped = new Map();

    for (const row of Array.isArray(rows) ? rows : []) {
      if (!row || typeof row !== 'object' || Array.isArray(row)
        || ![].concat(expectedInstances).includes(row.instance_name)
        || typeof row.message_id !== 'string' || !row.message_id.trim()
        || typeof row.request_id !== 'string' || !row.request_id.trim()) continue;
      const requestId = row.request_id.trim();
      if (!allowedIds.has(requestId)) continue;
      if (!grouped.has(requestId)) grouped.set(requestId, []);
      grouped.get(requestId).push(row);
    }

    const selected = new Map();
    for (const requestId of requestedIds) {
      const attempts = grouped.get(requestId) || [];
      if (!attempts.length) {
        selected.set(requestId, Object.freeze({ kind: 'none' }));
        continue;
      }

      const timestamped = attempts.map(row => ({ row, registeredTime: validTimestamp(row.registered_at) }));
      const hasUnorderedAttempt = timestamped.some(attempt => attempt.registeredTime === null);
      const knownTimes = timestamped.filter(attempt => attempt.registeredTime !== null);
      let chosen = null;
      let ambiguous = false;

      if (knownTimes.length === 0 && attempts.length === 1) {
        chosen = attempts[0];
      } else if (hasUnorderedAttempt && knownTimes.length > 0) {
        ambiguous = true;
      } else if (knownTimes.length > 0) {
        const mostRecent = Math.max(...knownTimes.map(attempt => attempt.registeredTime));
        const latest = knownTimes.filter(attempt => attempt.registeredTime === mostRecent);
        if (latest.length === 1) chosen = latest[0].row;
        else ambiguous = true;
      } else {
        ambiguous = true;
      }

      if (ambiguous || !chosen) {
        selected.set(requestId, Object.freeze({ kind: 'ambiguous' }));
        continue;
      }

      const rawStatus = typeof chosen.status === 'string' ? chosen.status.trim() : '';
      const statusKey = Object.prototype.hasOwnProperty.call(whatsappStates, rawStatus) ? rawStatus : 'desconhecido';
      const knownStatus = whatsappStates[statusKey];
      selected.set(requestId, Object.freeze({
        kind: 'status',
        statusKey,
        label: knownStatus ? knownStatus.label : 'Estado desconhecido',
        tone: knownStatus ? knownStatus.tone : 'desconhecido',
        statusAt: validTimestamp(chosen.status_at) === null ? null : chosen.status_at,
        attemptTimeMissing: validTimestamp(chosen.registered_at) === null
      }));
    }
    return selected;
  }

  function canApplyWhatsAppResult(expected, actual) {
    return Boolean(expected && actual
      && expected.statusRevision === actual.statusRevision
      && expected.cardRevision === actual.cardRevision
      && expected.routeRevision === actual.routeRevision
      && typeof expected.userId === 'string' && expected.userId.length > 0
      && expected.userId === actual.sessionUserId
      && expected.userId === actual.authorizedUserId
      && actual.state === 'admin'
      && actual.isRealRoute === true);
  }

  function existingIdentifier(value) {
    if (typeof value === 'string') return value.trim().length > 0;
    return typeof value === 'number' && Number.isFinite(value);
  }

  function stalledCalls(records, nowMs = Date.now()) {
    const items = [];
    let invalidUpdatedAt = 0;
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
      return Object.freeze({ items: Object.freeze(items), invalidUpdatedAt, validNow: false });
    }
    const cutoff = nowMs - 24 * 60 * 60 * 1000;
    for (const row of Array.isArray(records) ? records : []) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.etapa === 'finalizado') continue;
      const timestamp = typeof row.updated_at === 'string' ? row.updated_at.trim() : '';
      const explicitZone = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp);
      const updatedMs = explicitZone ? Date.parse(timestamp.replace(' ', 'T')) : NaN;
      if (!Number.isFinite(updatedMs) || !validDateKey(timestamp.slice(0, 10))) {
        invalidUpdatedAt += 1;
        continue;
      }
      if (updatedMs >= cutoff) continue;
      items.push(Object.freeze({
        numero_os: row.numero_os,
        equipamento: row.equipamento,
        modelo: row.modelo,
        etapa: row.etapa,
        responsavel: row.responsavel,
        updated_at: row.updated_at,
        updatedMs,
        elapsedMs: nowMs - updatedMs
      }));
    }
    items.sort((a, b) => a.updatedMs - b.updatedMs);
    return Object.freeze({ items: Object.freeze(items), invalidUpdatedAt, validNow: true });
  }

  // SLA por tipo de atendimento, contado em horas corridas desde a abertura da OS (created_at).
  const slaHours = Object.freeze({ manutencao: 15 * 24, implementacao: 48 });
  function slaCalls(records, nowMs = Date.now()) {
    const items = [];
    let unclassified = 0;
    let invalidCreatedAt = 0;
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
      return Object.freeze({ items: Object.freeze(items), overdue: 0, unclassified, invalidCreatedAt, validNow: false });
    }
    for (const row of Array.isArray(records) ? records : []) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.etapa === 'finalizado') continue;
      const type = normalizeServiceType(row.tipo);
      if (!slaHours[type]) { unclassified += 1; continue; }
      const openedMs = typeof row.created_at === 'string' ? Date.parse(row.created_at.trim().replace(' ', 'T')) : NaN;
      if (!Number.isFinite(openedMs)) { invalidCreatedAt += 1; continue; }
      const dueMs = openedMs + slaHours[type] * 60 * 60 * 1000;
      items.push(Object.freeze({ numero_os: row.numero_os, cliente_nome: row.cliente_nome, etapa: row.etapa, type,
        dueMs, remainingMs: dueMs - nowMs, overdue: nowMs > dueMs }));
    }
    items.sort((a, b) => a.dueMs - b.dueMs);
    return Object.freeze({ items: Object.freeze(items), overdue: items.filter(item => item.overdue).length, unclassified, invalidCreatedAt, validNow: true });
  }

  function formatSlaDuration(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'Tempo indisponível';
    const minutes = Math.floor(Math.abs(ms) / 60000);
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes / 60) % 24;
    return days ? `${days} ${days === 1 ? 'dia' : 'dias'}${hours ? ` e ${hours}h` : ''}` : `${hours}h ${minutes % 60}min`;
  }

  function formatStalledDuration(elapsedMs) {
    if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0) return 'Tempo indisponível';
    const hours = Math.floor(elapsedMs / (60 * 60 * 1000));
    const minutes = Math.floor(elapsedMs / (60 * 1000)) % 60;
    return `${hours}h ${minutes}min`;
  }

  function isAdminSession(session, profile) {
    const isGlobalAdmin = profile?.role === 'admin';
    const isBlenderAdmin = profile?.role === 'client_admin' && profile?.client_slug === 'expert-blenders';
    return Boolean(session && session.user && session.user.id) && (isGlobalAdmin || isBlenderAdmin);
  }

  function buildCardTarget(card) {
    if (!card || !existingIdentifier(card.request_id) || !existingIdentifier(card.numero_os)) {
      throw new TypeError('A atualização exige request_id e numero_os existentes.');
    }
    return Object.freeze({
      request_id: card.request_id,
      numero_os: card.numero_os
    });
  }

  function canMoveCardToStage(card, targetStage) {
    if (!card || !Object.prototype.hasOwnProperty.call(stages, targetStage) || card.etapa === targetStage) return false;
    try {
      buildCardTarget(card);
      return Object.prototype.hasOwnProperty.call(stages, card.etapa);
    } catch {
      return false;
    }
  }

  function paymentLabel(method, installments) {
    if (!method) return 'Não informado';
    const label = paymentMethods[method] || 'Valor não reconhecido';
    return method === 'cartao_credito' && installments ? `${label} · ${installments}x` : label;
  }

  // O que falta no card para o botão "Encerrar" gerar a venda. O banco confere tudo de novo.
  function closingPendencies(card) {
    const missing = [];
    if (card?.modalidade_cliente !== 'avulso') missing.push('modalidade Avulso');
    if (card?.status_orcamento !== 'aprovado') missing.push('orçamento aprovado');
    if (!(Number(card?.valor_orcamento) > 0)) missing.push('valor do orçamento');
    if (!Object.prototype.hasOwnProperty.call(paymentMethods, card?.forma_pagamento ?? '')) missing.push('forma de pagamento');
    else if (card.forma_pagamento === 'cartao_credito' && !card.parcelas) missing.push('parcelas no cartão');
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(card?.cliente_id ?? ''))) missing.push('cliente vinculado ao Conta Azul');
    return Object.freeze(missing);
  }

  // Lembretes pessoais: o painel trabalha no horário de Brasília (UTC-3, sem horário de verão desde 2019).
  function reminderLocalToIso(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new TypeError('Data e hora do lembrete inválidas.');
    const date = new Date(`${value}:00-03:00`);
    if (!Number.isFinite(date.getTime())) throw new TypeError('Data e hora do lembrete inválidas.');
    return date.toISOString();
  }

  function reminderIsoToLocal(value) {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return '';
    return new Date(time - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
  }

  function formatReminderTime(value) {
    const time = Date.parse(value);
    if (!Number.isFinite(time)) return 'Data indisponível';
    return new Date(time).toLocaleString('pt-BR', { timeZone: saoPauloTimeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function buildReminderPayload(text, localDateTime, now = Date.now()) {
    const texto = String(text ?? '').trim();
    if (!texto) throw new TypeError('Escreva o texto do lembrete.');
    if (texto.length > 500) throw new TypeError('O lembrete pode ter no máximo 500 caracteres.');
    const lembrar_em = reminderLocalToIso(localDateTime);
    if (Date.parse(lembrar_em) <= now) throw new TypeError('Escolha um dia e horário no futuro.');
    return Object.freeze({ texto, lembrar_em });
  }

  function dueReminders(reminders, now = Date.now()) {
    return (Array.isArray(reminders) ? reminders : [])
      .filter(row => row && row.ativo === true && Number.isFinite(Date.parse(row.lembrar_em)) && Date.parse(row.lembrar_em) <= now)
      .sort((a, b) => Date.parse(a.lembrar_em) - Date.parse(b.lembrar_em));
  }

  function buildUpdatePayload(field, value) {
    if (field === 'forma_pagamento') {
      if (value === '' || value === null) return Object.freeze({ forma_pagamento: null, parcelas: null });
      if (!Object.prototype.hasOwnProperty.call(paymentMethods, value)) throw new TypeError('Forma de pagamento inválida.');
      return Object.freeze(value === 'cartao_credito' ? { forma_pagamento: value } : { forma_pagamento: value, parcelas: null });
    }
    if (field === 'parcelas') {
      if (value === '' || value === null) return Object.freeze({ parcelas: null });
      const installments = Number(value);
      if (!Number.isInteger(installments) || installments < 1 || installments > maxInstallments) throw new TypeError('Número de parcelas inválido.');
      return Object.freeze({ parcelas: installments });
    }
    if (field === 'status_orcamento') {
      if (value === '' || value === null) return Object.freeze({status_orcamento:null});
      if (Object.prototype.hasOwnProperty.call(budgetStatuses, value)) return Object.freeze({status_orcamento:value});
      throw new TypeError('Status do orçamento inválido.');
    }
    if (field === 'valor_orcamento') {
      if (value === '' || value === null) return Object.freeze({valor_orcamento:null});
      const amount = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
      if (!Number.isFinite(amount) || amount < 0 || amount > 999999999999.99) throw new TypeError('Valor do orçamento inválido.');
      return Object.freeze({valor_orcamento:Math.round((amount + Number.EPSILON) * 100) / 100});
    }
    if (field === 'tipo' && ['', 'manutencao', 'implementacao', null].includes(value)) return Object.freeze({tipo:value || null});
    if (['data_prevista_retirada','data_prevista_entrega','data_prevista_implementacao'].includes(field)) {
      if (!value) return Object.freeze({[field]:null});
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value+'T12:00:00Z')) || new Date(value+'T12:00:00Z').toISOString().slice(0,10) !== value) throw new TypeError('Data inválida');
      return Object.freeze({[field]:value});
    }
    if (['cliente_endereco', 'cliente_cidade', 'cliente_estado', 'cliente_cep'].includes(field) && (value === null || typeof value === 'string')) {
      let normalized = String(value ?? '').trim();
      if (field === 'cliente_cep') { normalized = normalized.replace(/\D/g, ''); if (normalized && !/^\d{8}$/.test(normalized)) throw new TypeError('CEP inválido'); }
      if (field === 'cliente_estado') { normalized = normalized.toUpperCase(); if (normalized && !/^[A-Z]{2}$/.test(normalized)) throw new TypeError('UF inválida'); }
      if (normalized.length > (field === 'cliente_endereco' ? 500 : 120)) throw new TypeError('Endereço inválido');
      return Object.freeze({[field]: normalized || null});
    }
    if (field === 'logistica' && (value === '' || value === null || Object.prototype.hasOwnProperty.call(logistics, value))) return Object.freeze({ logistica: value || null });
    if (field === 'etapa' && Object.prototype.hasOwnProperty.call(stages, value)) {
      return Object.freeze({ etapa: value });
    }
    if (field === 'prioridade' && Object.prototype.hasOwnProperty.call(priorities, value)) {
      return Object.freeze({ prioridade: value });
    }
    if (field === 'responsavel' && typeof value === 'string') {
      return Object.freeze({ responsavel: value.trim() });
    }
    if (field === solutionColumn && (value === null || typeof value === 'string')) {
      return Object.freeze({ solucao_tecnico: value === null ? null : value.trim() || null });
    }
    if (['equipamento', 'serie', 'marca', 'modelo', 'defeito', 'observacoes_operacionais'].includes(field)
        && (value === null || typeof value === 'string')) {
      const normalized = value === null ? '' : value.trim();
      const limit = field === 'defeito' || field === 'observacoes_operacionais' ? 4000 : 250;
      if (normalized.length > limit || (field === 'equipamento' && !normalized)) {
        throw new TypeError('Valor inválido para o campo técnico.');
      }
      return Object.freeze({ [field]: normalized || null });
    }
    if (field === 'modalidade_cliente' && Object.prototype.hasOwnProperty.call(clientModalities, value)) {
      return Object.freeze({ modalidade_cliente: value });
    }
    throw new TypeError('Campo ou valor fora da allowlist de atualização do Kanban.');
  }

  function maskDocument(value) {
    const digits = String(value ?? '').replace(/\D/g, '');
    if (!digits) return 'Não informado';
    return `••••••••${digits.slice(-4)}`;
  }

  function normalizeServiceType(value) {
    if (typeof value !== 'string') return 'a_classificar';
    const normalized = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-BR');
    return normalized === 'manutencao' ? 'manutencao' : normalized === 'implementacao' ? 'implementacao' : 'a_classificar';
  }

  function serviceTypeLabel(value) {
    return serviceTypes[normalizeServiceType(value)];
  }

  function serviceTypeCounts(records) {
    const counts = { all: 0, manutencao: 0, implementacao: 0, a_classificar: 0 };
    for (const record of Array.isArray(records) ? records : []) {
      counts.all += 1;
      counts[normalizeServiceType(record?.tipo)] += 1;
    }
    return Object.freeze(counts);
  }

  function validDateKey(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day;
  }

  function saoPauloDateKey(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return validDateKey(value) ? value : null;
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) return null;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: saoPauloTimeZone, year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(date);
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      return `${values.year}-${values.month}-${values.day}`;
    } catch {
      return null;
    }
  }

  // Data curta para os cards: "15/12" no ano corrente, "15/12/27" em outro ano.
  function shortDateLabel(value, now = new Date()) {
    if (value === null || value === undefined || value === '') return '';
    const key = saoPauloDateKey(value);
    if (!key) return '';
    const [year, month, day] = key.split('-');
    const currentYear = (saoPauloDateKey(now) || '').slice(0, 4);
    return year === currentYear ? `${day}/${month}` : `${day}/${month}/${year.slice(2)}`;
  }

  function addCalendarDays(dateKey, amount) {
    if (!validDateKey(dateKey) || !Number.isInteger(amount)) return null;
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
  }

  function periodBounds(period, anchor) {
    if (period === 'all') return Object.freeze({ startDate: null, endDateExclusive: null });
    if (!['week', 'month', 'year'].includes(period)) return null;
    const dateKey = saoPauloDateKey(anchor);
    if (!dateKey) return null;
    const [year, month, day] = dateKey.split('-').map(Number);
    if (period === 'week') {
      const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
      const daysSinceMonday = (weekday + 6) % 7;
      const startDate = addCalendarDays(dateKey, -daysSinceMonday);
      return Object.freeze({ startDate, endDateExclusive: addCalendarDays(startDate, 7) });
    }
    if (period === 'month') {
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
      return Object.freeze({ startDate, endDateExclusive: nextMonth });
    }
    return Object.freeze({ startDate: `${year}-01-01`, endDateExclusive: `${year + 1}-01-01` });
  }

  function stageKey(record) {
    const value = record?.etapa ?? record?.status;
    if (Number.isInteger(value)) return ['a_fazer', 'sendo_feito', 'finalizado'][value] || 'desconhecida';
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(stages, value) ? value : 'desconhecida';
  }

  function dashboardMetrics(records, options = {}) {
    const list = Array.isArray(records) ? records : [];
    const period = options.period || 'all';
    const range = periodBounds(period, options.anchor);
    const requestedType = options.serviceType || 'all';
    const filtered = list.filter(record => requestedType === 'all'
      || normalizeServiceType(record?.tipo) === requestedType);
    const counts = { a_fazer: 0, sendo_feito: 0, finalizado: 0, desconhecida: 0 };
    const inPeriod = [];
    const olderOpen = [];
    const withoutDate = [];

    for (const record of filtered) {
      const dateKey = saoPauloDateKey(record?.created_at ?? record?.createdAt ?? record?.created);
      if (period === 'all') {
        inPeriod.push(record);
        continue;
      }
      if (!range) {
        withoutDate.push(record);
        continue;
      }
      if (!dateKey) {
        withoutDate.push(record);
        continue;
      }
      if (dateKey >= range.startDate && dateKey < range.endDateExclusive) {
        inPeriod.push(record);
      } else if (dateKey < range.startDate && ['a_fazer', 'sendo_feito'].includes(stageKey(record))) {
        olderOpen.push(record);
      }
    }

    for (const record of inPeriod) counts[stageKey(record)] += 1;
    return Object.freeze({
      period,
      range,
      counts: Object.freeze(counts),
      serviceTypes: serviceTypeCounts(inPeriod),
      total: inPeriod.length,
      olderOpen: Object.freeze(olderOpen.slice()),
      withoutDate: Object.freeze(withoutDate.slice())
    });
  }

  function stableContaAzulIdentifier(value, label) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    throw new TypeError(`${label} oficial é obrigatório para a chave idempotente.`);
  }

  function buildContaAzulImportKey(accountStableId, orderStableId) {
    return JSON.stringify([
      'conta-azul',
      stableContaAzulIdentifier(accountStableId, 'Identificador da conta'),
      stableContaAzulIdentifier(orderStableId, 'Identificador da OS')
    ]);
  }

  function buildContaAzulImportPreview(accountStableId, normalizedOrders, existingKeys = []) {
    const existing = new Set(Array.isArray(existingKeys) ? existingKeys.filter(key => typeof key === 'string') : []);
    const seen = new Set();
    const newOrders = [];
    const duplicates = [];
    const invalid = [];
    for (const [index, order] of (Array.isArray(normalizedOrders) ? normalizedOrders : []).entries()) {
      try {
        const id = stableContaAzulIdentifier(order?.id, 'Identificador da OS');
        const key = buildContaAzulImportKey(accountStableId, id);
        if (existing.has(key) || seen.has(key)) duplicates.push(Object.freeze({ id, key }));
        else {
          seen.add(key);
          newOrders.push(Object.freeze({ id, key }));
        }
      } catch {
        invalid.push(index);
      }
    }
    return Object.freeze({
      newOrders: Object.freeze(newOrders),
      duplicates: Object.freeze(duplicates),
      invalidIndexes: Object.freeze(invalid)
    });
  }

  return Object.freeze({
    CARD_TABLE: 'expert_blenders_kanban_cards',
    PROFILE_TABLE: 'profiles',
    CARD_COLUMNS: cardColumns,
    TYPE_COLUMN: typeColumn,
    CARD_COLUMNS_WITH_TYPE: cardColumnsWithType,
    SOLUTION_COLUMN: solutionColumn,
    CARD_COLUMNS_WITH_SOLUTION: cardColumnsWithSolution,
    CARD_OPERATIONAL_COLUMNS: operationalColumns,
    STAGES: stages,
    PRIORITIES: priorities,
    SERVICE_TYPES: serviceTypes,
    LOGISTICS: logistics,
    CLIENT_MODALITIES: clientModalities,
    BUDGET_STATUSES: budgetStatuses,
    PAYMENT_METHODS: paymentMethods,
    MAX_INSTALLMENTS: maxInstallments,
    REMINDER_TABLE: 'expert_blenders_os_lembretes',
    paymentLabel,
    SALE_STATUSES: saleStatuses,
    CONTRACT_CLOSE_STATUSES: contractCloseStatuses,
    closingPendencies,
    reminderLocalToIso,
    reminderIsoToLocal,
    formatReminderTime,
    buildReminderPayload,
    dueReminders,
    formatCurrency,
    normalizeServiceType,
    serviceTypeLabel,
    serviceTypeCounts,
    saoPauloDateKey,
    shortDateLabel,
    periodBounds,
    dashboardMetrics,
    buildContaAzulImportKey,
    buildContaAzulImportPreview,
    normalizeHistory,
    formatHistoryTimestamp,
    formatWhatsAppObservedAt,
    selectLatestWhatsAppStatuses,
    canApplyWhatsAppResult,
    stalledCalls,
    formatStalledDuration,
    slaCalls,
    formatSlaDuration,
    isAdminSession,
    buildCardTarget,
    canMoveCardToStage,
    buildUpdatePayload,
    maskDocument
  });
});
