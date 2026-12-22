import { createIdempotencyKey } from './order-intake.mjs';

// Utilidades para gestión de pedidos

/**
 * Crea un pedido mediante POST /api/orders. El navegador solo envía IDs,
 * cantidades y selecciones; el servidor aplica rate limit y la BD recalcula
 * precios, descuentos, envío, total y stock de forma transaccional.
 * @param {Object} orderData
 *  - storeId (requerido), customerName/Phone, delivery*, paymentMethod
 *  - items: [{id, quantity, selectedOptions?, skuId|sku?}]
 *  - notes, couponCode, payment_provider, currency
 */
export async function createOrder(orderData) {
  try {
    const storeId = orderData?.storeId;
    if (!storeId) throw new Error('storeId no proporcionado');

    const items = (Array.isArray(orderData.items) ? orderData.items : [])
      .map((it) => ({
        id: it?.id || it?.product_id || it?.product?.id || null,
        quantity: it?.quantity,
        skuId: it?.skuId || it?.sku_id || null,
        sku: it?.sku || it?.sku_code || null,
        selectedOptions: (Array.isArray(it?.selectedOptions)
          ? it.selectedOptions
          : (Array.isArray(it?.options) ? it.options : []))
          .map((option) => ({
            label: option?.label,
            groupLabel: option?.groupLabel || null,
          })),
      }))
      .filter((item) => item.id);

    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        storeId,
        items,
        customerName: orderData.customerName || null,
        customerPhone: orderData.customerPhone || null,
        deliveryAddress: orderData.deliveryAddress || null,
        deliveryMethod: orderData.deliveryMethod || null,
        deliveryZone: orderData.deliveryZone || null,
        paymentMethod: orderData.paymentMethod || null,
        paymentProvider: orderData.payment_provider || orderData.paymentProvider || 'supabase',
        currency: orderData.currency || 'DOP',
        notes: orderData.notes || null,
        couponCode: orderData.couponCode || null,
        idempotencyKey: orderData.idempotencyKey || createIdempotencyKey(),
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok || !payload?.order) {
      throw orderRpcError({
        code: payload?.code || payload?.error || 'internal_error',
        status: response.status || payload?.status,
      }, 'Error creando el pedido');
    }

    return { success: true, order: payload.order };
  } catch (error) {
    console.error('Error creating order:', error);
    return {
      success: false,
      error: translateOrderError(error?.code || error?.message),
      code: error?.code || null,
      status: error?.status || null,
    };
  }
}

/**
 * Obtiene todos los pedidos de una tienda
 */
export async function getOrders(storeId, statusFilter = null) {
  try {
    const { createClient } = await import('@/lib/supabase/client');
    const supabase = createClient();

    let query = supabase
      .from('orders')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false });

    // Filtrar por estado si se proporciona
    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const { data: orders, error } = await query;

    if (error) throw error;

    return { success: true, orders: orders || [] };
  } catch (error) {
    console.error('Error fetching orders:', error);
    // PROMPT 13: mensaje seguro; detalle técnico solo en logs server-side.
    return { success: false, error: 'No se pudieron cargar los pedidos.', orders: [] };
  }
}

/**
 * Actualiza el estado mediante PATCH /api/orders/[id]. La ruta autentica
 * al propietario y llama la RPC transaccional con service_role; inventario,
 * cupones y estado se sincronizan en la misma transacción.
 */
export async function updateOrderStatus(orderId, newStatus) {
  try {
    const response = await fetch('/api/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ status: newStatus }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      throw orderRpcError({
        code: payload?.error || 'internal_error',
        status: response.status || payload?.status,
      }, 'Error actualizando el pedido');
    }
    return { success: true, order: payload.order };
  } catch (error) {
    console.error('Error updating order status:', error);
    return {
      success: false,
      error: error?.message || 'No se pudo actualizar el pedido.',
      code: error?.code || null,
      status: error?.status || null,
    };
  }
}

