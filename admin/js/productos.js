// Gestión de productos
import { supabase } from './auth.js';

const PAGE_SIZE = 25;
let currentPage = 0;
let totalProducts = 0;
let searchQuery = '';
let activeFilter = 'true';
let promoFilter = 'all';
// Productos marcados con la casilla (id → producto), se conservan al cambiar de página
const selectedProducts = new Map();

// Textos de disponibilidad (coinciden con el select del formulario)
const AVAILABILITY = {
  disponible: 'Disponible',
  pocas: 'Pocas unidades',
  agotado: 'Agotado',
  confirmar: 'Por confirmar',
};
// Productos de la página actual, para abrir el detalle sin otra consulta
const productsById = new Map();

// Evita registrar los listeners más de una vez si initProductos se llama de nuevo
let initialized = false;
// Evita dobles envíos del formulario mientras hay un guardado en curso
let saving = false;

// Comprime la imagen a 700px WebP en base64
export async function compressImage(file, maxSize = 700) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (e) => {
      const img = new Image();
      img.src = e.target.result;
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > height && width > maxSize) { height *= maxSize / width; width = maxSize; }
        else if (height > maxSize) { width *= maxSize / height; height = maxSize; }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/webp', 0.8));
      };
      img.onerror = reject;
    };
    reader.onerror = reject;
  });
}

// Sube el archivo comprimido al bucket productos
async function uploadImage(base64Str, fileName) {
  const res = await fetch(base64Str);
  const blob = await res.blob();
  const { error } = await supabase.storage.from('productos').upload(`${fileName}.webp`, blob, { contentType: 'image/webp', upsert: true });
  if (error) throw error;
  const { data: urlData } = supabase.storage.from('productos').getPublicUrl(`${fileName}.webp`);
  return urlData.publicUrl;
}

// Consulta con los filtros actuales (estado y búsqueda)
function filteredQuery(withCount = false) {
  let query = supabase.schema('imperium').from('products').select('*', withCount ? { count: 'exact' } : undefined);
  if (activeFilter !== 'all') query = query.eq('active', activeFilter === 'true');
  if (searchQuery) query = query.or(`brand.ilike.%${searchQuery}%,name.ilike.%${searchQuery}%`);
  return query.order('brand', { ascending: true }).order('name', { ascending: true });
}

// ¿Alguna presentación del producto tiene promoción?
function hasPromo(p) {
  return normalizePresentations(p).some(x => hasSale(x.price, x.sale_price)) || hasSale(p.price, p.sale_price);
}

// Todos los productos que cumplen los filtros actuales (incluido el de promo), sin paginar
async function fetchAllFiltered() {
  const { data, error } = await filteredQuery();
  if (error) throw error;
  return promoFilter === 'promo' ? data.filter(hasPromo) : data;
}

// Carga la tabla de productos
async function loadProducts() {
  const tbody = document.querySelector('#prod-table tbody');
  tbody.innerHTML = '<tr><td colspan="8">Cargando...</td></tr>';

  const from = currentPage * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;
  let data, count;

  try {
    if (promoFilter === 'promo') {
      // La promo puede estar en cualquier presentación (JSON), así que se filtra aquí y se pagina en el navegador
      const all = await fetchAllFiltered();
      count = all.length;
      data = all.slice(from, to + 1);
    } else {
      const res = await filteredQuery(true).range(from, to);
      if (res.error) throw res.error;
      data = res.data; count = res.count;
    }
  } catch (err) {
    console.error(err);
    tbody.innerHTML = '<tr><td colspan="8">Error al cargar productos.</td></tr>';
    return;
  }

  totalProducts = count || 0;
  renderTable(data);
  renderPagination();
}

// ---------- Selección y quitar promociones en bloque ----------
function updateSelectionUI() {
  const n = selectedProducts.size;
  document.getElementById('prod-selected-count').textContent =
    n === 0 ? 'Ningún producto seleccionado' : `${n} ${n === 1 ? 'producto seleccionado' : 'productos seleccionados'}`;
  document.getElementById('btn-clear-promo-selected').disabled = n === 0;
  const boxes = [...document.querySelectorAll('#prod-table tbody [data-select]')];
  const pageBox = document.getElementById('prod-select-page');
  const checked = boxes.filter(b => b.checked).length;
  pageBox.checked = boxes.length > 0 && checked === boxes.length;
  pageBox.indeterminate = checked > 0 && checked < boxes.length;
}

