(() => {
  'use strict';

  const SUPABASE_URL = 'https://vsnjhrisaerohowljnom.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_5fMPhQoDiw7q2NOMVPr7bA_iXZPTUxR';
  const STORAGE_KEY = 'expert-blenders-supabase-admin-session';
  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.js';
  const CARD_TABLE = 'expert_blenders_kanban_cards';
  const SALES_TABLE = 'expert_blenders_logistica_pedidos';
  const CONTROL_TABLE = 'expert_blenders_logistica_pedido_controle';
  const PAGE_SIZE = 1000;
  const STATUS = Object.freeze({
    a_confirmar: 'A confirmar', aguardando_entrega: 'Aguardando entrega',
    pronta_rota: 'Pronta para rota', em_rota: 'Em rota', entregue: 'Entregue', sem_entrega: 'Retirada / sem entrega'
  });

  let db;
  let user;
  let sales = [];
  let serviceOrders = [];
  let controls = new Map();
  let state = 'loading';
  let message = '';
  let messageTone = 'success';
  let busySale = '';
  let loadInProgress = false;
  let filters = { state: 'all', city: 'all', mode: 'all', search: '', selectedRegion: '', salesLimit: 50, osLimit: 50 };

  const root = () => document.getElementById('real-kanban-root');
  const routeActive = () => {
    const hash = (location.hash || '').split('?')[0].replace(/\/$/, '');
    return hash ? hash === '#/admin/logistica' : location.pathname.replace(/\/$/, '') === '/admin/logistica';
  };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleUpperCase('pt-BR');
  const region = row => {
    const city = String(row.cliente_cidade ?? '').trim();
    const uf = String(row.cliente_estado ?? '').trim().toUpperCase();
    return city && uf ? `${city} · ${uf}` : city || uf || 'Local não informado';
  };
  const regionKey = row => row.cliente_cidade && row.cliente_estado ? `${norm(row.cliente_cidade)} · ${norm(row.cliente_estado)}` : region(row);
  const currency = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value)) : 'Valor não informado';
  const isCancelled = value => /cancelad|recusad/i.test(String(value || ''));

  function shell(content) {
    const host = root();
    if (host) host.innerHTML = `<section class="logistics-page"><header class="real-board-header"><div class="real-board-heading"><div><span class="real-mode-label">Acesso administrativo · planejamento de rota</span><h1>Logística por região</h1><p>Consulte retiradas, vendas e máquinas prontas da assistência pela cidade e UF.</p></div></div><div class="real-board-actions">${user ? `<button class="button button-small" id="logistics-refresh" type="button" aria-label="Atualizar pedidos e ordens de serviço" ${loadInProgress ? 'disabled aria-busy="true"' : ''}>${loadInProgress ? 'Atualizando…' : 'Atualizar pedidos e OS'}</button>` : ''}<a class="button button-small button-outline" href="/#/admin/real">Kanban de OS</a><a class="button button-small button-outline" href="/#/home">Voltar ao site</a>${user ? '<button class="button button-small" id="logistics-logout" type="button">Sair</button>' : ''}</div></header>${content}</section>`;
  }

  function captureDraftNotes() {
    const drafts = new Map();
    document.querySelectorAll('[data-sale-notes]').forEach(field => {
      const id = field.dataset.saleNotes;
      const saved = controls.get(id)?.observacoes || '';
      if (field.value !== saved) drafts.set(id, field.value);
    });
    return drafts;
  }

  function restoreDraftNotes(drafts) {
    drafts.forEach((value, id) => {
      const field = document.querySelector(`[data-sale-notes="${CSS.escape(id)}"]`);
      if (field) field.value = value;
    });
  }

  function renderLogin() {
    shell(`<div class="real-panel-notice"><strong>Acesso restrito.</strong> Entre primeiro pelo painel administrativo de OS, que usa a autenticação do banco de dados já cadastrada.</div><a class="button" href="/#/admin/real">Entrar no painel administrativo</a>`);
  }

  function renderFailure() {
    shell(`<div class="real-message" data-tone="error" role="alert">${escape(message || 'Não foi possível carregar a página logística.')}</div><button class="button button-outline" id="logistics-reload" type="button">Tentar novamente</button>`);
  }

  function groupByRegion(rows) {
    const groups = new Map();
    for (const row of rows) {
      const name = regionKey(row);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(row);
    }
    return groups;
  }

  function currentRows(salesByRegion, osByRegion) {
    const query = norm(filters.search);
    const names = new Set([...osByRegion.keys()]);
    const matchingNames = new Set();
    if (query) {
      for (const row of [...sales, ...serviceOrders]) {
        if (norm([row.numero, row.numero_os, row.cliente_nome, row.equipamento, row.modelo, row.situacao].join(' ')).includes(query)) {
          matchingNames.add(regionKey(row));
        }
      }
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR')).filter(name => {
      const [city, uf] = name.includes(' · ') ? name.split(' · ') : [name, ''];
      const matchesState = filters.state === 'all' || norm(uf) === norm(filters.state);
      const matchesCity = filters.city === 'all' || norm(city) === norm(filters.city);
      if (!matchesState || !matchesCity) return false;
      if (!query) return true;
      return norm(name).includes(query) || matchingNames.has(name);
    });
  }

  function regionHTML(name, regionalSales, regionalOS) {
    const readySales = regionalSales.filter(row => controls.get(String(row.venda_id))?.logistica_status === 'pronta_rota');
    const overlap = regionalSales.length > 0 && regionalOS.length > 0 && name !== 'Local não informado';
    const visibleSales = regionalSales.slice(0, filters.salesLimit);
    const saleCards = regionalSales.length ? visibleSales.map(row => {
      const id = String(row.venda_id);
      const control = controls.get(id) || { logistica_status: 'a_confirmar', observacoes: '' };
      const details = Array.isArray(row.itens) ? row.itens.map(item => item.descricao || item.nome || item.produto || item.name).filter(Boolean).join(', ') : '';
      return `<article class="logistics-card logistics-sale"><div class="logistics-card-top"><span class="logistics-pill ${control.logistica_status === 'pronta_rota' ? 'is-ready' : ''}">Venda · ${escape(STATUS[control.logistica_status] || STATUS.a_confirmar)}</span><strong>${escape(row.numero ? `Pedido ${row.numero}` : 'Pedido sem número')}</strong></div><p class="logistics-client">${escape(row.cliente_nome || 'Cliente sem nome')}</p><p>${escape(row.situacao || 'Situação comercial não informada')} · ${escape(currency(row.total))}</p>${row.cliente_endereco || row.cliente_cep ? `<p class="logistics-items">${escape(row.cliente_endereco || '')}${row.cliente_cep ? ` · CEP ${escape(row.cliente_cep)}` : ''}</p>` : ''}${details ? `<p class="logistics-items">${escape(details)}</p>` : ''}<label class="logistics-status">Situação da entrega<select data-sale-status="${escape(id)}" ${busySale === id ? 'disabled' : ''}>${Object.entries(STATUS).map(([value, label]) => `<option value="${value}" ${control.logistica_status === value ? 'selected' : ''} ${value === 'pronta_rota' && isCancelled(row.situacao) ? 'disabled' : ''}>${label}</option>`).join('')}</select></label>${isCancelled(row.situacao) ? '<p class="logistics-items">Pedido cancelado/recusado; não deve ser incluído na rota.</p>' : ''}<label class="logistics-notes">Observação logística<textarea data-sale-notes="${escape(id)}" rows="2" maxlength="1000" placeholder="Ex.: mercadoria separada, combinar janela de entrega">${escape(control.observacoes || '')}</textarea></label><button class="button button-small button-outline" type="button" data-save-notes="${escape(id)}" ${busySale === id ? 'disabled' : ''}>Salvar observação</button></article>`;
    }).join('') : '<p class="logistics-empty">Nenhuma venda sincronizada nesta região.</p>';
    const osCards = regionalOS.length ? regionalOS.slice(0, filters.osLimit).map(row => `<article class="logistics-card logistics-os" data-priority="${escape(row.prioridade || 'media')}"><div class="logistics-card-top"><span class="logistics-pill is-os">OS · ${row.logistica === 'a_retirar' ? 'A Retirar' : row.logistica === 'a_entregar' ? 'A Entregar' : 'Finalizada · entrega a confirmar'}</span><strong>${escape(row.numero_os || 'OS sem número')}</strong></div><p class="logistics-client">${escape(row.cliente_nome || 'Cliente sem nome')}</p><p>${escape([row.equipamento, row.marca, row.modelo].filter(Boolean).join(' · ') || 'Equipamento não informado')}</p><p>${escape(row.cliente_endereco || 'Endereço não informado')}${row.cliente_cep ? ` · CEP ${escape(row.cliente_cep)}` : ''}</p><p>Retirada: ${escape(row.data_prevista_retirada || 'Não agendada')} · Entrega: ${escape(row.data_prevista_entrega || 'Não agendada')}</p><p class="logistics-items">Série: ${escape(row.serie || 'a confirmar')}</p></article>`).join('') : '<p class="logistics-empty">Nenhuma OS para retirada ou entrega nesta região.</p>';
    const moreSales = regionalSales.length > filters.salesLimit ? `<button class="button button-small button-outline" type="button" data-more-sales>Carregar mais pedidos (${regionalSales.length - filters.salesLimit} restantes)</button>` : '';
    const moreOS = regionalOS.length > filters.osLimit ? `<button class="button button-small button-outline" type="button" data-more-os>Carregar mais OS (${regionalOS.length - filters.osLimit} restantes)</button>` : '';
    const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name.replace(' · ', ', '))}`;
    return `<section class="logistics-region"><header class="logistics-region-head"><div><span class="real-mode-label">${overlap ? 'Oportunidade de rota conjunta' : 'Região'}</span><h2>${escape(name)}</h2><p>${readySales.length} pedido(s) confirmado(s) para rota · ${regionalOS.length} OS para retirada/entrega</p></div><a class="button button-small button-outline" href="${mapUrl}" target="_blank" rel="noopener noreferrer">Abrir mapa ↗</a></header>${overlap ? '<div class="logistics-overlap">Há mercadoria pronta e OS para retirada ou entrega nesta região. Confira os endereços e combine uma rota.</div>' : ''}<div class="logistics-columns"><div><h3>Pedidos de venda <span>${regionalSales.length}</span></h3>${saleCards}${moreSales}</div><div><h3>Retiradas e máquinas prontas <span>${regionalOS.length}</span></h3>${osCards}${moreOS}</div></div></section>`;
  }

  function regionSummaryHTML(name, regionalSales, regionalOS) {
    const readyCount = regionalSales.filter(row => controls.get(String(row.venda_id))?.logistica_status === 'pronta_rota').length;
    const overlap = regionalSales.length > 0 && regionalOS.length > 0 && name !== 'Local não informado';
    return `<section class="logistics-region"><header class="logistics-region-head"><div><span class="real-mode-label">${overlap ? 'Oportunidade de rota conjunta' : 'Resumo da região'}</span><h2>${escape(name)}</h2><p>${regionalSales.length} pedido(s) · ${readyCount} pronto(s) para rota · ${regionalOS.length} OS para retirada/entrega</p></div><button class="button button-small button-outline" type="button" data-open-region="${escape(name)}">Ver pedidos e OS</button></header>${overlap ? '<div class="logistics-overlap">Pedido marcado “Pronta para rota” e OS para retirada ou entrega encontrados nesta região.</div>' : ''}</section>`;
  }

  function renderDashboard() {
    const draftNotes = captureDraftNotes();
    const salesByRegion = groupByRegion(sales);
    const logisticalOS = serviceOrders.filter(row => row.logistica === 'a_retirar' || row.logistica === 'a_entregar' || (row.etapa === 'finalizado' && !row.logistica));
    const displayedOS = filters.mode === 'pickup' ? logisticalOS.filter(row => row.logistica === 'a_retirar') : logisticalOS;
    const osByRegion = groupByRegion(displayedOS);
    const rows = currentRows(salesByRegion, osByRegion);
    const readySales = sales.filter(row => controls.get(String(row.venda_id))?.logistica_status === 'pronta_rota');
    const delivered = sales.filter(row => controls.get(String(row.venda_id))?.logistica_status === 'entregue');
    const regionsOverlap = [...new Set(readySales.map(regionKey))].filter(name => osByRegion.has(name)).length;
    const states = [...new Set([...sales, ...serviceOrders].map(row => String(row.cliente_estado || '').trim().toUpperCase()).filter(Boolean))].sort();
    const cities = [...new Set([...sales, ...serviceOrders].map(row => String(row.cliente_cidade || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const modeOptions = [['all', 'Todas as regiões'], ['overlap', 'Somente oportunidades de rota'], ['pending', 'Pedidos a confirmar'], ['pickup', 'OS A Retirar']];
    const displayed = rows.filter(name => {
      if (filters.mode === 'overlap') return (salesByRegion.get(name) || []).some(row => controls.get(String(row.venda_id))?.logistica_status === 'pronta_rota') && osByRegion.has(name);
      if (filters.mode === 'pickup') return (osByRegion.get(name) || []).some(row => row.logistica === 'a_retirar');
      if (filters.mode === 'pending') return (salesByRegion.get(name) || []).some(row => (controls.get(String(row.venda_id))?.logistica_status || 'a_confirmar') === 'a_confirmar');
      return true;
    });
    const selectedRegion = filters.selectedRegion && displayed.includes(filters.selectedRegion) ? filters.selectedRegion : '';
    const regionContent = selectedRegion
      ? `<button class="button button-small button-outline" type="button" data-close-region>Voltar a todas as regiões</button>${regionHTML(selectedRegion, salesByRegion.get(selectedRegion) || [], osByRegion.get(selectedRegion) || [])}`
      : displayed.map(name => regionHTML(name, salesByRegion.get(name) || [], osByRegion.get(name) || [])).join('');
    shell(`<div class="real-panel-notice"><strong>A situação de entrega precisa ser confirmada pela equipe.</strong> A API fornece situação comercial da venda, não confirma que a mercadoria saiu ou foi entregue. Somente “Pronta para rota” entra nas oportunidades de rota conjunta. OS listadas incluem as marcadas A Retirar em qualquer etapa e as finalizadas. Manutenção no local fica fora das rotas de retirada/entrega. Pedidos e OS são exibidos lado a lado por cidade e UF para planejar a mesma rota. Isso não significa que pertençam ao mesmo cliente.</div>${message ? `<div class="real-message" data-tone="${messageTone}" role="${messageTone === 'error' ? 'alert' : 'status'}">${escape(message)}</div>` : ''}<section class="logistics-summary"><article><span>Pedidos sincronizados</span><strong>${sales.length}</strong></article><article><span>Pedidos prontos para rota</span><strong>${readySales.length}</strong></article><article><span>OS para retirada/entrega</span><strong>${logisticalOS.length}</strong></article><article><span>Regiões com oportunidade</span><strong>${regionsOverlap}</strong></article><article><span>Pedidos entregues</span><strong>${delivered.length}</strong></article></section>${window.BlendersCalendar?.render(serviceOrders) || ''}<div class="logistics-filters"><label>UF<select id="logistics-state"><option value="all">Todos os estados</option>${states.map(value => `<option value="${escape(value)}" ${filters.state === value ? 'selected' : ''}>${escape(value)}</option>`).join('')}</select></label><label>Cidade<select id="logistics-city"><option value="all">Todas as cidades</option>${cities.map(value => `<option value="${escape(value)}" ${filters.city === value ? 'selected' : ''}>${escape(value)}</option>`).join('')}</select></label><label>Visualização<select id="logistics-mode">${modeOptions.map(([key, label]) => `<option value="${key}" ${filters.mode === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label>Buscar<input id="logistics-search" type="search" value="${escape(filters.search)}" placeholder="Pedido, cliente ou equipamento"></label></div>${sales.length ? '' : '<div class="real-message" data-tone="info" role="status">Ainda não há pedidos da Conta Azul sincronizados. A página não consulta o ERP diretamente; aguarda o workflow agendado do n8n.</div>'}${displayed.length ? regionContent : '<div class="logistics-empty logistics-empty-main">Nenhuma região corresponde aos filtros.</div>'}<p class="logistics-footnote">Cruzar pela cidade e UF gera uma sugestão regional, não uma rota otimizada. Antes de combinar a entrega, confira endereço, janela de recebimento e disponibilidade da máquina. As vendas são importadas pela integração n8n; o status logístico e as observações são mantidos aqui.</p>`);
    restoreDraftNotes(draftNotes);
    message = '';
  }

  async function allRows(table, columns, configure) {
    const rows = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = db.from(table).select(columns).range(offset, offset + PAGE_SIZE - 1);
      if (configure) query = configure(query);
      const { data, error } = await query;
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < PAGE_SIZE) return rows;
    }
  }

  async function loadData() {
    if (loadInProgress) return;
    const hasPreviousData = state === 'ready';
    loadInProgress = true;
    message = '';
    if (!hasPreviousData) {
      state = 'loading';
      shell('<div class="real-loading">Carregando pedidos e OS por região…</div>');
    } else {
      const button = document.getElementById('logistics-refresh');
      if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = 'Atualizando…'; }
    }
    try {
      const [nextSales, nextServiceOrders] = await Promise.all([
        allRows(SALES_TABLE, 'venda_id,numero,cliente_id,cliente_nome,cliente_cidade,cliente_estado,cliente_cep,cliente_endereco,situacao,tipo,data_venda,data_alteracao,total,itens,observacoes,sincronizado_em', query => query.order('data_venda', { ascending: false })),
        allRows(CARD_TABLE, 'request_id,numero_os,cliente_nome,cliente_cidade,cliente_estado,cliente_endereco,cliente_cep,equipamento,marca,modelo,serie,etapa,logistica,tipo,prioridade,data_prevista_retirada,data_prevista_entrega,data_prevista_implementacao,updated_at', query => query.or('logistica.eq.a_retirar,logistica.eq.a_entregar,and(etapa.eq.finalizado,logistica.is.null),tipo.eq.implementacao').order('updated_at', { ascending: false }))
      ]);
      const controlRows = await allRows(CONTROL_TABLE, 'venda_id,logistica_status,observacoes,atualizado_em', query => query);
      sales = nextSales;
      serviceOrders = nextServiceOrders;
      controls = new Map(controlRows.map(row => [String(row.venda_id), row]));
      state = 'ready';
      messageTone = 'success';
      loadInProgress = false;
      renderDashboard();
    } catch (error) {
      state = hasPreviousData ? 'ready' : 'error';
      messageTone = 'error';
      message = hasPreviousData
        ? `Não foi possível atualizar (${error.code ||'Banco de dados'}). Os dados exibidos são da última atualização concluída.`
        : `Falha de leitura (${error.code ||'Banco de dados'}). Confirme as tabelas, a sessão administrativa e as políticas RLS.`;
      loadInProgress = false;
      if (hasPreviousData) renderDashboard(); else renderFailure();
    }
  }

  async function saveControl(id, nextStatus, notes) {
    if (!db || busySale === id) return;
    busySale = id;
    const statusField = document.querySelector(`[data-sale-status="${CSS.escape(id)}"]`);
    const saveButton = document.querySelector(`[data-save-notes="${CSS.escape(id)}"]`);
    if (statusField) statusField.disabled = true;
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = 'Salvando…'; }
    const { error } = await db.from(CONTROL_TABLE).upsert({ venda_id: id, logistica_status: nextStatus, observacoes: notes }, { onConflict: 'venda_id' });
    busySale = '';
    if (error) {
      messageTone = 'error';
      message = `Não foi possível salvar (${error.code ||'Banco de dados'}). Verifique a permissão administrativa.`;
      renderDashboard();
      return;
    }
    controls.set(id, { venda_id: id, logistica_status: nextStatus, observacoes: notes });
    messageTone = 'success';
    message = 'Situação logística salva e registrada no histórico.';
    renderDashboard();
  }

  async function initialize() {
    if (!routeActive() || !root()) return;
    if (!window.supabase?.createClient) {
      const script = document.createElement('script');
      script.src = SDK_URL;
      script.onload = () => void initialize();
      script.onerror = () => { message = 'A biblioteca do banco de dados não carregou. Verifique a conexão.'; renderFailure(); };
      document.head.appendChild(script);
      return;
    }
    db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { db: { schema: 'public' }, auth: { autoRefreshToken: true, detectSessionInUrl: true, persistSession: true, storageKey: STORAGE_KEY, storage: window.sessionStorage } });
    const { data, error } = await db.auth.getSession();
    if (error) { message = 'Não foi possível validar a sessão administrativa.'; renderFailure(); return; }
    const session = data?.session;
    if (!session?.user?.id) { user = null; renderLogin(); return; }
    const { data: verified } = await db.auth.getUser();
    if (verified?.user?.id !== session.user.id) { user = null; renderLogin(); return; }
    const { data: profile, error: profileError } = await db.from('profiles').select('role,client_slug').eq('user_id', session.user.id).maybeSingle();
    const isGlobalAdmin = profile?.role === 'admin';
    const isBlenderAdmin = profile?.role === 'client_admin' && profile?.client_slug === 'expert-blenders';
    if (profileError || (!isGlobalAdmin && !isBlenderAdmin)) { message = `A conta conectada (${session.user.email || 'sem identificação'}) não tem acesso à logística. Entre com a conta administrativa da Expert Blenders para consultar pedidos e OS juntos.`; user = null; renderFailure(); return; }
    user = session.user;
    await loadData();
  }

  document.addEventListener('change', event => {
    if (!routeActive()) return;
    if (event.target.id === 'logistics-state') { filters.state = event.target.value; renderDashboard(); }
    if (event.target.id === 'logistics-city') { filters.city = event.target.value; renderDashboard(); }
    if (event.target.id === 'logistics-mode') { filters.mode = event.target.value; renderDashboard(); }
    const select = event.target.closest('[data-sale-status]');
    if (select) {
      const id = select.dataset.saleStatus;
      const current = controls.get(id) || { observacoes: '' };
      void saveControl(id, select.value, current.observacoes || '');
    }
  });
  document.addEventListener('input', event => {
    if (routeActive() && event.target.id === 'logistics-search') {
      const start = event.target.selectionStart;
      filters.search = event.target.value;
      renderDashboard();
      const field = document.getElementById('logistics-search');
      field?.focus({ preventScroll: true });
      if (field && start !== null) field.setSelectionRange(start, start);
    }
  });
  document.addEventListener('click', event => {
    if (!routeActive()) return;
    if (event.target.closest('#logistics-refresh')) void loadData();
    if (event.target.closest('#logistics-reload')) void initialize();
    const openRegion = event.target.closest('[data-open-region]');
    if (openRegion) {
      filters.selectedRegion = openRegion.dataset.openRegion;
      filters.salesLimit = 50; filters.osLimit = 50;
      renderDashboard();
      return;
    }
    if (event.target.closest('[data-close-region]')) { filters.selectedRegion = ''; renderDashboard(); return; }
    if (event.target.closest('[data-more-sales]')) { filters.salesLimit += 50; renderDashboard(); return; }
    if (event.target.closest('[data-more-os]')) { filters.osLimit += 50; renderDashboard(); return; }
    const save = event.target.closest('[data-save-notes]');
    if (save) {
      const id = save.dataset.saveNotes;
      const status = controls.get(id)?.logistica_status || 'a_confirmar';
      const notes = document.querySelector(`[data-sale-notes="${CSS.escape(id)}"]`)?.value || '';
      void saveControl(id, status, notes);
    }
    if (event.target.closest('#logistics-logout')) {
      void db.auth.signOut();
      user = null; sales = []; serviceOrders = []; controls.clear(); renderLogin();
    }
  });
  function startWhenRootIsReady() {
    if (!routeActive()) return;
    if (root()) {
      void initialize();
      return;
    }
    // Deferred scripts run while readyState is "interactive", before app.js
    // receives DOMContentLoaded and creates #real-kanban-root.
    if (document.readyState !== 'complete') {
      document.addEventListener('DOMContentLoaded', () => {
        if (routeActive()) void initialize();
      }, { once: true });
    }
  }
  window.addEventListener('hashchange', startWhenRootIsReady);
  if (routeActive()) startWhenRootIsReady();
})();
