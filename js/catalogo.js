// Catálogo: filtros, paginación y tarjetas de producto.
import { filters, selectProducts, priceBounds, collator } from './filtros.js';
import { getAllNotes } from './api.js';
import { computeAffinity } from './recomendacion.js';
import { escapeHtml, formatPrice, fullName, visualHtml, optionsHtml, normalize, cardPriceHtml, cardPriceText, presentationLabel } from './utils.js';

let products = [];
let collectionsList = [];
let pageSize = 10; // Límite a 10 productos por defecto
let visibleCount = 10;
let searchTimer;
let notesById = null; // notas de todo el catálogo, se cargan la primera vez que se usa el quiz

export function initCatalog(list, size, collections) {
  products = list;
  collectionsList = collections || [];
  pageSize = size || 10; 
  visibleCount = pageSize;
  
  renderCollections();
  renderBrands();
  renderCatalog();
  bindFilterEvents();
  
  window.addEventListener('hashchange', applyHashFilter);
  setTimeout(applyHashFilter, 100); 
}

export function getProducts() { return products; }
export function findProduct(id) { return products.find(p => p.id === id); }
export function getTotalProducts() { return products.length; }

function renderCollections() {
  const select = document.getElementById('collection-filter');
  if (select) {
    select.innerHTML = '<option value="">Todas las colecciones</option>' + 
      collectionsList.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('');
  }
}

// Manejar el Switch visual
function updateSwitchUI() {
  document.querySelectorAll('.switch-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cat === (filters.category || ''));
  });
}

function applyHashFilter() {
  const hash = normalize(window.location.hash.replace('#', ''));
  if (!hash) return;

  const categoryMap = { 'hombre': 'Hombre', 'mujer': 'Mujer', 'unisex': 'Unisex' };
  
  if (categoryMap[hash]) {
    filters.category = categoryMap[hash];
    filters.collection = '';
    document.getElementById('collection-filter').value = '';
    filters.query = '';
    document.getElementById('search').value = '';
    visibleCount = pageSize;
    updateSwitchUI();
    renderCatalog();
    document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' });
    return;
  }

  const col = collectionsList.find(c => normalize(c.slug) === hash);
  if (col) {
    filters.collection = col.id;
    document.getElementById('collection-filter').value = col.id;
    filters.category = '';
    filters.query = '';
    document.getElementById('search').value = '';
    visibleCount = pageSize;
    updateSwitchUI();
    renderCatalog();
    document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' });
  } else {
    console.warn('Enlace #' + hash + ' no coincide con colecciones. Disponibles:', collectionsList.map(c => '#' + c.slug).join(', '));
  }
}

// ---------- Recomendaciones del quiz ----------
// profile: { title, quizScores, intensity, genders: ['Hombre', ...], budgets: ['bajo', ...], summary }
export async function applyProfile(profile) {
  if (!notesById) {
    try {
      notesById = new Map((await getAllNotes()).map(n => [n.id, n]));
    } catch (err) {
      console.error(err);
      notesById = new Map(); // sin notas: se usan las notas destacadas de cada perfume
    }
  }
  const affinity = computeAffinity(products, notesById, profile.quizScores, profile.intensity);
  filters.profile = { genders: profile.genders, budgets: profile.budgets, affinity, best: 0 };
  // Mejor afinidad entre los perfumes de ese género y presupuesto, para marcar los más afines
  const pool = selectProducts(products, { query: '', brand: '', category: '', availability: '', collection: '', sort: 'match', priceMin: null, priceMax: null, profile: filters.profile });
  filters.profile.best = Math.max(0, ...pool.map(p => affinity.get(p.id) || 0));
  filters.category = '';
  filters.sort = 'match';
  visibleCount = pageSize;
  setMatchSortOption(true);
  updateSwitchUI();
  document.getElementById('profile-banner-text').textContent = profile.summary;
  document.getElementById('profile-banner').hidden = false;
  renderCatalog();
  const selected = selectProducts(products, filters);
  return { count: selected.length, top: selected.slice(0, 3) };
}

export function clearProfile() {
  if (!filters.profile) return;
  filters.profile = null;
  if (filters.sort === 'match') filters.sort = 'name-asc';
  setMatchSortOption(false);
  document.getElementById('profile-banner').hidden = true;
  visibleCount = pageSize;
  renderCatalog();
}