// Deja sin promoción el producto y todas sus presentaciones (el precio normal no cambia)
async function clearPromos(products) {
  const withPromo = products.filter(hasPromo);
  const results = await Promise.all(withPromo.map(p =>
    supabase.schema('imperium').from('products').update({
      sale_price: null,
      presentations: normalizePresentations(p).map(x => ({ ...x, sale_price: null })),
    }).eq('id', p.id)
  ));
  const failed = results.filter(r => r.error);
  failed.forEach(r => console.error(r.error));
  return { done: withPromo.length - failed.length, failed: failed.length };
}

async function runClearPromos(button, getProducts, confirmText) {
  const original = button.textContent;
  button.disabled = true; button.textContent = 'Quitando...';
  try {
    const products = (await getProducts()).filter(hasPromo);
    if (!products.length) { alert('No hay productos con promoción en esta selección.'); return; }
    if (!confirm(confirmText(products.length))) return;
    const { done, failed } = await clearPromos(products);
    selectedProducts.clear();
    alert(failed ? `Se quitó la promoción a ${done} productos. ${failed} no se pudieron actualizar.` : `Se quitó la promoción a ${done} ${done === 1 ? 'producto' : 'productos'}.`);
    await loadProducts();
  } catch (err) {
    console.error(err);
    alert('Error al quitar las promociones.');
  } finally {
    button.textContent = original;
    updateSelectionUI();
    button.disabled = button.id === 'btn-clear-promo-selected' ? selectedProducts.size === 0 : false;
  }
}

// ---------- Precios, promociones y presentaciones ----------
export function formatCRC(n) {
  return `₡${Number(n).toLocaleString('de-DE')}`;
}

export function hasSale(price, sale) {
  return sale != null && sale !== '' && Number(sale) > 0 && Number(sale) < Number(price);
}

export function discountPercent(price, sale) {
  return Math.round((1 - Number(sale) / Number(price)) * 100);
}

// Precio para la tabla: tachado + promo + badge, y cuántas presentaciones tiene
function priceHTML(p) {
  let html = hasSale(p.price, p.sale_price)
    ? `<span class="price-old">${formatCRC(p.price)}</span> <span class="price-now">${formatCRC(p.sale_price)}</span> <span class="discount-badge">-${discountPercent(p.price, p.sale_price)}%</span>`
    : formatCRC(p.price);
  const count = Array.isArray(p.presentations) ? p.presentations.length : 0;
  if (count > 1) html += `<div class="price-extra">${count} presentaciones</div>`;
  return html;
}

// Si el producto aún no tiene presentaciones guardadas, usa sus campos de siempre
function normalizePresentations(p) {
  if (Array.isArray(p.presentations) && p.presentations.length) return p.presentations;
  return [{ size: p.size, price: p.price, sale_price: p.sale_price, availability: p.availability }];
}

function presentationsText(p) {
  return normalizePresentations(p).map(x => {
    const price = hasSale(x.price, x.sale_price)
      ? `${formatCRC(x.price)} → ${formatCRC(x.sale_price)} (-${discountPercent(x.price, x.sale_price)}%)`
      : formatCRC(x.price);
    return `${x.size ? x.size + ' ml' : 'Única'}: ${price} · ${AVAILABILITY[x.availability] || AVAILABILITY.confirmar}`;
  }).join('\n');
}

