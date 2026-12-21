(() => {
  'use strict';
  const WEB_ORDER_WEBHOOK = 'https://n8n.smartdatatech.com.br/webhook/blender-expert-web-order-v1';
  const WEB_CUSTOMER_WEBHOOK = 'https://n8n.smartdatatech.com.br/webhook/blender-expert-web-customer-v1';
  const CUSTOMER_LOOKUP_WEBHOOK = 'https://n8n.smartdatatech.com.br/webhook/blender-expert-web-customer-lookup-v1';
  const REQUEST_ID_KEY = 'expert-blenders-web-order-pending-id';
  const SUBMITTED_AT_KEY = 'expert-blenders-web-order-pending-submitted-at';
  const REQUEST_OWNER_KEY = 'expert-blenders-web-order-pending-owner';
  const digits = value => String(value || '').replace(/\D/g, '');
  const normalizeWhatsapp = value => {
    let phone = digits(value);
    if (phone.startsWith('00')) phone = phone.slice(2);
    if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
    return phone;
  };
  function validDocument(value) {
    const doc = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^\d{11}$/.test(doc)) {
      if (/^(\d)\1{10}$/.test(doc)) return false;
      const dv = (base, weights) => {
        const r = [...base].reduce((sum, n, i) => sum + Number(n) * weights[i], 0) % 11;
        return String(r < 2 ? 0 : 11 - r);
      };
      return doc[9] === dv(doc.slice(0, 9), [10,9,8,7,6,5,4,3,2]) && doc[10] === dv(doc.slice(0, 10), [11,10,9,8,7,6,5,4,3,2]);
    }
    if (!/^[A-Z0-9]{12}\d{2}$/.test(doc) || new Set(doc.slice(0, 12)).size === 1) return false;
    const dv = (base, weights) => {
      const total = [...base].reduce((sum, c, i) => sum + (c.charCodeAt(0) - 48) * weights[i], 0);
      const r = total % 11;
      return String(r < 2 ? 0 : 11 - r);
    };
    const a = dv(doc.slice(0, 12), [5,4,3,2,9,8,7,6,5,4,3,2]);
    const b = dv(doc.slice(0, 12) + a, [6,5,4,3,2,9,8,7,6,5,4,3,2]);
    return doc.slice(12) === a + b;
  }
  // O protocolo pendente só vale para o mesmo cliente e a mesma máquina: repetir o envio mantém o
  // protocolo (a fila não cria OS dupla) e um pedido diferente recebe outro. Guarda só um resumo, sem o CPF/CNPJ.
  function requestOwner(...values) {
    let hash = 2166136261;
    for (const ch of JSON.stringify(values.map(value => String(value || '').trim().replace(/\s+/g, ' ').toUpperCase()))) {
      hash = Math.imul(hash ^ ch.codePointAt(0), 16777619);
    }
    return (hash >>> 0).toString(36);
  }
  function setStatus(box, message, kind = 'error') {
    box.textContent = message;
    box.dataset.kind = kind;
  }
  function markInvalid(form, field) {
    form.querySelectorAll('[aria-invalid="true"]').forEach(el => el.removeAttribute('aria-invalid'));
    if (field && field.type !== 'checkbox') field.setAttribute('aria-invalid', 'true');
  }
  document.addEventListener('input', event => {
    if (event.target.getAttribute?.('aria-invalid') === 'true' && event.target.validity?.valid) event.target.removeAttribute('aria-invalid');
  });
  function firstInvalidMessage(form) {
    const field = [...form.elements].find(el => el.willValidate && !el.validity.valid);
    if (!field) return null;
    const label = field.type === 'checkbox' ? 'Autorização de uso dos dados' :
      (field.closest('label')?.querySelector('.request-field-label')?.textContent || field.name).replace(/\*/g, '').trim();
    return { field, message: field.validity.valueMissing ? `Preencha o campo obrigatório: ${label}.` : `Confira o campo ${label}: ${field.validationMessage}` };
  }
  function syncPersonFields(form) {
    const type = form.querySelector('[name="tipo_pessoa"]')?.value || '';
    form.querySelectorAll('[data-person-fields="fisica"]').forEach(el => { el.hidden = type !== 'Física'; });
    form.querySelectorAll('[data-person-fields="juridica"]').forEach(el => { el.hidden = type !== 'Jurídica'; });
  }
  document.addEventListener('change', event => {
    const form = event.target.closest?.('#new-customer-form');
    if (form && event.target.name === 'tipo_pessoa') syncPersonFields(form);
  });
  document.addEventListener('input', event => {
    const form = event.target.closest?.('#new-customer-form');
    if (form && event.target.name === 'cliente_documento') {
      const docLength = digits(event.target.value).length;
      const type = form.elements.tipo_pessoa;
      if (!type.value && (docLength === 11 || docLength === 14)) type.value = docLength === 11 ? 'Física' : 'Jurídica';
      syncPersonFields(form);
    }
  });
  // Consulta do cadastro ao sair do campo CPF/CNPJ. Só informa: nunca bloqueia o envio,
  // e qualquer falha da consulta é ignorada (o n8n valida de novo ao receber o pedido).
  let lookupController = null;
  let lastLookup = '';
  function lookupBox(input) {
    let box = input.parentElement.querySelector('.request-lookup');
    if (!box) {
      box = document.createElement('small');
      box.className = 'request-lookup';
      box.setAttribute('aria-live', 'polite');
      input.insertAdjacentElement('afterend', box);
    }
    return box;
  }
  function showLookup(box, kind, message, withSignup = false) {
    box.textContent = message;
    box.dataset.kind = kind;
    box.hidden = !message;
    if (withSignup) {
      const embed = new URLSearchParams(location.search).get('embed') === '1' ? '?embed=1' : '';
      box.insertAdjacentHTML('beforeend', ` <a href="/${embed}#/clientes/novo">Faça seu cadastro aqui</a> ou fale com a equipe pelo WhatsApp (11) 91000-4223.`);
    }
  }
  async function lookupCustomer(input) {
    const doc = String(input.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const box = lookupBox(input);
    if (doc === lastLookup) return;
    lastLookup = doc;
    lookupController?.abort();
    if (!doc) { showLookup(box, '', ''); return; }
    if (!validDocument(doc)) { showLookup(box, 'error', 'Confira o CPF ou CNPJ informado.'); return; }
    showLookup(box, 'info', 'Consultando cadastro…');
    lookupController = new AbortController();
    const signal = AbortSignal.any ? AbortSignal.any([lookupController.signal, AbortSignal.timeout(15000)]) : lookupController.signal;
    try {
      const response = await fetch(CUSTOMER_LOOKUP_WEBHOOK, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente_documento: doc }), credentials: 'omit', redirect: 'error', signal
      });
      const result = await response.json().catch(() => ({}));
      if (doc !== lastLookup) return;
      if (result.status === 'found') showLookup(box, 'success', `✓ Cadastro encontrado${result.nome ? `: ${result.nome}` : ''}.`);
      else if (result.status === 'not_found') showLookup(box, 'error', 'CPF/CNPJ não localizado no cadastro.', true);
      else if (['inactive', 'review', 'invalid_document'].includes(result.status)) showLookup(box, result.status === 'invalid_document' ? 'error' : 'warn', result.message || '');
      else showLookup(box, '', '');
    } catch (error) {
      if (error.name !== 'AbortError' && doc === lastLookup) { showLookup(box, '', ''); lastLookup = ''; }
    }
  }
  document.addEventListener('focusout', event => {
    if (event.target.name === 'cliente_documento' && event.target.closest?.('#request-form')) lookupCustomer(event.target);
  });
  document.addEventListener('input', event => {
    if (event.target.name !== 'cliente_documento' || !event.target.closest?.('#request-form')) return;
    const box = event.target.parentElement.querySelector('.request-lookup');
    if (box && box.dataset.kind !== 'info') { showLookup(box, '', ''); lastLookup = ''; }
  });

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'new-customer-form') {
      event.preventDefault();
      const status = form.querySelector('#new-customer-status');
      const button = form.querySelector('button[type="submit"]');
      status.textContent = '';
      const invalidField = [...form.elements].find(field => field.willValidate && !field.validity.valid);
      if (invalidField) {
        const label = invalidField.type === 'checkbox' ? 'Autorização de uso dos dados' :
          (invalidField.closest('label')?.querySelector('.request-field-label')?.textContent || invalidField.name).replace(/\*/g, '').trim();
        setStatus(status, invalidField.validity.valueMissing
          ? `Preencha o campo obrigatório: ${label}.`
          : `Confira o campo ${label}: ${invalidField.validationMessage}`);
        invalidField.focus();
        form.reportValidity();
        return;
      }
      if (form.elements.website.value.trim()) return;

      const data = new FormData(form);
      const documentId = String(data.get('cliente_documento') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const whatsapp = normalizeWhatsapp(data.get('whatsapp'));
      const cep = digits(data.get('endereco_cep'));
      const cidade = String(data.get('endereco_cidade') || '').trim();
      const estado = String(data.get('endereco_estado') || '').trim().toUpperCase();
      if (!validDocument(documentId)) {
        setStatus(status, 'Confira o CPF ou CNPJ informado.');
        form.elements.cliente_documento.focus();
        return;
      }
      if (!/^55\d{10,11}$/.test(whatsapp)) {
        setStatus(status, 'Informe um WhatsApp válido com DDD.');
        form.elements.whatsapp.focus();
        return;
      }
      if (!/^\d{8}$/.test(cep)) {
        setStatus(status, 'Informe um CEP válido com 8 números.');
        form.elements.endereco_cep.focus();
        return;
      }
      if (cidade.length < 2) {
        setStatus(status, 'Informe a cidade do endereço.');
        form.elements.endereco_cidade.focus();
        return;
      }
      if (!/^[A-Z]{2}$/.test(estado)) {
        setStatus(status, 'Informe a sigla do estado com 2 letras.');
        form.elements.endereco_estado.focus();
        return;
      }

      const payload = {
        ambiente: 'producao',
        source: 'site_manus',
        form_version: '1.1.0',
        request_id: `cliente-web-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`,
        website: String(data.get('website') || '').trim(),
        tipo_pessoa: String(data.get('tipo_pessoa') || ''),
        cliente_documento: documentId,
        cliente_nome: String(data.get('cliente_nome') || '').trim(),
        nome_fantasia: String(data.get('nome_fantasia') || '').trim(),
        email: String(data.get('email') || '').trim().toLowerCase(),
        whatsapp,
        telefone_comercial: String(data.get('telefone_comercial') || '').trim(),
        data_nascimento: String(data.get('data_nascimento') || ''),
        rg: String(data.get('rg') || '').trim(),
        inscricao_estadual: String(data.get('inscricao_estadual') || '').trim(),
        inscricao_municipal: String(data.get('inscricao_municipal') || '').trim(),
        inscricao_suframa: String(data.get('inscricao_suframa') || '').trim(),
        indicador_inscricao_estadual: String(data.get('indicador_inscricao_estadual') || ''),
        optante_simples: String(data.get('optante_simples') || ''),
        endereco_cep: cep,
        endereco_logradouro: String(data.get('endereco_logradouro') || '').trim(),
        endereco_numero: String(data.get('endereco_numero') || '').trim(),
        endereco_complemento: String(data.get('endereco_complemento') || '').trim(),
        endereco_bairro: String(data.get('endereco_bairro') || '').trim(),
        endereco_cidade: cidade,
        endereco_estado: estado,
        endereco_pais: String(data.get('endereco_pais') || 'Brasil').trim(),
        email_cobranca: String(data.get('email_cobranca') || '').trim().toLowerCase(),
        whatsapp_cobranca: String(data.get('whatsapp_cobranca') || '').trim(),
        contato_adicional_nome: String(data.get('contato_adicional_nome') || '').trim(),
        contato_adicional_cargo: String(data.get('contato_adicional_cargo') || '').trim(),
        contato_adicional_email: String(data.get('contato_adicional_email') || '').trim().toLowerCase(),
        contato_adicional_celular: String(data.get('contato_adicional_celular') || '').trim(),
        contato_adicional_comercial: String(data.get('contato_adicional_comercial') || '').trim(),
        consent_cadastro: data.get('consent_cadastro') === 'on'
      };

      button.disabled = true;
      button.textContent = 'Enviando cadastro…';
      let result = {};
      try {
        const response = await fetch(WEB_CUSTOMER_WEBHOOK, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload), credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(60000)
        });
        result = await response.json().catch(() => ({}));
        if (!response.ok || result.ok !== true) throw new Error(result.message || 'Não foi possível confirmar o cadastro.');
        setStatus(status, result.message || 'Cadastro recebido.', 'success');
        if (result.status === 'created' || result.status === 'already_registered') form.reset();
        syncPersonFields(form);
      } catch (error) {
        setStatus(status, result.message || (error.name === 'TimeoutError'
          ? 'O envio demorou. Fale com a equipe antes de enviar novamente.'
          : 'Não foi possível confirmar o cadastro. Tente novamente mais tarde ou fale com a equipe pelo WhatsApp +55 11 91000-4223.'));
      } finally {
        button.disabled = false;
        button.textContent = 'Solicitar cadastro';
      }
      return;
    }
    if (form.id !== 'request-form') return;
    event.preventDefault();
    const status = form.querySelector('#form-status');
    const button = form.querySelector('#submit-button');
    status.textContent = '';
    const invalid = firstInvalidMessage(form);
    if (invalid) {
      setStatus(status, invalid.message);
      markInvalid(form, invalid.field);
      invalid.field.focus();
      form.reportValidity();
      return;
    }
    markInvalid(form, null);
    if (form.elements.website.value.trim()) return;
    const data = new FormData(form);
    const documentId = String(data.get('cliente_documento') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const whatsapp = normalizeWhatsapp(data.get('whatsapp'));
    if (!validDocument(documentId)) {
      setStatus(status, 'Confira o CPF ou CNPJ informado.');
      markInvalid(form, form.elements.cliente_documento);
      form.elements.cliente_documento.focus();
      return;
    }
    if (!/^55\d{10,11}$/.test(whatsapp)) {
      setStatus(status, 'Informe um WhatsApp válido com DDD.');
      markInvalid(form, form.elements.whatsapp);
      form.elements.whatsapp.focus();
      return;
    }
    const owner = requestOwner(documentId, data.get('equipamento'), data.get('serie'), data.get('marca'), data.get('modelo'));
    const samePending = sessionStorage.getItem(REQUEST_OWNER_KEY) === owner;
    const pendingId = (samePending && sessionStorage.getItem(REQUEST_ID_KEY)) || `web-${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
    const payload = {
      request_id: pendingId,
      website: String(data.get('website') || '').trim(),
      // Compatível com o validador atual da fila; o n8n grava a origem analítica como "web" no painel.
      source: 'site_manus',
      form_version: '1.0.0',
      solicitante_nome: String(data.get('solicitante_nome') || '').trim(),
      cliente_documento: documentId,
      email: String(data.get('email') || '').trim().toLowerCase(),
      whatsapp,
      equipamento: String(data.get('equipamento') || '').trim(),
      serie: String(data.get('serie') || '').trim(),
      marca: String(data.get('marca') || '').trim(),
      modelo: String(data.get('modelo') || '').trim(),
      defeito: String(data.get('defeito') || '').trim(),
      consent: data.get('consent') === 'on',
      confirmado: true,
      consent_text_version: 'assistencia-web-2026-11-25',
      submitted_at: (samePending && sessionStorage.getItem(SUBMITTED_AT_KEY)) || new Date().toISOString()
    };
    sessionStorage.setItem(REQUEST_ID_KEY, pendingId);
    sessionStorage.setItem(SUBMITTED_AT_KEY, payload.submitted_at);
    sessionStorage.setItem(REQUEST_OWNER_KEY, owner);
    button.disabled = true;
    button.textContent = 'Enviando…';
    let result = {};
    try {
      const response = await fetch(WEB_ORDER_WEBHOOK, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload), credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(60000)
      });
      result = await response.json().catch(() => ({}));
      if (!response.ok || result.ok !== true) throw new Error(result.message || 'O sistema não confirmou o recebimento.');
      form.hidden = true;
      document.querySelector('#request-protocol').textContent = result.request_id || pendingId;
      if (result.message) document.querySelector('#success-message').textContent = result.message;
      document.querySelector('#success-panel').hidden = false;
      sessionStorage.removeItem(REQUEST_ID_KEY);
      sessionStorage.removeItem(SUBMITTED_AT_KEY);
      sessionStorage.removeItem(REQUEST_OWNER_KEY);
      document.querySelector('#success-panel').focus();
    } catch (error) {
      const notFound = ['not_found', 'customer_not_found', 'cadastro_nao_identificado'].includes(String(result.status || '').toLowerCase());
      if (notFound) {
        setStatus(status, 'Cadastro não identificado. Confira o CPF ou CNPJ informado. ');
        const embed = new URLSearchParams(location.search).get('embed') === '1' ? '?embed=1' : '';
        status.insertAdjacentHTML('beforeend', `Ainda não é cliente? <a href="/${embed}#/clientes/novo">Faça seu cadastro aqui</a> ou fale com a equipe pelo WhatsApp (11) 91000-4223.`);
        markInvalid(form, form.elements.cliente_documento);
      } else {
        setStatus(status, result.message || (error.name === 'TimeoutError'
          ? 'O envio demorou. Confira se recebeu confirmação antes de tentar novamente.'
          : 'Não foi possível confirmar o envio. Tente novamente em instantes ou fale com a equipe pelo WhatsApp.'));
      }
    } finally {
      button.disabled = false;
      button.textContent = 'Enviar solicitação';
    }
  });
})();
