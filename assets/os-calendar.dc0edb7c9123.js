(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let month = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(new Date());
  // Abre já com o dia de hoje selecionado (fuso de São Paulo).
  let selected = new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Sao_Paulo'}).format(new Date());
  let records = [];
  const dayKey = (year, m, day) => `${year}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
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
    const cells = Array.from({length:first}, () => '<span class="os-calendar-blank" aria-hidden="true"></span>');
    for (let day=1;day<=count;day++) {
      const key=dayKey(year,m,day), total=(days.get(key)||[]).length;
      cells.push(`<button type="button" data-calendar-day="${key}" class="os-calendar-day ${total?'has-events':''}" aria-pressed="${selected===key}" aria-label="${day}/${m}/${year}: ${total} ${total===1?'implementação':'implementações'}"><b>${day}</b><span>${total ? `${total} ${total===1?'implementação':'implementações'}` : '0'}</span></button>`);
    }
    const chosen=days.get(selected)||[];
    return `<section id="implementation-calendar" class="os-calendar" aria-label="Calendário de implementações"><header><div><h2>Calendário de implementações</h2><p>${implementations.filter(card=>!card.data_prevista_implementacao).length} implementação(ões) sem data prevista.</p></div><label>Mês<input type="month" id="implementation-month" value="${month}" aria-label="Mês do calendário de implementações"></label></header><div class="os-calendar-grid">${['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map(day=>`<strong>${day}</strong>`).join('')}${cells.join('')}</div>${selected.startsWith(month)?`<div class="os-calendar-agenda" role="status"><h3>${selected.split('-').reverse().join('/')}: ${chosen.length} implementação(ões)</h3>${chosen.length?chosen.map(card=>`<p><strong>OS ${esc(card.numero_os)}</strong> · ${esc(card.cliente_nome||'Cliente não informado')} · ${esc(card.equipamento||'Equipamento não informado')} · ${esc(card.responsavel||'Sem responsável')}</p>`).join(''):'<p>Nenhuma implementação agendada neste dia.</p>'}</div>`:''}</section>`;
  }
  function repaint() { const host=document.getElementById('implementation-calendar'); if(host) host.outerHTML=render(records); }
  document.addEventListener('change', event=>{if(event.target.id==='implementation-month' && /^\d{4}-\d{2}$/.test(event.target.value)){month=event.target.value;selected='';repaint();}});
  document.addEventListener('click', event=>{const day=event.target.closest?.('[data-calendar-day]');if(day){selected=day.dataset.calendarDay;repaint();}});
  window.BlendersCalendar={render};
})();