function escAttr(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function presentationRowHTML(p = {}) {
  const current = AVAILABILITY[p.availability] ? p.availability : 'confirmar';
  const options = Object.entries(AVAILABILITY)
    .map(([value, label]) => `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`)
    .join('');
  return `
    <div class="presentation-row">
      <label>Tamaño (ml)
        <input type="text" data-p="size" value="${escAttr(p.size)}" placeholder="100">
      </label>
      <label>Precio (₡)
        <input type="number" data-p="price" min="0" step="any" value="${escAttr(p.price)}" required>
      </label>
      <label>Promoción (₡)
        <input type="number" data-p="sale_price" min="0" step="any" value="${escAttr(p.sale_price)}" placeholder="Sin promo">
      </label>
      <label>Disponibilidad
        <select data-p="availability">${options}</select>
      </label>
      <button type="button" class="button danger small" data-remove-presentation title="Quitar">✕</button>
    </div>`;
}

function addPresentationRow(p = {}) {
  document.getElementById('presentations-list').insertAdjacentHTML('beforeend', presentationRowHTML(p));
}

function renderPresentations(list) {
  document.getElementById('presentations-list').innerHTML = '';
  (list.length ? list : [{}]).forEach(item => addPresentationRow(item));
}

// Lee y valida las filas del formulario. Devuelve la lista o null si hay un error (ya avisó con alert)
function collectPresentations() {
  const rows = [...document.querySelectorAll('#presentations-list .presentation-row')];
  const list = [];
  const seen = new Set();

  for (const [i, row] of rows.entries()) {
    const val = (name) => row.querySelector(`[data-p="${name}"]`).value.trim();
    const size = val('size');
    const label = size ? `${size} ml` : `#${i + 1}`;
    const price = Number(val('price'));
    const saleRaw = val('sale_price');
    const sale = saleRaw === '' ? null : Number(saleRaw);

    if (val('price') === '' || Number.isNaN(price) || price < 0) {
      alert(`Revisa el precio de la presentación ${label}.`); return null;
    }
    if (price <= 0) {
      alert(`El precio de la presentación ${label} debe ser mayor que 0.`); return null;
    }
    if (sale !== null && (Number.isNaN(sale) || sale <= 0 || sale >= price)) {
      alert(`La promoción de ${label} debe ser mayor que 0 y menor que su precio normal.`); return null;
    }
    if (rows.length > 1) {
      if (!size) { alert('Cuando hay varias presentaciones, cada una necesita su tamaño en ml (ej. 100).'); return null; }
      if (seen.has(size.toLowerCase())) { alert(`La presentación de ${size} ml está repetida.`); return null; }
      seen.add(size.toLowerCase());
    }
    list.push({ size, price, sale_price: sale, availability: val('availability') });
  }
  return list;
}

function availabilityBadge(value) {
  const key = AVAILABILITY[value] ? value : 'confirmar';
  return `<span class="status-badge avail-${key}">${AVAILABILITY[key]}</span>`;
}

function renderTable(data) {
  const tbody = document.querySelector('#prod-table tbody');
  productsById.clear();
  data.forEach(p => productsById.set(String(p.id), p));
  if (!data.length) { tbody.innerHTML = '<tr><td colspan="8">No hay productos.</td></tr>'; updateSelectionUI(); return; }

  tbody.innerHTML = data.map(p => `
    <tr>
      <td class="col-check"><input type="checkbox" data-select="${p.id}" aria-label="Seleccionar ${escAttr(p.brand)} ${escAttr(p.name)}"${selectedProducts.has(String(p.id)) ? ' checked' : ''}></td>
      <td><img src="${p.image_url || '../assets/img/logo.svg'}" alt=""></td>
      <td>${p.brand}</td>
      <td>${p.name}</td>
      <td>${priceHTML(p)}</td>
      <td>${availabilityBadge(p.availability)}</td>
      <td><span class="status-badge ${p.active ? 'active' : 'inactive'}">${p.active ? 'Activo' : 'Inactivo'}</span></td>
      <td>
        <div class="actions-cell">
          <button class="button outline small" data-details="${p.id}">Detalles</button>
          <button class="button outline small" data-edit="${p.id}">Editar</button>
          <button class="button danger small" data-toggle="${p.id}" data-active="${p.active}">${p.active ? 'Desactivar' : 'Activar'}</button>
        </div>
      </td>
    </tr>
  `).join('');
  updateSelectionUI();
}

function renderPagination() {
  const totalPages = Math.ceil(totalProducts / PAGE_SIZE);
  const container = document.getElementById('prod-pagination');
  let html = '';
  for (let i = 0; i < totalPages; i++) {
    html += `<button class="${i === currentPage ? 'active' : ''}" data-page="${i}">${i + 1}</button>`;
  }
  container.innerHTML = html;
}

// Carga las marcas en el datalist
async function loadBrands(selectedBrand = '') {
  const { data } = await supabase.schema('imperium').from('products').select('brand');
  const uniqueBrands = [...new Set((data || []).map(p => p.brand))].sort();

  const datalist = document.getElementById('brand-options');
  datalist.innerHTML = uniqueBrands.map(b => `<option value="${b}"></option>`).join('');

  if (selectedBrand) {
    document.getElementById('prod-brand').value = selectedBrand;
  } else {
    document.getElementById('prod-brand').value = '';
  }
}

// Muestra el detalle (solo lectura) de un producto de la tabla
function showDetails(id) {
  const p = productsById.get(String(id));
  if (!p) return;
  const dialog = document.getElementById('dialog-details');
  const set = (field, value) => {
    dialog.querySelector(`[data-field="${field}"]`).textContent = value || '—';
  };

  set('brand', p.brand);
  set('name', p.name);
  set('presentations', presentationsText(p));
  set('category', p.category);
  set('status', p.active ? 'Activo' : 'Inactivo');
  set('top', p.top);
  set('heart', p.heart);
  set('base', p.base);
  set('usage', p.usage_override || 'Se calcula automáticamente a partir de las notas');

  document.getElementById('details-image').src = p.image_url || '../assets/img/logo.svg';
  document.getElementById('details-edit').dataset.id = p.id;
  dialog.showModal();
}

// Configura el dialog de creación/edición
async function setupDialog(id = null) {
  const dialog = document.getElementById('dialog-product');
  const form = document.getElementById('form-product');
  form.reset();
  form.elements.id.value = '';
  form.dataset.isNew = 'false';
  document.getElementById('prod-image-preview').style.backgroundImage = 'none';
  document.getElementById('prod-image-preview').textContent = 'Sin imagen';

  if (id) {
    document.getElementById('dlg-prod-title').textContent = 'Editar Producto';
    const { data } = await supabase.schema('imperium').from('products').select('*').eq('id', id).single();
    if (data) {
      await loadBrands(data.brand);

      form.elements.id.value = data.id;
      form.elements.name.value = data.name;
      form.elements.category.value = data.category || '';
      renderPresentations(normalizePresentations(data));
      form.elements.top.value = data.top || '';
      form.elements.heart.value = data.heart || '';
      form.elements.base.value = data.base || '';
      form.elements.usage_override.value = data.usage_override || '';
      if (data.image_url) {
        const prev = document.getElementById('prod-image-preview');
        prev.style.backgroundImage = `url('${data.image_url}')`;
        prev.textContent = '';
      }
    }
  } else {
    document.getElementById('dlg-prod-title').textContent = 'Nuevo Producto';
    await loadBrands();
    renderPresentations([]);
    // El id se genera UNA sola vez al abrir el diálogo, así que aunque el
    // guardado se ejecute varias veces, todas usan el mismo id (no duplica)
    form.elements.id.value = `imp-${crypto.randomUUID()}`;
    form.dataset.isNew = 'true';
  }
  dialog.showModal();
}

export function initProductos() {
  // Si ya se inicializó, solo refresca la tabla (no duplica listeners)
  if (initialized) { loadProducts(); return; }
  initialized = true;

  loadProducts();

  // Buscador
  let timer;
  document.getElementById('prod-search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { searchQuery = e.target.value; currentPage = 0; loadProducts(); }, 300);
  });

  document.getElementById('prod-active-filter').addEventListener('change', (e) => {
    activeFilter = e.target.value; currentPage = 0; loadProducts();
  });

  document.getElementById('prod-promo-filter').addEventListener('change', (e) => {
    promoFilter = e.target.value; currentPage = 0; loadProducts();
  });

  // Casillas de selección
  document.querySelector('#prod-table tbody').addEventListener('change', (e) => {
    const box = e.target.closest('[data-select]');
    if (!box) return;
    const id = box.dataset.select;
    if (box.checked) selectedProducts.set(id, productsById.get(id)); else selectedProducts.delete(id);
    updateSelectionUI();
  });
  document.getElementById('prod-select-page').addEventListener('change', (e) => {
    document.querySelectorAll('#prod-table tbody [data-select]').forEach(box => {
      box.checked = e.target.checked;
      const id = box.dataset.select;
      if (box.checked) selectedProducts.set(id, productsById.get(id)); else selectedProducts.delete(id);
    });
    updateSelectionUI();
  });

  document.getElementById('btn-clear-promo-selected').addEventListener('click', (e) => runClearPromos(
    e.currentTarget,
    async () => {
      // Se releen de la base para no pisar cambios hechos después de seleccionarlos
      const { data, error } = await supabase.schema('imperium').from('products').select('*').in('id', [...selectedProducts.keys()]);
      if (error) throw error;
      return data;
    },
    n => `¿Quitar la promoción a ${n} ${n === 1 ? 'producto seleccionado' : 'productos seleccionados'}? Volverán a su precio normal.`
  ));
  document.getElementById('btn-clear-promo-all').addEventListener('click', (e) => runClearPromos(
    e.currentTarget,
    fetchAllFiltered,
    n => `¿Quitar la promoción a los ${n} productos con promo que coinciden con los filtros actuales? Volverán a su precio normal.`
  ));

  document.getElementById('prod-pagination').addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') { currentPage = Number(e.target.dataset.page); loadProducts(); }
  });

  document.getElementById('btn-new-product').addEventListener('click', () => setupDialog());

  // Presentaciones del formulario: agregar / quitar fila
  document.getElementById('btn-add-presentation').addEventListener('click', () => addPresentationRow());
  document.getElementById('presentations-list').addEventListener('click', (e) => {
    const removeBtn = e.target.closest('[data-remove-presentation]');
    if (!removeBtn) return;
    const rows = document.querySelectorAll('#presentations-list .presentation-row');
    if (rows.length <= 1) return; // debe quedar al menos una
    removeBtn.closest('.presentation-row').remove();
  });

  // Delegación en la tabla
  document.querySelector('#prod-table tbody').addEventListener('click', async (e) => {
    const detailsBtn = e.target.closest('[data-details]');
    const editBtn = e.target.closest('[data-edit]');
    const toggleBtn = e.target.closest('[data-toggle]');

    if (detailsBtn) showDetails(detailsBtn.dataset.details);
    if (editBtn) setupDialog(editBtn.dataset.edit);

    if (toggleBtn) {
      const id = toggleBtn.dataset.toggle;
      const currentState = toggleBtn.dataset.active === 'true';
      const { error } = await supabase.schema('imperium').from('products').update({ active: !currentState }).eq('id', id);
      if (error) { console.error(error); alert('Error al cambiar el estado del producto.'); }
      loadProducts();
    }
  });

  // Botón "Editar" dentro del detalle
  document.getElementById('details-edit').addEventListener('click', (e) => {
    document.getElementById('dialog-details').close();
    setupDialog(e.currentTarget.dataset.id);
  });

  // Guardar producto
  document.getElementById('form-product').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return; // ya hay un guardado en curso

    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');

    // La marca se toma directo del input
    const brandValue = form.elements.brand.value.trim();
    if (!brandValue) {
      alert('Por favor, escribe o selecciona una marca.');
      return;
    }

    const presentations = collectPresentations();
    if (!presentations) return; // ya se mostró el error

    saving = true;
    btn.disabled = true; btn.textContent = 'Guardando...';

    try {
      const id = form.elements.id.value;
      const isNew = form.dataset.isNew === 'true';
      const fileInput = document.getElementById('prod-image-file');
      let imageUrl = null;

      if (fileInput.files.length > 0) {
        const base64 = await compressImage(fileInput.files[0]);
        imageUrl = await uploadImage(base64, id);
      }

      // La primera presentación es la principal: se refleja en price/size/availability/sale_price
      // para que el catálogo y los filtros actuales sigan funcionando
      const main = presentations[0];

      const payload = {
        brand: brandValue,
        name: form.elements.name.value,
        price: main.price,
        size: main.size,
        category: form.elements.category.value,
        availability: main.availability,
        sale_price: main.sale_price,
        presentations,
        top: form.elements.top.value,
        heart: form.elements.heart.value,
        base: form.elements.base.value,
        usage_override: form.elements.usage_override.value.trim() || null,
      };
      if (imageUrl) payload.image_url = imageUrl;

      if (isNew) {
        // upsert con id fijo: si la petición se repite, no crea otra fila
        payload.id = id;
        payload.active = true;
        const { error } = await supabase.schema('imperium').from('products')
          .upsert([payload], { onConflict: 'id' });
        if (error) throw error;
      } else {
        const { error } = await supabase.schema('imperium').from('products')
          .update(payload).eq('id', id);
        if (error) throw error;
      }

      document.getElementById('dialog-product').close();
      loadProducts();
    } catch (err) {
      console.error(err);
      alert('Error al guardar el producto.');
    } finally {
      saving = false;
      btn.disabled = false; btn.textContent = 'Guardar';
    }
  });
}