(() => {
  'use strict';
  const states = new WeakMap();
  const fields = {endereco_logradouro:'logradouro',endereco_bairro:'bairro',endereco_cidade:'localidade',endereco_estado:'uf'};
  const digits = value => String(value || '').replace(/\D/g, '');
  function state(form) {
    if (!states.has(form)) states.set(form, {timer:null,controller:null,version:0,filled:{},last:''});
    return states.get(form);
  }
  function message(form, text) {
    const box = form.querySelector('#cep-status');
    if (box) box.textContent = text;
  }
  async function lookup(form, force = false) {
    const cep = digits(form.elements.endereco_cep.value);
    const s = state(form);
    if (!/^\d{8}$/.test(cep)) {
      message(form, cep ? 'Informe um CEP com 8 dígitos ou preencha o endereço manualmente.' : 'Ao informar o CEP, consultaremos rua, bairro, cidade e UF no ViaCEP.');
      return;
    }
    if (!force && s.last === cep) return;
    s.last = cep;
    const version = ++s.version;
    s.controller?.abort();
    const controller = new AbortController(); s.controller = controller;
    const before = Object.fromEntries(Object.keys(fields).map(name => [name, form.elements[name].value]));
    form.elements.endereco_cep.value = cep.slice(0,5) + '-' + cep.slice(5);
    message(form, 'Consultando CEP… Você também pode preencher o endereço manualmente.');
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
      if (!response.ok) throw new Error('Serviço indisponível');
      const address = await response.json();
      if (version !== s.version || !form.isConnected || digits(form.elements.endereco_cep.value) !== cep) return;
      if (address.erro || digits(address.cep) !== cep) {
        s.last = '';
        message(form, 'CEP não encontrado. Confira os dígitos ou preencha o endereço manualmente.');
        return;
      }
      for (const [name,key] of Object.entries(fields)) {
        const field = form.elements[name];
        if (field.value !== before[name]) continue;
        // Preserve endereço manual existente; substitua somente campos vazios ou preenchidos pela consulta anterior.
        if (field.value.trim() && field.value !== s.filled[name]) continue;
        const value = String(address[key] || '').trim().slice(0, field.maxLength > 0 ? field.maxLength : 200);
        field.value = value; s.filled[name] = value;
      }
      message(form, 'CEP consultado. Confira o endereço e informe número e complemento. Todos os campos continuam editáveis.');
    } catch {
      if (version !== s.version || !form.isConnected) return;
      s.last = '';
      message(form, 'Não foi possível consultar o CEP. Preencha o endereço manualmente ou clique em Buscar CEP para tentar novamente.');
    } finally {
      clearTimeout(timeout);
      if (s.controller === controller) s.controller = null;
    }
  }
  document.addEventListener('input', event => {
    if (event.target.name !== 'endereco_cep') return;
    const form = event.target.closest('#new-customer-form'); if (!form) return;
    const s = state(form); clearTimeout(s.timer); ++s.version; s.controller?.abort(); s.last = '';
    for (const name of Object.keys(fields)) {
      const field = form.elements[name];
      if (s.filled[name] && field.value === s.filled[name]) field.value = '';
    }
    s.filled = {};
    if (digits(event.target.value).length === 8) s.timer = setTimeout(() => void lookup(form), 350);
    else message(form, 'Informe um CEP com 8 dígitos. O endereço também pode ser preenchido manualmente.');
  });
  document.addEventListener('focusout', event => {
    if (event.target.name !== 'endereco_cep') return;
    const form = event.target.closest('#new-customer-form'); if (!form) return;
    clearTimeout(state(form).timer); void lookup(form);
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-cep-search]')) return;
    const form = event.target.closest('#new-customer-form'); if (!form) return;
    clearTimeout(state(form).timer); void lookup(form, true);
  });

  const cardStates = new WeakMap();
  const cardFieldNames = ['cliente_endereco','cliente_cidade','cliente_estado'];
  const cardState = card => {
    if (!cardStates.has(card)) cardStates.set(card, {timer:null,controller:null,version:0,last:'',filled:{},promise:null});
    return cardStates.get(card);
  };
  const cardField = (card, name) => card.querySelector(`[data-real-field="${name}"], [data-orders-field="${name}"]`);
  const cardMessage = (card, text) => {
    const status = card.querySelector('[data-cep-card-status]');
    if (status) status.textContent = text;
  };
  async function lookupCard(card, force = false) {
    const cepField = cardField(card, 'cliente_cep');
    if (!cepField) return;
    const cep = digits(cepField.value);
    const s = cardState(card);
    if (!/^\d{8}$/.test(cep)) {
      cardMessage(card, cep ? 'CEP incompleto. Informe 8 dígitos ou preencha o endereço manualmente.' : 'Informe o CEP para preencher endereço, cidade e UF.');
      if (!cep) card.dispatchEvent(new CustomEvent('expertblenders:cep-autofilled', {bubbles:true,detail:{fields:{cliente_cep:''}}}));
      return;
    }
    if (s.promise && s.last === cep) return s.promise;
    if (!force && s.last === cep) return;
    s.last = cep;
    const version = ++s.version;
    s.controller?.abort();
    const controller = new AbortController(); s.controller = controller;
    const before = Object.fromEntries(cardFieldNames.map(name => [name, cardField(card,name)?.value || '']));
    const beforeCep = digits(cepField.value);
    cardMessage(card, 'Consultando CEP…');
    const timeout = setTimeout(() => controller.abort(), 8000);
    s.promise = (async () => {
      let fields = {cliente_cep:cep};
      try {
        const response = await fetch(`https://viacep.com.br/ws/${cep}/json/`, {signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if (!response.ok) throw new Error('Serviço indisponível');
        const address = await response.json();
        if (version !== s.version || !card.isConnected || digits(cepField.value) !== cep) return;
        if (address.erro || digits(address.cep) !== cep) {
          s.last = '';
          cardMessage(card, 'CEP não encontrado. Confira os dígitos ou preencha o endereço manualmente.');
        } else {
          const values = {
            cliente_endereco:[address.logradouro,address.bairro].map(value => String(value || '').trim()).filter(Boolean).join(', '),
            cliente_cidade:String(address.localidade || '').trim(),
            cliente_estado:String(address.uf || '').trim().toUpperCase()
          };
          for (const name of cardFieldNames) {
            const field = cardField(card,name);
            if (!field || field.value !== before[name] || (field.value.trim() && field.value !== s.filled[name])) continue;
            const value = values[name].slice(0, field.maxLength > 0 ? field.maxLength : 500);
            if (!value) continue;
            field.value = value;
            s.filled[name] = value;
            fields[name] = value;
          }
          cardMessage(card, 'CEP consultado. Confira o endereço e complete número e complemento, se necessário.');
        }
        if (digits(cepField.value) !== beforeCep) return;
        cepField.value = `${cep.slice(0,5)}-${cep.slice(5)}`;
        card.dispatchEvent(new CustomEvent('expertblenders:cep-autofilled', {bubbles:true,detail:{fields}}));
      } catch {
        if (version !== s.version || !card.isConnected) return;
        s.last = '';
        cardMessage(card, 'Não foi possível consultar o CEP. Tente novamente ou preencha o endereço manualmente.');
        if (digits(cepField.value) === cep) {
          cepField.value = `${cep.slice(0,5)}-${cep.slice(5)}`;
          card.dispatchEvent(new CustomEvent('expertblenders:cep-autofilled', {bubbles:true,detail:{fields}}));
        }
      } finally {
        clearTimeout(timeout);
        if (s.controller === controller) s.controller = null;
        s.promise = null;
      }
    })();
    return s.promise;
  }
  document.addEventListener('input', event => {
    if (!event.target.matches('[data-real-field="cliente_cep"], [data-orders-field="cliente_cep"]')) return;
    const card = event.target.closest('[data-real-card]');
    if (!card) return;
    const s = cardState(card);
    clearTimeout(s.timer); ++s.version; s.controller?.abort(); s.promise = null; s.last = '';
    for (const name of cardFieldNames) {
      const field = cardField(card,name);
      if (field && s.filled[name] && field.value === s.filled[name]) field.value = '';
    }
    s.filled = {};
    if (digits(event.target.value).length === 8) s.timer = setTimeout(() => void lookupCard(card), 350);
  });
  document.addEventListener('change', event => {
    if (!event.target.matches('[data-real-field="cliente_cep"], [data-orders-field="cliente_cep"]')) return;
    const card = event.target.closest('[data-real-card]');
    if (card) { clearTimeout(cardState(card).timer); void lookupCard(card); }
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-cep-card-search]')) return;
    const card = event.target.closest('[data-real-card]');
    if (card) { clearTimeout(cardState(card).timer); void lookupCard(card, true); }
  });
})();