/**
 * Convierte el resultado de una RPC de pedidos en un Error con código/estado.
 * Los códigos se traducen a mensajes legibles para el usuario/UI.
 */
export function orderRpcError(err, fallback) {
  const message = translateOrderError(err?.code || err?.message);
  const e = new Error(message || fallback || 'Error en la operación de pedido');
  e.code = err?.code || null;
  e.status = err?.status || (err?.code ? 400 : null);
  return e;
}

/** Traduce códigos de negocio de pedidos a mensajes seguros para UI. */
export function translateOrderError(code) {
  const map = {
    order_not_found: 'El pedido no existe.',
    order_not_yours: 'No tienes permisos sobre este pedido.',
    invalid_status: 'Estado de pedido inválido.',
    invalid_order_transition: 'Transición de estado no permitida.',
    order_insufficient_stock: 'Stock insuficiente para realizar esta operación.',
    invalid_sku: 'El SKU seleccionado no es válido para este producto.',
    order_quantity_invalid: 'Cantidad inválida en el pedido.',
    order_product_invalid: 'El pedido incluye un producto no disponible.',
    order_option_invalid: 'Las opciones seleccionadas ya no están disponibles.',
    order_delivery_zone_invalid: 'La zona de entrega no es válida.',
    order_coupon_invalid: 'El cupón no es válido o ya no está disponible.',
    order_coupon_min_purchase: 'El pedido no alcanza la compra mínima para usar este cupón.',
    order_items_empty: 'El pedido no tiene productos.',
    order_items_invalid: 'El contenido del pedido no es válido.',
    order_items_too_many: 'El pedido contiene demasiadas líneas.',
    order_customer_input_invalid: 'Revisa los datos del cliente: uno o más campos superan el límite permitido.',
    internal_error: 'Error interno al procesar el pedido.',
  };
  return map[code || ''] || 'No se pudo procesar el pedido.';
}

/**
 * Obtiene un pedido por ID.
 * El parámetro storeId (opcional pero recomendado) añade una capa extra
 * anti-IDOR: se filtra por store_id incluso si RLS fallara.
 */
export async function getOrderById(orderId, storeId = null) {
  try {
    const { createClient } = await import('@/lib/supabase/client');
    const supabase = createClient();

    let query = supabase
      .from('orders')
      .select('*')
      .eq('id', orderId);

    if (storeId) query = query.eq('store_id', storeId);

    const { data: order, error } = await query.single();

    if (error) throw error;

    return { success: true, order };
  } catch (error) {
    console.error('Error fetching order:', error);
    // PROMPT 13: mensaje seguro; el detalle (PGRST, código Postgres) queda en logs.
    return { success: false, error: 'No se pudo cargar el pedido.' };
  }
}

/**
 * Formatea el estado del pedido para mostrar
 */
export function formatOrderStatus(status) {
  const statusMap = {
        pending: { label: 'Pendiente', color: 'bg-yellow-100 text-yellow-800', icon: '⏳' },
    paid: { label: 'Pagado', color: 'bg-emerald-100 text-emerald-800', icon: '💳' },
    preparing: { label: 'En preparación', color: 'bg-blue-100 text-blue-800', icon: '👨‍🍳' },
    ready: { label: 'Listo para retirar', color: 'bg-purple-100 text-purple-800', icon: '🏪' },
    completed: { label: 'Completado', color: 'bg-green-100 text-green-800', icon: '✅' },
    cancelled: { label: 'Cancelado', color: 'bg-red-100 text-red-800', icon: '❌' },
  };

  return statusMap[status] || { label: status, color: 'bg-gray-100 text-gray-800', icon: '📋' };
}

/**
 * Obtiene el siguiente estado disponible
 */
export function getNextStatus(currentStatus) {
    const statusFlow = {
    pending: 'preparing',
    paid: 'preparing',
    preparing: 'completed',
  };

  return statusFlow[currentStatus] || null;
}