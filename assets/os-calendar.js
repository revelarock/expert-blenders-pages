(() => {
  'use strict';
  const AGENDA_TABLE = 'expert_blenders_agenda';
  const OS_REMINDER_TABLE = 'expert_blenders_os_lembretes';
  const AGENDA_COLUMNS = 'id,user_id,tipo,titulo,inicio,fim,responsavel,observacao,request_id,status,updated_at';
  const REFRESH_MS = 60000;
  const DUE_CHECK_MS = 15000;
  const SNOOZE_MS = 10 * 60 * 1000;
  const BRASILIA_MS = 3 * 60 * 60 * 1000; // UTC-3, sem horário de verão desde 2019.
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let month = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(new Date());
  // Abre já com o dia de hoje selecionado (fuso de São Paulo).
  let selected = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(new Date());
  let records = [];
  const dayKey = (year, m, day) => `${year}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;

  // ---- Feriados ----
  // Aniversários das cidades atendidas (30 ou mais pedidos/OS em 23/12/2026).
  // sim = feriado municipal confirmado; nao = não consta como feriado; confirmar = falta confirmar com a prefeitura.
  const CITY_NOTES = {sim:'feriado municipal', nao:'não consta como feriado municipal', confirmar:'feriado a confirmar com a prefeitura'};
  const CITY_DAYS = [
    ['01-25','São Paulo','sim'], ['02-18','Cajamar','confirmar'], ['03-01','Itapeva (MG)','confirmar'],
    ['03-27','Mairiporã','sim'], ['04-08','Santo André','sim'], ['04-17','Jarinu','confirmar'],
    ['05-22','Bom Jesus dos Perdões','confirmar'], ['06-16','Piracaia','confirmar'], ['06-24','Atibaia','sim'],
    ['06-29','Morungaba','confirmar'], ['07-14','Campinas','nao'], ['08-27','Americana','nao'],
    ['09-16','Extrema (MG)','confirmar'], ['11-01','Itatiba','nao'], ['11-21','Nazaré Paulista','confirmar'],
    ['12-08','Guarulhos','sim'], ['12-09','Indaiatuba','sim'], ['12-14','Jundiaí','nao'],
    ['12-14','Caieiras','confirmar'], ['12-15','Bragança Paulista','confirmar']
  ];
  const FIXED_HOLIDAYS = [
    ['01-01','Confraternização Universal'], ['04-21','Tiradentes'], ['05-01','Dia do Trabalho'],
    ['07-09','Revolução Constitucionalista','feriado estadual em SP'], ['09-07','Independência do Brasil'],
    ['10-12','Nossa Senhora Aparecida'], ['11-02','Finados'], ['11-15','Proclamação da República'],
    ['11-20','Consciência Negra'], ['12-25','Natal']
  ];
  function easter(year) {
    const a=year%19, b=Math.floor(year/100), c=year%100, d=Math.floor(b/4), e=b%4, f=Math.floor((b+8)/25);
    const g=Math.floor((b-f+1)/3), h=(19*a+b-d-g+15)%30, i=Math.floor(c/4), k=c%4, l=(32+2*e+2*i-h-k)%7;
    const n=Math.floor((a+11*h+22*l)/451), sum=h+l-7*n+114;
    return Date.UTC(year, Math.floor(sum/31)-1, (sum%31)+1);
  }
  function holidays(year) {
    const map = new Map();
    const add = (key, name, note) => map.set(key, [...(map.get(key)||[]), {name, note}]);
    for (const [md,name,note] of FIXED_HOLIDAYS) add(`${year}-${md}`, name, note||'feriado nacional');
    const moved = days => new Date(easter(year)+days*86400000).toISOString().slice(0,10);
    add(moved(-47),'Carnaval','ponto facultativo');
    add(moved(-2),'Sexta-feira Santa','feriado nacional');
    add(moved(60),'Corpus Christi','ponto facultativo; feriado em várias cidades');
    for (const [md,city,kind] of CITY_DAYS) add(`${year}-${md}`, `Aniversário de ${city}`, CITY_NOTES[kind]);
    return map;
  }

  // ---- Lembretes e compromissos ----
  let link = null; // {client, userId}
  let agenda = [];
  let ownReminders = [];
  let osReminders = [];
  let agendaState = 'idle';
  let notice = null;
  let loadToken = 0;
  let timersOn = false;
  const saving = new Set();
  const shown = new Set();
  const localOf = iso => { const t=Date.parse(iso); return Number.isFinite(t) ? new Date(t-BRASILIA_MS).toISOString().slice(0,16) : ''; };
  const isoOf = (day, time) => new Date(`${day}T${time}:00-03:00`).toISOString();
  const brDay = key => key.split('-').reverse().join('/');
  const cardOf = requestId => requestId ? records.find(card => String(card.request_id) === String(requestId)) : null;
  const visible = () => Boolean(link && document.getElementById('implementation-calendar'));
  const itemById = id => agenda.find(row => row.id === id) || ownReminders.find(row => row.id === id);

  function connect(client, userId) {
    if (!client || !userId) return;
    if (link && link.client === client && link.userId === userId) return;
    if (link && link.userId !== userId) disconnect();
    link = {client, userId};
    if (!timersOn) {
      timersOn = true;
      setInterval(() => { if (visible() && document.visibilityState === 'visible') void load(); }, REFRESH_MS);
      setInterval(checkDue, DUE_CHECK_MS);
      window.addEventListener('hashchange', closeDialogs);
    }
    void load();
  }
  function disconnect() {
    if (!link) return;
    link = null; loadToken += 1; agenda = []; ownReminders = []; osReminders = []; agendaState = 'idle'; notice = null;
    saving.clear(); shown.clear(); closeDialogs();
  }
  function closeDialogs() { document.querySelectorAll('.agenda-dialog').forEach(node => node.remove()); }

  async function load() {
    if (!link) return;
    const {client, userId} = link;
    const token = ++loadToken;
    const [year,m] = month.split('-').map(Number);
    const from = isoOf(`${month}-01`,'00:00');
    const to = isoOf(m===12 ? `${year+1}-01-01` : dayKey(year,m+1,1),'00:00');
    if (agendaState !== 'ready') agendaState = 'loading';
    try {
      const results = await Promise.all([
        client.from(AGENDA_TABLE).select(AGENDA_COLUMNS).neq('status','cancelado').gte('inicio',from).lt('inicio',to).order('inicio'),
        client.from(AGENDA_TABLE).select(AGENDA_COLUMNS).eq('tipo','lembrete').eq('status','ativo').eq('user_id',userId).order('inicio'),
        client.from(OS_REMINDER_TABLE).select('id,request_id,texto,lembrar_em').eq('user_id',userId).eq('ativo',true)
      ]);
      if (token !== loadToken) return;
      if (results.some(result => result.error)) agendaState = 'error';
      else { [agenda, ownReminders, osReminders] = results.map(result => result.data || []); agendaState = 'ready'; }
    } catch {
      if (token !== loadToken) return;
      agendaState = 'error';
    }
    repaint();
    checkDue();
  }

  async function save(id, values, successText) {
    if (!link || (id && saving.has(id))) return 'Aguarde a gravação anterior terminar.';
    const {client, userId} = link;
    const row = id ? itemById(id) : null;
    if (id && !row) return 'Este item não está mais na agenda. Atualize a página.';
    if (id) saving.add(id);
    let problem = '';
    try {
      const table = client.from(AGENDA_TABLE);
      // updated_at evita gravar por cima de uma alteração feita por outra pessoa.
      const query = row ? table.update(values).eq('id',id).eq('updated_at',row.updated_at) : table.insert(values);
      const {data, error} = await query.select('id').maybeSingle();
      if (error) problem = error.code === '42501' ? 'Sem permissão para salvar na agenda com este perfil.' : 'Não foi possível salvar. Tente novamente.';
      else if (!data) problem = 'Este item foi alterado em outra sessão. A agenda foi atualizada; confira e tente de novo.';
    } catch { problem = 'Erro de rede ao salvar. Tente novamente.'; }
    saving.delete(id);
    if (!link || link.userId !== userId) return 'A sessão mudou. Entre novamente.';
    notice = problem ? {tone:'error',text:problem} : {tone:'success',text:successText};
    await load();
    return problem;
  }

  function dayItems(key) {
    const own = agenda.map(row => ({...row, local:localOf(row.inicio)}));
    const fromOs = osReminders.map(row => ({id:row.id, tipo:'lembrete', titulo:row.texto, inicio:row.lembrar_em, request_id:row.request_id, status:'ativo', os:true, local:localOf(row.lembrar_em)}));
    return [...own, ...fromOs].filter(row => row.local.startsWith(key)).sort((a,b) => a.local.localeCompare(b.local));
  }
  function itemHTML(row) {
    const card = cardOf(row.request_id);
    const hour = row.local.slice(11) + (row.fim ? `–${localOf(row.fim).slice(11)}` : '');
    const extra = [card ? `OS ${card.numero_os} · ${card.cliente_nome||'Cliente não informado'}` : '', row.responsavel ? `Responsável: ${row.responsavel}` : ''].filter(Boolean).join(' · ');
    const done = row.status === 'concluido';
    const actions = row.os
      ? '<small>Lembrete criado no card da OS; altere por lá.</small>'
      : `<span class="agenda-actions"><button type="button" data-agenda-edit="${esc(row.id)}">Editar</button><button type="button" data-agenda-status="${done?'ativo':'concluido'}" data-agenda-id="${esc(row.id)}">${done?'Reabrir':'Concluir'}</button><button type="button" data-agenda-status="cancelado" data-agenda-id="${esc(row.id)}">Cancelar</button></span>`;
    return `<div class="agenda-item ${done?'is-done':''}"><p><strong>${esc(hour)}</strong> · <span class="agenda-title">${esc(row.titulo)}</span>${done?' · concluído':''}</p>${extra?`<p>${esc(extra)}</p>`:''}${row.observacao?`<p class="agenda-note">${esc(row.observacao)}</p>`:''}${actions}</div>`;
  }
  function agendaHTML(items) {
    if (!link) return '';
    const status = agendaState === 'error' ? '<p class="agenda-notice" data-tone="error">Não foi possível carregar lembretes e compromissos. <button type="button" data-agenda-reload>Tentar novamente</button></p>'
      : agendaState !== 'ready' ? '<p>Carregando lembretes e compromissos…</p>' : '';
    const message = notice ? `<p class="agenda-notice" data-tone="${notice.tone}">${esc(notice.text)}</p>` : '';
    const list = (rows, empty) => rows.length ? rows.map(itemHTML).join('') : `<p>${empty}</p>`;
    const appointments = items.filter(row => row.tipo === 'compromisso'), reminders = items.filter(row => row.tipo === 'lembrete');
    return `<div class="agenda-add"><button class="button button-small" type="button" data-agenda-new="lembrete">+ Lembrete</button><button class="button button-small button-outline" type="button" data-agenda-new="compromisso">+ Compromisso</button></div>${message}${status}${agendaState === 'ready' ? `<h4 class="is-appointment">Compromissos da equipe</h4>${list(appointments,'Nenhum compromisso neste dia.')}<h4 class="is-reminder">Seus lembretes (só você vê)</h4>${list(reminders,'Nenhum lembrete neste dia.')}` : ''}`;
  }

  function render(cards) {
    records = cards || [];
    const implementations = records.filter(card => card.tipo === 'implementacao');
    const [year,m] = month.split('-').map(Number);
    const first = new Date(year,m-1,1).getDay();
    const count = new Date(year,m,0).getDate();
    const days = new Map();
    for (const card of implementations) {
      const key = card.data_prevista_implementacao;
      if (key && key.startsWith(month)) days.set(key,[...(days.get(key)||[]),card]);
    }
    // OS com entrega marcada (qualquer tipo), contadas em azul.
    const deliveries = new Map();
    for (const card of records) {
      const key = String(card.data_prevista_entrega || '').slice(0,10);
      if (key && key.startsWith(month)) deliveries.set(key,[...(deliveries.get(key)||[]),card]);
    }
    const free = holidays(year);
    const plural = (n, one, many) => `${n} ${n===1?one:many}`;
    const implLabel = n => plural(n,'locação','locações');
    const delivLabel = n => plural(n,'entrega','entregas');
    const badge = (n, cls, one, many) => n ? `<span class="os-calendar-count ${cls}" title="${plural(n,one,many)}">${n}<em> ${n===1?one:many}</em></span>` : '';
    const cells = Array.from({length:first}, () => '<span class="os-calendar-blank" aria-hidden="true"></span>');
    for (let day=1;day<=count;day++) {
      const key=dayKey(year,m,day), total=(days.get(key)||[]).length, deliv=(deliveries.get(key)||[]).length;
      const items=link?dayItems(key):[], appts=items.filter(row=>row.tipo==='compromisso').length, rems=items.length-appts;
      const off=free.get(key)||[];
      const any=total||deliv||items.length;
      const counts = any
        ? badge(total,'is-impl','locação','locações')+badge(deliv,'is-delivery','entrega','entregas')+badge(appts,'is-appointment','compromisso','compromissos')+badge(rems,'is-reminder','lembrete','lembretes')
        : '<span>0</span>';
      const names=off.map(item=>item.name).join(', ');
      const label=[`${day}/${m}/${year}: ${implLabel(total)}`,delivLabel(deliv),...(link?[plural(appts,'compromisso','compromissos'),plural(rems,'lembrete','lembretes')]:[]),...off.map(item=>`${item.name}, ${item.note}`)].join(', ');
      cells.push(`<button type="button" data-calendar-day="${key}" class="os-calendar-day ${any?'has-events':''} ${off.length?'is-holiday':''}" aria-pressed="${selected===key}" aria-label="${esc(label)}"><b>${day}</b>${off.length?`<small class="os-calendar-holiday" title="${esc(names)}">${esc(names)}</small>`:''}${counts}</button>`);
    }
    const chosen=days.get(selected)||[];
    const chosenDeliv=deliveries.get(selected)||[];
    const chosenOff=free.get(selected)||[];
    const line=card=>`<p><strong>OS ${esc(card.numero_os)}</strong> · ${esc(card.cliente_nome||'Cliente não informado')} · ${esc(card.equipamento||'Equipamento não informado')} · ${esc(card.responsavel||'Sem responsável')}</p>`;
    const holidayHTML=chosenOff.length?`<h4 class="is-holiday-title">Feriados e datas da cidade</h4>${chosenOff.map(item=>`<p><strong>${esc(item.name)}</strong> · ${esc(item.note)}</p>`).join('')}`:'';
    return `<section id="implementation-calendar" class="os-calendar" aria-label="Calendário de locações, entregas e agenda"><header><div><h2>Calendário</h2><p>${implementations.filter(card=>!card.data_prevista_implementacao).length} locação(ões) sem data prevista.</p><p class="os-calendar-legend"><span class="os-calendar-count is-impl">Locação</span><span class="os-calendar-count is-delivery">Entregas</span>${link?'<span class="os-calendar-count is-appointment">Compromissos</span><span class="os-calendar-count is-reminder">Lembretes</span>':''}<span class="os-calendar-count is-holiday-title">Feriado ou aniversário de cidade</span></p></div><label>Mês<input type="month" id="implementation-month" value="${month}" aria-label="Mês do calendário"></label></header><div class="os-calendar-grid">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(day=>`<strong>${day}</strong>`).join('')}${cells.join('')}</div>${selected.startsWith(month)?`<div class="os-calendar-agenda" role="status"><h3>${brDay(selected)}</h3>${holidayHTML}${agendaHTML(link?dayItems(selected):[])}<h4 class="is-impl">${implLabel(chosen.length)}</h4>${chosen.length?chosen.map(line).join(''):'<p>Nenhuma locação agendada neste dia.</p>'}<h4 class="is-delivery">${delivLabel(chosenDeliv.length)}</h4>${chosenDeliv.length?chosenDeliv.map(line).join(''):'<p>Nenhuma entrega marcada neste dia.</p>'}</div>`:'<p class="os-calendar-agenda">Clique em um dia para ver os detalhes.</p>'}</section>`;
  }
  function repaint() {
    const host=document.getElementById('implementation-calendar');
    if(!host)return;
    const active=document.activeElement, focusDay=host.contains(active)?active.dataset?.calendarDay:null;
    // Não troca o seletor de mês enquanto a pessoa digita nele.
    if(active?.id==='implementation-month'&&active.value!==month)return;
    host.outerHTML=render(records);
    if(focusDay)document.querySelector(`[data-calendar-day="${focusDay}"]`)?.focus({preventScroll:true});
  }

  // ---- Janela de cadastro (fora do quadro: atualizar a tela não apaga o que foi digitado) ----
  function openForm(tipo, row) {
    closeDialogs();
    const reminder = tipo === 'lembrete';
    const start = row ? localOf(row.inicio) : `${selected}T09:00`;
    const linked = cardOf(row?.request_id);
    const people = [...new Set(records.map(card => String(card.responsavel||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const dialog = document.createElement('dialog');
    dialog.className = 'agenda-dialog';
    dialog.setAttribute('aria-labelledby','agenda-form-title');
    dialog.innerHTML = `<form class="agenda-form" novalidate><h3 id="agenda-form-title">${row?'Editar':'Novo'} ${reminder?'lembrete':'compromisso'}</h3><p>${reminder?'Só você vê este lembrete. O aviso aparece na tela com o painel aberto.':'Toda a equipe com acesso ao painel vê este compromisso.'}</p>
      ${reminder?`<label>Texto do lembrete<textarea name="titulo" rows="3" maxlength="500" required>${esc(row?.titulo)}</textarea></label>`:`<label>Título<input name="titulo" maxlength="200" value="${esc(row?.titulo)}" required></label>`}
      <div class="agenda-form-row"><label>Dia<input type="date" name="dia" min="2000-01-01" max="2100-12-31" value="${start.slice(0,10)}" required></label><label>${reminder?'Horário':'Início'}<input type="time" name="inicio" value="${start.slice(11)}" required></label>${reminder?'':`<label>Fim (opcional)<input type="time" name="fim" value="${row?.fim?localOf(row.fim).slice(11):''}"></label>`}</div>
      ${reminder?'':`<label>Responsável (opcional)<input name="responsavel" maxlength="120" list="agenda-people" value="${esc(row?.responsavel)}"></label><datalist id="agenda-people">${people.map(name=>`<option value="${esc(name)}"></option>`).join('')}</datalist><label>Número da OS (opcional)<input name="os" inputmode="numeric" value="${esc(linked?.numero_os)}"></label><label>Observação (opcional)<textarea name="observacao" rows="2" maxlength="1000">${esc(row?.observacao)}</textarea></label>`}
      <p class="agenda-notice" data-tone="error" role="alert" hidden></p><div class="agenda-add"><button class="button button-small" type="submit">Salvar</button><button class="button button-small button-outline" type="button" data-agenda-close>Voltar</button></div></form>`;
    dialog.addEventListener('close', () => dialog.remove());
    dialog.querySelector('form').addEventListener('submit', event => { event.preventDefault(); void submitForm(dialog, tipo, row, linked); });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('[name="titulo"]').focus();
  }
  function readForm(form, tipo, row, linked) {
    const value = name => String(form.elements[name]?.value || '').trim();
    const titulo = value('titulo'), dia = value('dia'), hour = value('inicio');
    if (!titulo) throw new Error(tipo==='lembrete'?'Escreva o texto do lembrete.':'Escreva o título do compromisso.');
    if (!/^(20\d{2}|2100)-\d{2}-\d{2}$/.test(dia)) throw new Error('Escolha um dia válido, entre 2000 e 2100.');
    if (!/^\d{2}:\d{2}$/.test(hour)) throw new Error('Informe o horário.');
    const inicio = isoOf(dia,hour);
    if (tipo==='lembrete') {
      const same = row && Date.parse(row.inicio) === Date.parse(inicio);
      if (!same && Date.parse(inicio) <= Date.now()) throw new Error('Escolha um dia e horário no futuro.');
      return {titulo, inicio};
    }
    const end = value('fim');
    if (end && end <= hour) throw new Error('O fim precisa ser depois do início.');
    const os = value('os');
    let request_id = null;
    if (row?.request_id && os === String(linked?.numero_os ?? '')) request_id = row.request_id;
    else if (os) {
      const card = records.find(item => String(item.numero_os) === os);
      if (!card) throw new Error(`A OS ${os} não foi encontrada no painel.`);
      request_id = card.request_id;
    }
    return {titulo, inicio, fim: end ? isoOf(dia,end) : null, responsavel: value('responsavel')||null, observacao: value('observacao')||null, request_id};
  }
  async function submitForm(dialog, tipo, row, linked) {
    const form = dialog.querySelector('form'), error = form.querySelector('[role="alert"]'), button = form.querySelector('[type="submit"]');
    const fail = text => { error.textContent = text; error.hidden = false; };
    if (button.disabled) return;
    error.hidden = true;
    let values;
    try { values = readForm(form, tipo, row, linked); } catch (problem) { fail(problem.message); return; }
    button.disabled = true;
    const day = form.elements.dia.value, previous = {month, selected};
    month = day.slice(0,7); selected = day;
    const problem = await save(row?.id, row ? values : {tipo, ...values}, `${tipo==='lembrete'?'Lembrete':'Compromisso'} salvo em ${brDay(day)}.`);
    button.disabled = false;
    if (problem) { ({month, selected} = previous); notice = null; void load(); fail(problem); return; }
    dialog.close();
  }

  // ---- Aviso na hora marcada ----
  function checkDue() {
    if (!visible() || agendaState !== 'ready') return;
    if (document.querySelector('dialog[open]') || document.getElementById('real-reminder-popup')) return;
    const row = ownReminders.find(item => Date.parse(item.inicio) <= Date.now() && !shown.has(`${item.id}|${item.inicio}`) && !saving.has(item.id));
    if (!row) return;
    shown.add(`${row.id}|${row.inicio}`);
    const local = localOf(row.inicio);
    const dialog = document.createElement('dialog');
    dialog.className = 'agenda-dialog';
    dialog.setAttribute('aria-labelledby','agenda-due-title');
    dialog.innerHTML = `<div class="agenda-form"><h3 id="agenda-due-title">Lembrete · ${brDay(local.slice(0,10))} às ${local.slice(11)}</h3><p class="agenda-note">${esc(row.titulo)}</p><div class="agenda-add"><button class="button button-small" type="button" data-agenda-due="done">Concluir</button><button class="button button-small button-outline" type="button" data-agenda-due="snooze">Lembrar em 10 min</button><button class="button button-small button-outline" type="button" data-agenda-close>Fechar</button></div><small>Fechar mantém o lembrete ativo; ele volta a aparecer quando você abrir o painel de novo.</small></div>`;
    dialog.addEventListener('close', () => { dialog.remove(); setTimeout(checkDue, 300); });
    dialog.addEventListener('click', event => {
      const action = event.target.closest('[data-agenda-due]')?.dataset.agendaDue;
      if (!action) return;
      dialog.close();
      void (action === 'done' ? save(row.id,{status:'concluido'},'Lembrete concluído.') : save(row.id,{inicio:new Date(Date.now()+SNOOZE_MS).toISOString()},'Lembrete adiado em 10 minutos.'));
    });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  document.addEventListener('change', event=>{if(event.target.id==='implementation-month' && /^20\d{2}-\d{2}$/.test(event.target.value)){month=event.target.value;selected='';notice=null;repaint();void load();}});
  document.addEventListener('click', event=>{
    const hit=selector=>event.target.closest?.(selector);
    const day=hit('[data-calendar-day]');
    if(day){selected=day.dataset.calendarDay;notice=null;repaint();document.querySelector(`[data-calendar-day="${selected}"]`)?.focus({preventScroll:true});return;}
    const close=hit('[data-agenda-close]');
    if(close){close.closest('dialog')?.close();return;}
    if(!link)return;
    const create=hit('[data-agenda-new]');
    if(create){openForm(create.dataset.agendaNew);return;}
    if(hit('[data-agenda-reload]')){agendaState='loading';repaint();void load();return;}
    const edit=hit('[data-agenda-edit]');
    if(edit){const row=itemById(edit.dataset.agendaEdit);if(row)openForm(row.tipo,row);return;}
    const change=hit('[data-agenda-status]');
    if(change){
      const row=itemById(change.dataset.agendaId), status=change.dataset.agendaStatus;
      if(!row)return;
      if(status==='cancelado'&&!window.confirm(`Cancelar "${row.titulo}"? O item sai do calendário${row.tipo==='compromisso'?' de toda a equipe':''}.`))return;
      const name=row.tipo==='lembrete'?'Lembrete':'Compromisso';
      void save(row.id,{status},`${name} ${{ativo:'reaberto',concluido:'concluído',cancelado:'cancelado'}[status]}.`);
    }
  });
  window.BlendersCalendar={render,connect,disconnect,refresh:()=>void load(),holidays};
})();
