// Módulo de pedidos del admin
import { supabase } from './auth.js';
import { formatPrice, escapeHtml } from '../../js/utils.js';

let allOrders = [];

async function loadOrders() {
  const tbody = document.querySelector('#tab-pedidos tbody') || document.getElementById('pedidos-list');
  if (tbody) tbody.innerHTML = '<tr><td colspan="5">Cargando...</td></tr>';

  const { data, error } = await supabase.schema('imperium').from('orders').select('*').order('created_at', { ascending: false });
  
  if (error) {
    console.error(error);
    return;
  }
  
  allOrders = data;
  renderOrdersTable(allOrders);
}

function renderOrdersTable(orders) {
  const container = document.getElementById('tab-pedidos');
  container.innerHTML = `
    <div class="panel-header">
      <h2>Pedidos</h2>
      <button class="button gold" id="btn-refresh-orders">Actualizar</button>
    </div>
    <div class="table-wrap">
      <table id="orders-table">
        <thead>
          <tr>
            <th>Número</th>
            <th>Fecha</th>
            <th>Cliente</th>
            <th>Total</th>
            <th>Estado</th>
            <th>Acciones</th>
          </tr>
        </thead>
        <tbody>
          ${orders.length === 0 ? '<tr><td colspan="6">No hay pedidos aún.</td></tr>' : orders.map(o => `
            <tr>
              <td><strong>${o.number}</strong></td>
              <td>${new Date(o.created_at).toLocaleDateString('es-CR')}</td>
              <td>${escapeHtml(o.customer_name)}<br><small>${escapeHtml(o.customer_phone)}</small></td>
              <td>${formatPrice(o.total)}</td>
              <td><span class="status-badge status-${o.status}">${o.status}</span></td>
              <td class="actions-cell">
                <button class="button outline small" data-detail="${o.id}">Ver detalle</button>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('btn-refresh-orders').addEventListener('click', loadOrders);
  
  document.querySelectorAll('[data-detail]').forEach(btn => {
    btn.addEventListener('click', () => openOrderDetail(btn.dataset.detail));
  });
}