// Opción "Afinidad con tu perfil" en el selector de orden, solo con un perfil activo
function setMatchSortOption(active) {
  const select = document.getElementById('sort-filter');
  let option = select.querySelector('option[value="match"]');
  if (active && !option) {
    option = new Option('Afinidad con tu perfil', 'match');
    select.prepend(option);
  } else if (!active && option) {
    option.remove();
  }
  select.value = filters.sort;
}

// Perfume muy afín: al menos el 60 % de la afinidad del mejor resultado
function isRecommended(p) {
  const profile = filters.profile;
  if (!profile) return false;
  const value = profile.affinity.get(p.id) || 0;
  return value > 0.15 && value >= profile.best * 0.6;
}

function cardHtml(p) {
  const multi = p.presentations.length > 1;
  const soldOut = p.availability === 'agotado';
  const label = fullName(p);
  const sizes = multi ? '<span class="product-sizes">' + p.presentations.map(presentationLabel).join(' · ') + '</span>' : '';

  // Con varias presentaciones hay que elegir una: el botón abre la ficha del producto
  const action = soldOut
    ? '<button type="button" class="button card-cart-add" disabled>Agotado</button>'
    : multi
      ? '<button type="button" class="button card-cart-add" data-choose-id="' + p.id + '" aria-haspopup="dialog" aria-controls="product-dialog" aria-label="' + escapeHtml('Elegir presentación de ' + label) + '">Elegir presentación</button>'
      : '<button type="button" class="button card-cart-add" data-cart-add="' + p.id + '" aria-label="' + escapeHtml('Añadir ' + label + ' al carrito') + '">Añadir al carrito</button>';

  return '<article class="product-card" data-card-id="' + p.id + '">' +
    '<button type="button" class="product-open" data-open-id="' + p.id + '" aria-haspopup="dialog" aria-controls="product-dialog" aria-label="' + escapeHtml('Ver ' + label + ', ' + cardPriceText(p)) + '">' +
      '<span class="product-picture" data-visual-id="' + p.id + '">' + visualHtml(p) + '</span>' +
      '<span class="product-body">' + (isRecommended(p) ? '<span class="match-badge">Afín a tu perfil</span>' : '') + '<span class="product-brand">' + escapeHtml(p.brand) + '</span><span class="product-name">' + escapeHtml(p.name) + '</span><span class="product-price">' + cardPriceHtml(p) + '</span>' + sizes + '</span>' +
    '</button>' +
    action +
  '</article>';
}

function renderBrands() {
  const counts = new Map();
  products.forEach(p => counts.set(p.brand, (counts.get(p.brand) || 0) + 1));
  const brands = [...counts.keys()].sort(collator.compare);
  document.getElementById('brand-filter').innerHTML = '<option value="">Todas las marcas</option>' + optionsHtml(brands.map(b => [b, b]), filters.brand);
}

function renderPriceFilter() {
  const bounds = priceBounds(products);
  const clamp = value => Math.max(bounds.min, Math.min(bounds.max, Number(value)));
  if (filters.priceMin != null) filters.priceMin = clamp(filters.priceMin);
  if (filters.priceMax != null) filters.priceMax = clamp(filters.priceMax);
  if (filters.priceMin != null && filters.priceMax != null && filters.priceMin > filters.priceMax) filters.priceMax = filters.priceMin;
  const low = filters.priceMin ?? bounds.min, high = filters.priceMax ?? bounds.max;
  for (const [key, value] of [['min', low], ['max', high]]) {
    for (const suffix of ['', '-range']) {
      const input = document.getElementById('price-' + key + suffix);
      input.min = String(bounds.min);
      input.max = String(bounds.max);
      input.value = String(value);
      input.disabled = !bounds.available;
      if (suffix) input.setAttribute('aria-valuetext', formatPrice(value));
    }
  }
  const active = filters.priceMin != null || filters.priceMax != null;
  const toggle = document.getElementById('price-toggle');
  toggle.textContent = 'Precio';
  toggle.setAttribute('aria-pressed', String(active));
  toggle.setAttribute('aria-label', active ? 'Filtrar por precio: rango activo' : 'Filtrar por precio');
  document.getElementById('price-range-summary').textContent = bounds.available ? 'Desde ' + formatPrice(low) + ' hasta ' + formatPrice(high) + '.' : 'No hay perfumes con precio definido.';
}

