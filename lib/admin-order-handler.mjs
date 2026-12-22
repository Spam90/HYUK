/** PATCH handler extracted for isolated tests using an injected Supabase client. */
const VALID_STATUS = ['pending', 'paid', 'preparing', 'ready', 'completed', 'cancelled'];
function safeStatusFrom(code) {
  switch (code) {
    case 'order_not_found': return 404;
    case 'order_not_yours': return 403;
    case 'invalid_order_transition':
    case 'order_insufficient_stock': return 409;
    case 'invalid_status':
    case 'invalid_sku':
    case 'order_quantity_invalid':
    case 'order_product_invalid':
    case 'order_option_invalid': return 400;
    default: return 500;
  }
}
export function createOrderPatchHandler({ createClient, createServiceClient, json }) {
  if (typeof createClient !== 'function' || typeof createServiceClient !== 'function' || typeof json !== 'function') {
    throw new TypeError('Dependencias obligatorias');
  }
  return async function PATCH(request, { params } = {}) {
    try {
      const supabase = createClient();
      const { data: { user } = {}, error: authErr } = await supabase.auth.getUser();
      if (authErr || !user) return json({ ok: false, error: 'No autenticado' }, 401);
      const orderId = params?.id;
      if (!orderId || typeof orderId !== 'string' || orderId.length < 8) return json({ ok: false, error: 'Pedido no encontrado' }, 404);
      const body = await request.json().catch(() => ({}));
      const newStatus = String(body?.status || '').trim().toLowerCase();
      if (!VALID_STATUS.includes(newStatus)) return json({ ok: false, error: 'invalid_status', message: 'Estado de pedido inválido' }, 400);

      // Privileged database operations only run after server-side user auth.
      const admin = createServiceClient();
      if (!admin) return json({ ok: false, error: 'Servicio no disponible' }, 503);

      const { data: owned, error: ownershipError } = await admin
        .from('orders').select('id').eq('id', orderId).eq('store_id', user.id).maybeSingle();
      if (ownershipError) throw ownershipError;
      if (!owned) return json({ ok: false, error: 'Pedido no encontrado' }, 404);
      const { data: rpc, error: rpcErr } = await admin.rpc('set_order_status', { p_order_id: orderId, p_new_status: newStatus });
      if (rpcErr) throw rpcErr;
      if (!rpc?.ok) return json({ ok: false, error: rpc?.error || 'internal_error', message: 'No se pudo actualizar el pedido' }, safeStatusFrom(rpc?.error));
      return json({ ok: true, order: rpc?.order || null });
    } catch (err) {
      console.error('[api/orders/id] PATCH error:', err?.message);
      return json({ ok: false, error: 'Error interno al actualizar el pedido' }, 500);
    }
  };
}