async function openOrderDetail(id) {
  const order = allOrders.find(o => o.id === id);
  if (!order) return;

  // Buscar items y eventos
  const [itemsReq, eventsReq] = await Promise.all([
    supabase.schema('imperium').from('order_items').select('*').eq('order_id', id),
    supabase.schema('imperium').from('order_events').select('*').eq('order_id', id).order('created_at', { ascending: true })
  ]);

  const items = itemsReq.data || [];
  const events = eventsReq.data || [];
  const itemsTotal = items.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
  // Pedidos anteriores al envío no traen estos campos
  let shipping = Number(order.shipping) || 0;
  const hasShippingColumn = order.shipping !== undefined;

  // Crear dialog al vuelo
  const dialog = document.createElement('dialog');
  dialog.className = 'admin-dialog';
  dialog.innerHTML = `
    <div class="dialog-form">
      <h3>Pedido ${order.number}</h3>
      <p style="margin-bottom: 20px;"><strong>Cliente:</strong> ${escapeHtml(order.customer_name)} (${escapeHtml(order.customer_phone)})</p>
      
      <div style="margin-bottom: 20px; max-height: 200px; overflow-y: auto;">
        <table style="width: 100%; font-size: 14px;">
          <tbody>
            ${items.map(i => `
              <tr>
                <td>${escapeHtml(i.brand)} ${escapeHtml(i.name)}</td>
                <td>${i.quantity}x</td>
                <td style="text-align: right;">${formatPrice(i.unit_price * i.quantity)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div style="text-align: right; margin-top: 10px; font-size: 14px;">Perfumes: ${formatPrice(itemsTotal)}</div>
        <div style="text-align: right; font-size: 14px;">Envío: <span id="detail-shipping">${shipping ? formatPrice(shipping) : 'Sin envío'}</span></div>
        <div style="text-align: right; font-weight: bold; margin-top: 4px;">Total: <span id="detail-total">${formatPrice(itemsTotal + shipping)}</span></div>
      </div>

      ${hasShippingColumn ? `
      <div class="shipping-editor">
        <label class="shipping-toggle"><input type="checkbox" id="shipping-enabled" ${shipping > 0 || order.delivery === 'envio' ? 'checked' : ''}> Cobrar envío</label>
        <label>Monto (₡) <input type="number" id="shipping-amount" min="0" step="100" value="${shipping || ''}" placeholder="2000"></label>
        <small>Marca "Cobrar envío" si el pedido se envía: el monto se suma al total y a la factura. Se guarda con "Guardar Cambios".</small>
      </div>` : '<p class="hint" style="margin-bottom: 20px;">Para editar el envío falta ejecutar sql/envio.sql en Supabase.</p>'}

      <div style="margin-bottom: 20px;">
        <label style="display:block; margin-bottom: 5px;">Cambiar Estado</label>
        <select id="new-status" style="width: 100%; padding: 10px; margin-bottom: 10px;">
          <option value="pedido" ${order.status === 'pedido' ? 'selected' : ''}>Pedido</option>
          <option value="comprado" ${order.status === 'comprado' ? 'selected' : ''}>Comprado (Pago confirmado)</option>
          <option value="enviando" ${order.status === 'enviando' ? 'selected' : ''}>Enviando</option>
          <option value="entregado" ${order.status === 'entregado' ? 'selected' : ''}>Entregado</option>
          <option value="cancelado" ${order.status === 'cancelado' ? 'selected' : ''}>Cancelado</option>
        </select>
        <input type="text" id="status-note" placeholder="Nota opcional (ej. Guía de envío)" style="width: 100%; padding: 10px;">
      </div>

      <div style="display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap;">
        <button class="button outline small" id="btn-copy-link">Copiar enlace de seguimiento</button>
        <button class="button outline small" id="btn-wa-client">Enviar por WhatsApp</button>
        <button class="button gold small" id="btn-print-invoice">Imprimir Factura</button>
      </div>

      <div class="dialog-actions">
        <button class="button outline" onclick="this.closest('dialog').close()">Cerrar</button>
        <button class="button gold" id="btn-save-status">Guardar Cambios</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(dialog);
  dialog.showModal();

  // Envío editable: recalcula el total en pantalla
  const shippingEnabled = dialog.querySelector('#shipping-enabled');
  const shippingAmount = dialog.querySelector('#shipping-amount');
  // Monto sugerido: Ajustes > Precio del envío (₡2.000 si está vacío)
  const defaultShipping = () => {
    const value = Number(document.querySelector('#settings-form [name="shippingPrice"]')?.value);
    return Number.isFinite(value) && value > 0 ? value : 2000;
  };
  const currentShipping = () => {
    if (!shippingEnabled || !shippingEnabled.checked) return 0;
    const value = Math.round(Number(shippingAmount.value));
    return Number.isFinite(value) && value > 0 ? value : 0;
  };
  const refreshTotals = () => {
    shippingAmount.disabled = !shippingEnabled.checked;
    if (shippingEnabled.checked && !shippingAmount.value) shippingAmount.value = defaultShipping();
    const s = currentShipping();
    dialog.querySelector('#detail-shipping').textContent = s ? formatPrice(s) : 'Sin envío';
    dialog.querySelector('#detail-total').textContent = formatPrice(itemsTotal + s);
  };
  if (shippingEnabled) {
    shippingEnabled.addEventListener('change', refreshTotals);
    shippingAmount.addEventListener('input', refreshTotals);
    shippingAmount.disabled = !shippingEnabled.checked;
  }

  // Eventos
  dialog.querySelector('#btn-copy-link').addEventListener('click', () => {
    const url = `${window.location.origin}/pedido.html?t=${order.public_token}`;
    navigator.clipboard.writeText(url);
    alert('Enlace copiado al portapapeles');
  });

  dialog.querySelector('#btn-wa-client').addEventListener('click', () => {
    const url = `${window.location.origin}/pedido.html?t=${order.public_token}`;
    const text = `Hola ${order.customer_name}, tu pedido ${order.number} en Imperium está en estado: *${order.status}*. Puedes ver el detalle aquí: ${url}`;
    window.open(`https://wa.me/${order.customer_phone.replace(/\D/g,'')}?text=${encodeURIComponent(text)}`, '_blank');
  });

  // LÓGICA DE CREACIÓN DE FACTURA
  dialog.querySelector('#btn-print-invoice').addEventListener('click', () => {
    // La factura usa el envío que se ve en pantalla (aunque aún no se haya guardado)
    shipping = shippingEnabled ? currentShipping() : shipping;
    // Crear un contenedor para la factura
    const invoiceContainer = document.createElement('div');
    invoiceContainer.className = 'print-container';
    
    const dateStr = new Date(order.created_at).toLocaleString('es-CR');
    
    // Armar HTML de la factura
    invoiceContainer.innerHTML = `
      <div class="invoice-header">
        <div class="invoice-brand">
          <h1>IMPERIUM</h1>
          <p>Perfumería en Costa Rica</p>
          <p>WhatsApp: +506 7199-6225</p>
          <p>Instagram: @imperium__cr</p>
        </div>
        <div class="invoice-info">
          <h2>FACTURA</h2>
          <p><strong>Pedido:</strong> ${order.number}</p>
          <p><strong>Fecha:</strong> ${dateStr}</p>
          <p><strong>Estado:</strong> ${order.status.toUpperCase()}</p>
        </div>
      </div>

      <div class="invoice-client">
        <h3>Datos del Cliente</h3>
        <p><strong>Nombre:</strong> ${escapeHtml(order.customer_name)}</p>
        <p><strong>Teléfono:</strong> ${escapeHtml(order.customer_phone)}</p>
      </div>

      <table class="invoice-table">
        <thead>
          <tr>
            <th>Producto</th>
            <th style="text-align: center;">Cant.</th>
            <th style="text-align: right;">Precio Unit.</th>
            <th style="text-align: right;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(i => `
            <tr>
              <td>${escapeHtml(i.brand)} ${escapeHtml(i.name)} ${i.size ? '('+i.size+'ml)' : ''}</td>
              <td style="text-align: center;">${i.quantity}</td>
              <td style="text-align: right;">${formatPrice(i.unit_price)}</td>
              <td style="text-align: right;">${formatPrice(i.unit_price * i.quantity)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>

      <div class="invoice-totals">
        <div class="invoice-totals-box">
          <div class="subtotal-row"><span>Subtotal:</span><span>${formatPrice(itemsTotal)}</span></div>
          <div class="subtotal-row"><span>Envío:</span><span>${shipping ? formatPrice(shipping) : 'Sin envío'}</span></div>
          <div class="total-row">
            <span>Total:</span>
            <strong>${formatPrice(itemsTotal + shipping)}</strong>
          </div>
        </div>
      </div>

      <div class="invoice-footer">
        <p>¡Gracias por tu compra!</p>
        <p>Disponibilidad, entrega y pago coordinados directamente con Imperium.</p>
      </div>
    `;

    document.body.appendChild(invoiceContainer);
    
    // Ejecutar la impresión nativa
    window.print();
    
    // Limpiar después de imprimir
    setTimeout(() => {
      document.body.removeChild(invoiceContainer);
    }, 1000);
  });

  dialog.querySelector('#btn-save-status').addEventListener('click', async () => {
    const newStatus = dialog.querySelector('#new-status').value;
    const note = dialog.querySelector('#status-note').value;
    
    const newShipping = shippingEnabled ? currentShipping() : (Number(order.shipping) || 0);
    const shippingChanged = hasShippingColumn && newShipping !== (Number(order.shipping) || 0);
    const statusChanged = newStatus !== order.status || note;

    if (!statusChanged && !shippingChanged) {
      dialog.close();
      return;
    }

    const btn = dialog.querySelector('#btn-save-status');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
      const update = { status: newStatus };
      if (shippingChanged) Object.assign(update, { shipping: newShipping, total: itemsTotal + newShipping, delivery: newShipping > 0 ? 'envio' : 'retiro' });
      const { error } = await supabase.schema('imperium').from('orders').update(update).eq('id', id);
      if (error) throw error;
      if (statusChanged) {
        const { error: eventError } = await supabase.schema('imperium').from('order_events').insert([{
          order_id: id,
          status: newStatus,
          note: note || `Estado cambiado a ${newStatus}`
        }]);
        if (eventError) throw eventError;
      }
      
      dialog.close();
      loadOrders();
    } catch (err) {
      console.error(err);
      alert('Error al guardar los cambios.');
      btn.disabled = false;
      btn.textContent = 'Guardar Cambios';
    }
  });
}

export function initPedidos() {
  loadOrders();
}