function updatePriceRange(key, value) {
  const bounds = priceBounds(products), number = Number(value);
  if (!bounds.available || !String(value).trim() || !Number.isFinite(number)) { renderPriceFilter(); return; }
  let low = filters.priceMin ?? bounds.min, high = filters.priceMax ?? bounds.max;
  const chosen = Math.max(bounds.min, Math.min(bounds.max, Math.round(number / 500) * 500));
  if (key === 'min') { low = chosen; high = Math.max(high, low); } else { high = chosen; low = Math.min(low, high); }
  filters.priceMin = low === bounds.min ? null : low;
  filters.priceMax = high === bounds.max ? null : high;
  visibleCount = pageSize;
  renderCatalog();
}

export function renderCatalog() {
  renderPriceFilter();
  const selected = selectProducts(products, filters);
  const shown = selected.slice(0, visibleCount);
  document.getElementById('catalog-grid').innerHTML = shown.map(cardHtml).join('');
  document.getElementById('result-count').innerHTML = '<strong>' + selected.length + '</strong> ' + (selected.length === 1 ? 'perfume' : 'perfumes') + ' de ' + products.length;
  document.getElementById('shown-count').textContent = 'Mostrando ' + shown.length + ' de ' + selected.length;
  document.getElementById('empty-state').hidden = selected.length > 0;
  document.getElementById('more-area').hidden = selected.length === 0;
  document.getElementById('load-more').hidden = shown.length >= selected.length;
}

export function clearFilters() {
  Object.assign(filters, { query: '', brand: '', category: '', availability: '', collection: '', sort: 'name-asc', priceMin: null, priceMax: null, profile: null });
  setMatchSortOption(false);
  document.getElementById('profile-banner').hidden = true;
  document.getElementById('search').value = '';
  ['brand-filter', 'availability-filter', 'collection-filter'].forEach(id => { 
    const el = document.getElementById(id);
    if (el) el.value = ''; 
  });
  document.getElementById('sort-filter').value = 'name-asc';
  visibleCount = pageSize;
  updateSwitchUI();
  renderCatalog();
  if (window.location.hash) {
    history.pushState("", document.title, window.location.pathname + window.location.search);
  }
}

function bindFilterEvents() {
  // Eventos del Switch
  document.getElementById('category-switch').addEventListener('click', e => {
    const btn = e.target.closest('.switch-btn');
    if (!btn) return;
    filters.category = btn.dataset.cat;
    visibleCount = pageSize; // Al cambiar categoría, vuelve a 10 productos
    updateSwitchUI();
    renderCatalog();
  });

  document.getElementById('price-toggle').addEventListener('click', () => {
    const panel = document.getElementById('price-panel');
    panel.hidden = !panel.hidden;
    document.getElementById('price-toggle').setAttribute('aria-expanded', String(!panel.hidden));
  });
  for (const key of ['min', 'max']) {
    document.getElementById('price-' + key + '-range').addEventListener('input', e => updatePriceRange(key, e.target.value));
    document.getElementById('price-' + key).addEventListener('change', e => updatePriceRange(key, e.target.value));
  }
  document.getElementById('price-clear').addEventListener('click', () => {
    filters.priceMin = null; filters.priceMax = null; visibleCount = pageSize; renderCatalog();
  });
  document.getElementById('search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { filters.query = e.target.value; visibleCount = pageSize; renderCatalog(); }, 120);
  });
  
  const filterMapping = [
    ['brand-filter', 'brand'], 
    ['availability-filter', 'availability'], 
    ['collection-filter', 'collection'],
    ['sort-filter', 'sort']
  ];

  filterMapping.forEach(([id, key]) => {
    document.getElementById(id).addEventListener('change', e => { filters[key] = e.target.value; visibleCount = pageSize; renderCatalog(); });
  });

  document.getElementById('clear-filters').addEventListener('click', clearFilters);
  document.getElementById('profile-clear').addEventListener('click', clearProfile);
  document.getElementById('empty-clear').addEventListener('click', clearFilters);
  document.getElementById('load-more').addEventListener('click', () => {
    const previous = visibleCount;
    visibleCount += pageSize;
    renderCatalog();
    const buttons = document.getElementById('catalog-grid').querySelectorAll('[data-open-id]');
    if (buttons[previous]) buttons[previous].focus({ preventScroll: true });
  });
  document.getElementById('filter-toggle').addEventListener('click', () => {
    const expanded = document.getElementById('filter-bar').classList.toggle('is-expanded');
    document.getElementById('filter-toggle').setAttribute('aria-expanded', String(expanded));
  });
}