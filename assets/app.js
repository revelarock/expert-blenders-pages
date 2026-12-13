const ASSETS = {
  logo: '/assets/img/expert-blenders-logo.webp',
  heroCoffee: '/assets/img/hero-coffee.webp',
  machine: '/assets/img/spidem-trevi.webp',
  coffeePour: '/assets/img/espresso-pour.webp',
  coffeeCounter: '/assets/img/coffee-counter.webp'
};

const PRODUCTS = [
  {
    id: 'spidem-trevi',
    brand: 'Spidem',
    name: 'Trevi',
    fullName: 'Spidem Trevi',
    subtitle: 'Máquina automática de café espresso',
    desc: 'A loja oficial descreve a Trevi como uma máquina automática para espresso, lungo e água quente, com moagem na hora e controles intuitivos.',
    category: 'Máquina automática de espresso',
    image: ASSETS.machine,
    imageAlt: 'Máquina automática de café espresso Spidem Trevi, fotografia oficial do produto.',
    saleListed: true,
    rentConfirmed: false,
    rentInquiryOnly: true,
    saleLabel: 'Sob consulta',
    rentLabel: 'Sob consulta · modalidade não confirmada',
    features: [
      ['Bebidas', 'Espresso, lungo e água quente'],
      ['Moagem', 'Na hora · 5 níveis'],
      ['Extração', 'Bomba 19 bar · thermoblock'],
      ['Operação', 'Funções automáticas']
    ],
    sourceUrl: 'https://www.expertblendersstore.com.br/produtos/maquina-spidem-trevi-jm38v/'
  }
];


const CONTACT_URL = 'https://wa.me/5511910004223';
let currentFilter = 'all';
let catalogSearch = '';
let catalogCategory = 'all';
const EMBED_MODE = new URLSearchParams(location.search).get('embed') === '1';
function routeHref(route) { return `/${EMBED_MODE ? '?embed=1' : ''}#/${route}`; }

function esc(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}
function normalize(value = '') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
}
function getProduct(id) { return PRODUCTS.find(item => item.id === id) || null; }
function iconArrow() { return '<span class="button-icon" aria-hidden="true">↗</span>'; }
function iconPicture(item, className = 'product-photo', loading = 'lazy') {
  return `<img class="${className}" src="${esc(item.image)}" alt="${esc(item.imageAlt)}" width="800" height="800" loading="${loading}" decoding="async">`;
}
function productCard(item) {
  return `<article class="product-card">
    <div class="product-art">
      <figure class="product-photo-frame">${iconPicture(item)}</figure>
      <span class="product-badge">Dados conferidos</span>
    </div>
    <div class="product-info">
      <div class="product-brand">${esc(item.brand)} · ${esc(item.category)}</div>
      <h3>${esc(item.fullName)}</h3>
      <p class="product-desc">${esc(item.subtitle)}</p>
      <p class="product-summary">${esc(item.desc)}</p>
      <div class="product-prices">
        <div class="product-price-block"><span class="price-label">Venda · valor e estoque</span><span class="product-price">Sob consulta</span></div>
        <div class="product-price-block"><span class="price-label">Locação · por modelo</span><span class="product-price">Sob consulta</span><small class="modality-note">Não confirmada pela fonte para este modelo</small></div>
      </div>
      <div class="product-cta"><a class="button button-small" href="/#/machine/${esc(item.id)}">Ver detalhes ${iconArrow()}</a><a class="button button-small button-outline" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Consultar locação</a></div>
    </div>
  </article>`;
}
function filterProducts(filter = currentFilter, search = catalogSearch, category = catalogCategory) {
  const q = normalize(search);
  return PRODUCTS.filter(item => {
    const textMatch = !q || normalize([item.brand, item.name, item.fullName, item.category, item.subtitle, item.desc].join(' ')).includes(q);
    const categoryMatch = category === 'all' || item.category === category;
    const modalityMatch = filter === 'sale' ? item.saleListed : filter === 'rent' ? (item.rentConfirmed || item.rentInquiryOnly) : true;
    return textMatch && categoryMatch && modalityMatch;
  });
}
function catalogView(filter = 'all') {
  currentFilter = filter;
  const categories = [...new Set(PRODUCTS.map(item => item.category))];
  const items = filterProducts(filter);
  const tabs = [['all', 'Todas'], ['sale', 'Compra'], ['rent', 'Locação sob consulta']];
  return `<section class="page-intro"><div class="breadcrumbs"><a href="/#/home">Início</a><span>›</span><span>Catálogo</span></div>
    <div class="eyebrow" style="margin-top:17px">Seleção conferida · fontes oficiais</div><h1>Máquinas espresso.</h1>
    <p>Um catálogo enxuto: somente o modelo cuja identidade e fotografia foram conferidas. Preço, estoque e possibilidade de locação ficam sob consulta.</p>
  </section><section class="catalog-wrap"><div class="catalog-toolbar">
    <div class="filter-tabs" role="group" aria-label="Filtrar por modalidade">${tabs.map(([key, label]) => `<button class="filter-tab ${filter === key ? 'active' : ''}" data-catalog-filter="${key}" type="button" aria-pressed="${filter === key}">${label}</button>`).join('')}</div>
    <span class="results-count">${items.length} ${items.length === 1 ? 'item confirmado' : 'itens confirmados'}</span>
  </div><div class="catalog-search-row">
    <label class="catalog-field">Buscar por máquina, marca ou categoria<input id="catalog-search" type="search" value="${esc(catalogSearch)}" placeholder="Ex.: Spidem, Trevi, espresso" autocomplete="off"></label>
    <label class="catalog-field">Categoria<select id="category-filter"><option value="all">Todas as categorias</option>${categories.map(value => `<option value="${esc(value)}" ${catalogCategory === value ? 'selected' : ''}>${esc(value)}</option>`).join('')}</select></label>
  </div><div class="product-grid" id="catalog-grid">${items.length ? items.map(productCard).join('') : '<div class="empty-state">Nenhum equipamento corresponde a esses filtros.</div>'}</div>
  <div class="operational-note" style="margin-top:25px"><span><strong>Preço, estoque e locação: sob consulta.</strong> A loja lista a Spidem Trevi; consulte a equipe para verificar estoque. A possibilidade de locação desse modelo não foi confirmada.</span></div></section>`;
}
const ICONS = {
  wrench: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3.5-3.5 8-8-1.3-1.3a4 4 0 0 1-5-5L13 1.5"/><path d="M3 21l5.5-5.5"/></svg>',
  cup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3v2M12 3v2"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3M16 7l2 2M18 5l2 2"/></svg>'
};
function homeView() {
  const item = PRODUCTS[0];
  const specs = item.features.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
  return `<div class="home-v2">
    <section class="v2-hero"><div class="v2-wrap">
      <div class="v2-hero-copy">
        <div class="eyebrow">Assistência técnica · venda · locação</div>
        <h1>Seu espresso <em>sempre no ponto.</em></h1>
        <p class="v2-lead">Cuidamos da sua máquina de café do pedido de assistência ao retorno da equipe — e ajudamos você a escolher o equipamento certo para o seu dia.</p>
        <div class="v2-actions">
          <a class="button" href="/#/assist">Solicitar assistência ${iconArrow()}</a>
          <a class="button button-outline" href="/#/catalog">Conhecer as máquinas</a>
        </div>
        <ul class="v2-hero-meta"><li>Pedido online em poucos minutos</li><li>Retorno por WhatsApp e e-mail</li></ul>
      </div>
      <figure class="v2-hero-visual">
        <div class="v2-hero-photo"><img src="/assets/img/hero-espresso-1600.webp" srcset="/assets/img/hero-espresso-900.webp 900w, /assets/img/hero-espresso-1600.webp 1600w" sizes="(max-width: 1080px) 100vw, 50vw" alt="Xícara de espresso com crema sobre balcão de madeira, ao lado de um porta-filtro." width="1600" height="1285" fetchpriority="high" decoding="async"></div>
        <a class="v2-machine-chip" href="/#/machine/${esc(item.id)}"><img src="${esc(item.image)}" alt="" width="64" height="64" decoding="async"><span><small>Em destaque</small><strong>${esc(item.fullName)}</strong></span></a>
      </figure>
    </div></section>

    <section class="v2-services" aria-labelledby="v2-services-title"><div class="v2-wrap">
      <div class="v2-section-head v2-reveal"><div><div class="eyebrow">Como podemos ajudar</div><h2 id="v2-services-title">Tudo para o café da sua casa ou empresa.</h2></div><p>Escolha por onde começar. Preço, estoque e locação são confirmados diretamente com a equipe.</p></div>
      <div class="v2-service-grid">
        <a class="v2-service v2-service-featured v2-reveal" href="/#/assist"><span class="v2-icon">${ICONS.wrench}</span><h3>Assistência técnica</h3><p>Conte o que aconteceu com o equipamento. Abrimos a ordem de serviço e retornamos pelos seus contatos.</p><span class="v2-more">Abrir pedido →</span></a>
        <a class="v2-service v2-reveal" href="/#/catalog/sale"><span class="v2-icon">${ICONS.cup}</span><h3>Compra de máquinas</h3><p>Conheça a Spidem Trevi e fale com a equipe sobre valores e disponibilidade.</p><span class="v2-more">Ver máquinas →</span></a>
        <a class="v2-service v2-reveal" href="/#/catalog/rent"><span class="v2-icon">${ICONS.key}</span><h3>Locação</h3><p>Prefere alugar? Consulte as opções de locação disponíveis para o seu perfil de consumo.</p><span class="v2-more">Consultar locação →</span></a>
      </div>
    </div></section>

    <section class="v2-steps" aria-labelledby="v2-steps-title"><div class="v2-wrap">
      <div class="v2-section-head v2-reveal"><div><div class="eyebrow">Assistência em 3 passos</div><h2 id="v2-steps-title">Do pedido ao retorno, sem complicação.</h2></div><p>O formulário leva poucos minutos. Tenha em mãos o CPF/CNPJ do cadastro e os dados do equipamento.</p></div>
      <ol class="v2-step-list">
        <li class="v2-reveal"><h3>Envie o pedido</h3><p>Informe o CPF ou CNPJ, o equipamento, o número de série e descreva o defeito.</p></li>
        <li class="v2-reveal"><h3>Abrimos a ordem de serviço</h3><p>Localizamos o seu cadastro e registramos a OS para a equipe técnica.</p></li>
        <li class="v2-reveal"><h3>Retornamos para você</h3><p>Você recebe a confirmação e o retorno da equipe pelo WhatsApp e e-mail informados.</p></li>
      </ol>
      <div class="v2-steps-cta v2-reveal"><a class="button button-light" href="/#/assist">Solicitar assistência</a><a class="text-link" href="/#/clientes/novo">Primeiro atendimento? Faça seu cadastro <span aria-hidden="true">→</span></a></div>
    </div></section>

    <section class="v2-product" aria-labelledby="v2-product-title"><div class="v2-wrap">
      <article class="v2-product-card v2-reveal">
        <div class="v2-product-art">${iconPicture(item, 'v2-product-photo')}</div>
        <div class="v2-product-info">
          <div class="eyebrow">Em destaque · ${esc(item.brand)}</div>
          <h2 id="v2-product-title">${esc(item.fullName)}</h2>
          <p class="v2-sub">${esc(item.subtitle)}</p>
          <p>Espresso, lungo e água quente com moagem na hora e controles intuitivos — uma máquina automática para quem quer café de qualidade sem complicação.</p>
          <dl class="v2-specs">${specs}</dl>
          <div class="v2-actions"><a class="button" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Consultar valores ${iconArrow()}</a><a class="button button-outline" href="/#/machine/${esc(item.id)}">Ver detalhes</a></div>
          <p class="v2-price-note">Preço, estoque e locação sob consulta.</p>
        </div>
      </article>
    </div></section>

    <section class="v2-ritual" aria-labelledby="v2-ritual-title"><div class="v2-wrap">
      <figure class="v2-ph-a v2-reveal"><img src="/assets/img/espresso-extracao-1000.webp" srcset="/assets/img/espresso-extracao-640.webp 640w, /assets/img/espresso-extracao-1000.webp 1000w" sizes="(max-width: 640px) 100vw, 40vw" alt="Espresso sendo extraído do porta-filtro para um copo de vidro, com crema dourada." width="1000" height="1250" loading="lazy" decoding="async"></figure>
      <figure class="v2-ph-b v2-reveal"><img src="/assets/img/balcao-cafe-800.webp" srcset="/assets/img/balcao-cafe-500.webp 500w, /assets/img/balcao-cafe-800.webp 800w" sizes="(max-width: 1080px) 40vw, 25vw" alt="Xícaras de espresso, jarra de leite e grãos de café sobre um balcão de madeira." width="800" height="1067" loading="lazy" decoding="async"></figure>
      <div class="v2-ritual-copy v2-reveal"><div class="eyebrow">O universo Expert Blenders</div><h2 id="v2-ritual-title">Mais que uma máquina. Um ritual para o seu dia.</h2><p>O café aproxima, acolhe e transforma uma pausa em um momento especial. Escolher bem o equipamento e cuidar dele faz parte desse ritual.</p><a class="text-link" href="/#/catalog">Conhecer nossa seleção <span aria-hidden="true">↗</span></a></div>
    </div></section>

    <section class="v2-final"><div class="v2-wrap"><div class="v2-final-box v2-reveal">
      <div><h2>Sua máquina precisa de atenção?</h2><p>Abra um pedido agora ou fale direto com a equipe pelo WhatsApp.</p></div>
      <div class="v2-actions"><a class="button button-light" href="/#/assist">Solicitar assistência</a><a class="button button-outline" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">WhatsApp ${iconArrow()}</a></div>
    </div></div></section>
  </div>`;
}
function setupReveal() {
  const nodes = document.querySelectorAll('.v2-reveal');
  if (!nodes.length || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.documentElement.classList.add('v2-reveal-ready');
  const io = new IntersectionObserver(entries => entries.forEach(entry => {
    if (entry.isIntersecting) { entry.target.classList.add('is-visible'); io.unobserve(entry.target); }
  }), { rootMargin: '0px 0px -8% 0px', threshold: .12 });
  nodes.forEach(node => io.observe(node));
}
function legacyHomeView() {
  const item = PRODUCTS[0];
  return `<div class="home-refresh">
    <section class="hero hero-v2"><div class="hero-content"><div class="eyebrow">Expert Blenders · café e cuidado</div>
      <h1>O seu café começa com a <em>escolha certa.</em></h1>
      <p class="hero-copy">Uma pausa, um aroma, um bom espresso. Conheça a Spidem Trevi e explore um jeito mais simples de escolher e cuidar do seu equipamento.</p>
      <div class="hero-actions"><a class="button" href="/#/catalog">Explorar máquinas</a><a class="button button-outline" href="/#/assist">Solicitar assistência</a><a class="button button-outline" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div>
      <p class="home-hero-note">Modelo e fotografia conferidos. Preço, estoque e locação sob consulta.</p>
    </div><div class="hero-visual" aria-label="Fotografias oficiais de café e da máquina Spidem Trevi">
      <figure class="hero-cafe-photo"><img src="${ASSETS.heroCoffee}" alt="Café e utensílios de preparo fotografados para a marca Expert Blenders." width="800" height="510" fetchpriority="high" decoding="async"></figure>
      <figure class="hero-machine-card">${iconPicture(item, 'hero-machine-photo', 'eager')}<figcaption><span>Em destaque · modelo confirmado</span><strong>${esc(item.fullName)}</strong><a class="text-link" href="/#/machine/${esc(item.id)}">Conhecer a Trevi <span aria-hidden="true">↗</span></a></figcaption></figure>
    </div></section>
    <section class="category-strip" aria-label="Escolha como começar">
      <a class="category-card" href="/#/catalog/sale"><span class="category-index">01 / MÁQUINAS E COMPRA</span><h2>Encontre o seu espresso.</h2><p>Conheça o modelo confirmado e fale com nossa equipe sobre a compra.</p><span class="arrow" aria-hidden="true">↗</span></a>
      <a class="category-card" href="/#/catalog/rent"><span class="category-index">02 / LOCAÇÃO</span><h2>Um café no seu ritmo.</h2><p>Consulte a possibilidade de locação. Disponibilidade por modelo não confirmada.</p><span class="arrow" aria-hidden="true">↗</span></a>
      <a class="category-card" href="/#/assist"><span class="category-index">03 / ASSISTÊNCIA</span><h2>Cuidado em cada detalhe.</h2><p>Registre um pedido de assistência técnica.</p><span class="arrow" aria-hidden="true">↗</span></a>
    </section>
    <section class="section-shell home-products"><div class="section-head"><div><div class="eyebrow">Nossa escolha em destaque</div><h2>Spidem Trevi.<br><em>Seu próximo espresso.</em></h2><p>Identidade, fotografia e informações conferidas na fonte oficial. Sem preços ou disponibilidade presumidos.</p></div><a class="text-link" href="/#/catalog">Ver catálogo completo <span aria-hidden="true">↗</span></a></div><div class="product-grid">${item ? productCard(item) : ''}</div></section>
    <section class="service-banner"><div class="service-banner-copy"><div class="eyebrow">Assistência ao equipamento</div><h2>Para que o próximo café<br>seja tão bom quanto o primeiro.</h2><p>Conte o que aconteceu com sua máquina e envie os dados para a equipe preparar o atendimento.</p><div><a class="button button-light" href="/#/assist">Solicitar assistência técnica</a></div></div><figure class="service-banner-photo"><img src="${ASSETS.coffeePour}" alt="Extração de café em uma fotografia editorial oficial Expert Blenders." width="500" height="500" loading="lazy" decoding="async"></figure></section>
    <section class="official-story"><figure><img src="${ASSETS.coffeeCounter}" alt="Utensílios e xícaras Expert Blenders em uma fotografia oficial da marca." width="500" height="500" loading="lazy" decoding="async"></figure><div><div class="eyebrow">O universo Expert Blenders</div><h2>Mais que uma máquina.<br>Um ritual para o seu dia.</h2><p>O café aproxima, acolhe e transforma uma pausa em um momento especial. A escolha do equipamento e o cuidado com cada detalhe fazem parte desse ritual.</p><p>Nesta vitrine, você conhece a Spidem Trevi com fotos e informações oficiais e pode falar com a equipe sobre compra, consulta de locação e assistência.</p><a class="text-link" href="/#/catalog">Conhecer nossa seleção <span aria-hidden="true">↗</span></a></div></section>
  </div>`;
}
function detailView(id) {
  const item = getProduct(id);
  if (!item) {
    return notFoundView('Equipamento não encontrado.');
  }
  const featureRows = item.features.map(([label, value]) => `<div class="detail-spec"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
  return `<section class="detail-layout"><div class="detail-visual"><div class="product-art detail-photo-frame">${iconPicture(item, 'detail-photo')}</div><p class="image-caption">Fotografia oficial associada à página do modelo.</p></div><div class="detail-copy">
    <div class="breadcrumbs"><a href="/#/home">Início</a><span>›</span><a href="/#/catalog">Catálogo</a><span>›</span><span>${esc(item.fullName)}</span></div>
    <div class="detail-kicker" style="margin-top:25px">${esc(item.brand)} · ${esc(item.category)}</div><h1>${esc(item.fullName)}</h1><p>${esc(item.desc)}</p>
    <div class="detail-price-block"><div class="detail-prices"><div><span>Venda anunciada pela loja</span><strong>Sob consulta</strong></div><div><span>Locação deste modelo</span><strong>Sob consulta</strong></div></div></div>
    <div class="detail-spec-list">${featureRows}</div>
    <div class="rental-source-note"><strong>Locação não confirmada.</strong> A empresa anuncia aluguel de máquinas de forma geral, mas não encontramos confirmação para a Spidem Trevi. Consulte a equipe para avaliar a disponibilidade.</div>
    <div class="detail-actions"><a class="button" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Consultar compra ${iconArrow()}</a><a class="button button-outline" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Consultar locação</a></div>
    <div class="detail-stock">Consulte a equipe para confirmar preço e estoque.</div><p class="source-link"><a href="${esc(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">Abrir a página oficial do produto ↗</a></p>
    <div class="operational-note" style="margin-top:18px"><span>Informações da fonte oficial; condições comerciais e disponibilidade são confirmadas pela equipe.</span></div>
  </div></section>`;
}
function notFoundView(message) {
  return `<section class="legacy-route"><div class="eyebrow">Catálogo Expert Blenders</div><h1>Não encontramos este item.</h1><p>${esc(message)}</p><a class="button" href="/#/catalog">Voltar ao catálogo</a></section>`;
}
function renderCatalogPreservingFocus(target) {
  catalogSearch = document.getElementById('catalog-search')?.value ?? catalogSearch;
  catalogCategory = document.getElementById('category-filter')?.value ?? catalogCategory;
  const start = target && typeof target.selectionStart === 'number' ? target.selectionStart : null;
  document.getElementById('app').innerHTML = catalogView(currentFilter);
  const restored = document.getElementById(target?.id || 'catalog-search');
  if (restored) {
    restored.focus({ preventScroll: true });
    if (start !== null && restored.setSelectionRange) restored.setSelectionRange(start, start);
  }
}
function pathParts() {
  const path = location.hash.startsWith('#/') ? location.hash.slice(1).split('?')[0] : location.pathname;
  try { return decodeURIComponent(path || '/home').split('/').filter(Boolean); }
  catch { return []; }
}
function isCanonicalAdminRoute() {
  const hash = location.hash || '';
  if (hash) return ['#/admin/real', '#/admin/logistica', '#/admin/pedidos'].includes(hash.split('?')[0].replace(/\/$/, ''));
  return ['/admin/real', '/admin/logistica', '/admin/pedidos'].includes(location.pathname?.replace(/\/$/, ''));
}
function updateOsDisplayMode() {
  const route = location.hash.startsWith('#/')
    ? location.hash.slice(1).split('?')[0]
    : location.pathname;
  const query = location.hash.startsWith('#/')
    ? (location.hash.split('?')[1] || '')
    : location.search.slice(1);
  const enabled = route.replace(/\/$/, '') === '/admin/real'
    && new URLSearchParams(query).get('display') === '1';
  document.documentElement.classList.toggle('os-display-only', enabled);
}
function contactView(kind) {
  if (kind === 'assist') return `<section class="request-page"><div class="request-intro"><div class="eyebrow">Expert Blenders · assistência técnica</div>
    <h1>Abra um pedido de assistência.</h1><p>Informe os dados do cliente já cadastrado e do equipamento. A equipe retornará pelo WhatsApp informado (e pelo e-mail, se você informar).</p>
    <a class="new-customer-link" href="${routeHref('clientes/novo')}"><span class="new-customer-link-icon" aria-hidden="true">＋</span><span><strong>Primeiro acesso</strong><small>Digite seus dados.</small></span><span class="new-customer-link-arrow" aria-hidden="true">→</span></a></div>
    <form class="request-form" id="request-form" novalidate>
      <input class="request-honeypot" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <fieldset><legend>Cadastro e contato</legend><div class="request-grid">
        <label><span class="request-field-label">Nome para contato <b aria-label="obrigatório">*</b></span><input name="solicitante_nome" autocomplete="name" required maxlength="120" placeholder="Nome completo"></label>
        <label><span class="request-field-label">CPF ou CNPJ <b aria-label="obrigatório">*</b></span><input name="cliente_documento" inputmode="text" autocomplete="off" required maxlength="18" placeholder="Com ou sem pontuação"><small>Informe o documento do cliente que receberá o atendimento.</small></label>
        <label><span class="request-field-label">E-mail <small>(opcional)</small></span><input name="email" type="email" autocomplete="email" maxlength="160" placeholder="voce@exemplo.com"></label>
        <label><span class="request-field-label">WhatsApp com DDD <b aria-label="obrigatório">*</b></span><input name="whatsapp" type="tel" inputmode="tel" autocomplete="tel" required maxlength="24" placeholder="(11) 99999-9999"><small>Usaremos este número para dar retorno.</small></label>
      </div></fieldset>
      <fieldset><legend>Equipamento e defeito</legend><div class="request-grid">
        <label><span class="request-field-label">Equipamento <b aria-label="obrigatório">*</b></span><input name="equipamento" required maxlength="250" placeholder="Ex.: máquina de café"></label>
        <label><span class="request-field-label">Número de série <b aria-label="obrigatório">*</b></span><input name="serie" required maxlength="250" placeholder="Se não localizar, escreva Não identificado"></label>
        <label><span class="request-field-label">Marca <b aria-label="obrigatório">*</b></span><input name="marca" required maxlength="120" placeholder="Marca do equipamento"></label>
        <label><span class="request-field-label">Modelo <b aria-label="obrigatório">*</b></span><input name="modelo" required maxlength="120" placeholder="Modelo do equipamento"></label>
        <label class="request-full"><span class="request-field-label">Descreva o defeito <b aria-label="obrigatório">*</b></span><textarea name="defeito" required maxlength="4000" rows="5" placeholder="O que acontece e quando o problema começou?"></textarea><small>Não inclua senhas nem dados de pagamento.</small></label>
      </div></fieldset>
      <section class="request-consent"><h2>Antes de enviar</h2><p>Confira os dados. O pedido poderá seguir para a criação de uma ordem de serviço da Expert Blenders. A equipe retornará pelos contatos informados.</p>
        <label><input name="consent" type="checkbox" required><span>Autorizo o uso do meu CPF/CNPJ para localizar o cadastro e do meu e-mail, WhatsApp e dados do equipamento para tratar esta solicitação. Confirmo que as informações estão corretas. <b>*</b></span></label></section>
      <div class="request-submit"><span><b>*</b> Campos obrigatórios</span><button id="submit-button" type="submit">Enviar solicitação</button></div>
      <div id="form-status" class="request-status" role="status" aria-live="polite"></div>
      <p class="request-privacy">Os dados são enviados ao sistema de atendimento da Expert Blenders para processar este pedido. Não envie documentos de terceiros sem autorização.</p>
    </form>
    <section id="success-panel" class="request-success" hidden tabindex="-1" aria-live="polite"><div class="eyebrow">Solicitação recebida</div><h2>Obrigado. Vamos cuidar disso.</h2><p id="success-message">A equipe retornará pelos contatos informados.</p><p>Protocolo <strong id="request-protocol"></strong></p><a class="button" href="/#/home">Voltar ao início</a></section>
  </section>`;
  if (kind === 'novo-cliente') return `<section class="request-page new-customer-page"><div class="request-intro"><div class="eyebrow">Expert Blenders · cadastro de cliente</div>
    <a class="back-to-order" href="${routeHref('assist')}">← Voltar ao pedido de assistência</a><h1>Cadastre um novo cliente.</h1><p>Preencha os dados do titular para solicitar a inclusão do cadastro. Depois de concluído, você poderá voltar e abrir o pedido de assistência.</p></div>
    <form class="request-form new-customer-form" id="new-customer-form" novalidate>
      <input class="request-honeypot" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <fieldset><legend>Identificação do cliente</legend><div class="request-grid">
        <label><span class="request-field-label">Tipo de pessoa <b>*</b></span><select name="tipo_pessoa" required><option value="">Selecione</option><option value="Física">Pessoa física</option><option value="Jurídica">Pessoa jurídica</option></select></label>
        <label><span class="request-field-label">CPF ou CNPJ <b>*</b></span><input name="cliente_documento" required maxlength="18" placeholder="Com ou sem pontuação" autocomplete="off"></label>
        <label class="request-full"><span class="request-field-label">Nome completo ou razão social <b>*</b></span><input name="cliente_nome" required maxlength="200" placeholder="Nome da pessoa ou razão social"></label>
        <label data-person-fields="juridica" hidden><span class="request-field-label">Nome fantasia</span><input name="nome_fantasia" maxlength="200" placeholder="Se houver"></label>
        <label><span class="request-field-label">E-mail principal <small>(opcional)</small></span><input name="email" type="email" maxlength="160" placeholder="contato@empresa.com.br"></label>
        <label><span class="request-field-label">WhatsApp com DDD <b>*</b></span><input name="whatsapp" type="tel" required maxlength="24" placeholder="(11) 99999-9999"></label>
        <label><span class="request-field-label">Telefone comercial</span><input name="telefone_comercial" type="tel" maxlength="24" placeholder="Com DDD"></label>
        <label data-person-fields="fisica" hidden><span class="request-field-label">Data de nascimento</span><input name="data_nascimento" type="date"></label>
        <label data-person-fields="fisica" hidden><span class="request-field-label">RG</span><input name="rg" maxlength="50"></label>
      </div></fieldset>
      <fieldset><legend>Informações fiscais</legend><div class="request-grid">
        <label data-person-fields="juridica" hidden><span class="request-field-label">Inscrição estadual</span><input name="inscricao_estadual" maxlength="40"></label>
        <label data-person-fields="juridica" hidden><span class="request-field-label">Inscrição municipal</span><input name="inscricao_municipal" maxlength="40"></label>
        <label data-person-fields="juridica" hidden><span class="request-field-label">Inscrição SUFRAMA</span><input name="inscricao_suframa" maxlength="40"></label>
        <label data-person-fields="juridica" hidden><span class="request-field-label">Situação da inscrição estadual</span><select name="indicador_inscricao_estadual"><option value="">Não informado</option><option value="CONTRIBUINTE">Contribuinte</option><option value="NAO CONTRIBUINTE">Não contribuinte</option><option value="ISENTO">Isento</option></select></label>
        <label data-person-fields="juridica" hidden><span class="request-field-label">Optante pelo Simples Nacional</span><select name="optante_simples"><option value="">Não informado</option><option value="true">Sim</option><option value="false">Não</option></select></label>
      </div></fieldset>
      <fieldset><legend>Endereço</legend><div class="request-grid">
        <label><span class="request-field-label">CEP <b>*</b></span><input name="endereco_cep" inputmode="numeric" autocomplete="postal-code" maxlength="9" aria-describedby="cep-status" placeholder="00000-000" required></label>
        <div class="request-full"><button type="button" class="button button-small button-outline" data-cep-search>Buscar CEP</button><p id="cep-status" role="status" aria-live="polite">Ao informar o CEP, consultaremos rua, bairro, cidade e UF no ViaCEP. Número e complemento devem ser informados por você.</p></div><label class="request-full"><span class="request-field-label">Logradouro</span><input name="endereco_logradouro" autocomplete="street-address" maxlength="200" placeholder="Rua, avenida, etc."></label>
        <label><span class="request-field-label">Número</span><input name="endereco_numero" maxlength="30"></label><label><span class="request-field-label">Complemento</span><input name="endereco_complemento" maxlength="100"></label>
        <label><span class="request-field-label">Bairro</span><input name="endereco_bairro" maxlength="120"></label><label><span class="request-field-label">Cidade <b>*</b></span><input name="endereco_cidade" maxlength="120" autocomplete="address-level2" required></label>
        <label><span class="request-field-label">Estado (UF) <b>*</b></span><input name="endereco_estado" maxlength="2" placeholder="SP" autocomplete="address-level1" required></label><label><span class="request-field-label">País</span><input name="endereco_pais" maxlength="80" value="Brasil"></label>
      </div></fieldset>
      <fieldset><legend>Contatos adicionais</legend><div class="request-grid">
        <label><span class="request-field-label">E-mail de cobrança</span><input name="email_cobranca" type="email" maxlength="160"></label><label><span class="request-field-label">WhatsApp de cobrança</span><input name="whatsapp_cobranca" type="tel" maxlength="24"></label>
        <label><span class="request-field-label">Nome do contato adicional</span><input name="contato_adicional_nome" maxlength="120"></label><label><span class="request-field-label">Cargo</span><input name="contato_adicional_cargo" maxlength="80"></label>
        <label><span class="request-field-label">E-mail do contato adicional</span><input name="contato_adicional_email" type="email" maxlength="160"></label><label><span class="request-field-label">Celular do contato adicional</span><input name="contato_adicional_celular" type="tel" maxlength="24"></label>
        <label><span class="request-field-label">Telefone comercial do contato</span><input name="contato_adicional_comercial" type="tel" maxlength="24"></label>
      </div></fieldset>
      <section class="request-consent"><h2>Privacidade e autorização</h2><p>Os dados serão usados para identificar o cliente e solicitar a inclusão do cadastro na Expert Blenders.</p><label><input name="consent_cadastro" type="checkbox" required><span>Autorizo o uso dos dados informados para solicitar a criação do cadastro de cliente. <b>*</b></span></label></section>
      <div id="new-customer-status" class="request-status" role="status" aria-live="polite" data-kind="info">Informe o CEP, a cidade e o estado para concluir o cadastro. Os campos marcados com * são obrigatórios.</div>
      <div class="request-submit"><span><b>*</b> Campos obrigatórios</span><button type="submit">Solicitar cadastro</button></div>
      <p class="request-privacy">Depois que a integração for ativada, você poderá voltar ao <a href="${routeHref('assist')}">formulário de pedido</a> para informar o equipamento e o defeito.</p>
    </form></section>`;
  const labels = { buy: 'Compra de equipamento', rent: 'Consulta de locação', assist: 'Assistência técnica', confirmation: 'Atendimento' };
  return `<section class="form-page"><div class="form-card"><div class="eyebrow">Expert Blenders · atendimento</div>
    <h1>${labels[kind] || 'Atendimento'}</h1><p class="form-lead">Entre em contato com a equipe pelo WhatsApp. Este site não registra pedidos nem gera ordens de serviço pelo formulário.</p>
    <a class="button" href="${CONTACT_URL}" target="_blank" rel="noopener noreferrer">Falar com a equipe ${iconArrow()}</a>
    <p class="operational-note">O painel interno exibe apenas OS cadastradas na integração oficial, mediante acesso administrativo.</p></div></section>`;
}
function render() {
  updateOsDisplayMode();
  const app = document.getElementById('app');
  const parts = pathParts();
  const top = parts[0] || 'home';
  if (top === 'admin' && !isCanonicalAdminRoute()) { location.replace('/admin/real'); return; }
  document.documentElement.classList.toggle('is-public', !isCanonicalAdminRoute());
  if (isCanonicalAdminRoute()) {
    const firstMessage = parts[1] === 'logistica' ? 'Inicializando acesso protegido à logística…' : parts[1] === 'pedidos' ? 'Inicializando acesso protegido aos pedidos…' : 'Inicializando acesso protegido ao quadro de OS…';
    app.innerHTML = `<section class="real-kanban-main" id="real-kanban-root" aria-live="polite"><div class="real-loading">${firstMessage}</div></section>`;
  } else if (top === 'catalog') app.innerHTML = catalogView(parts[1] === 'rent' ? 'rent' : parts[1] === 'sale' ? 'sale' : 'all');
  else if (top === 'machine') app.innerHTML = detailView(parts[1]);
  else if (top === 'clientes' && parts[1] === 'novo') app.innerHTML = contactView('novo-cliente');
  else if (['buy', 'rent', 'assist', 'confirmation'].includes(top)) app.innerHTML = contactView(top);
  else app.innerHTML = homeView();
  document.querySelector('.primary-nav')?.classList.remove('open');
  document.querySelector('.mobile-menu-toggle')?.setAttribute('aria-expanded', 'false');
  // Nova página começa do topo (antes a rolagem da página anterior era mantida).
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  app.focus({ preventScroll: true });
  setupReveal();
}
document.addEventListener('click', event => {
  const menu = event.target.closest('.mobile-menu-toggle');
  if (menu) {
    const open = document.querySelector('.primary-nav').classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
    return;
  }
  const filter = event.target.closest('[data-catalog-filter]');
  if (filter) { currentFilter = filter.dataset.catalogFilter; renderCatalogPreservingFocus(document.activeElement); }
});
document.addEventListener('input', event => {
  if (event.target.id === 'catalog-search') { catalogSearch = event.target.value; renderCatalogPreservingFocus(event.target); }
});
document.addEventListener('change', event => {
  if (event.target.id === 'category-filter') { catalogCategory = event.target.value; renderCatalogPreservingFocus(event.target); }
});
window.addEventListener('hashchange', render);
document.addEventListener('DOMContentLoaded', render);

