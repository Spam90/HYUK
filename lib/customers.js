// =============================================
// HYUK - DIRECTORIO AUTOMÁTICO DE CLIENTES
// =============================================
// El upsert se ejecuta desde el trigger sync_customer_from_order al insertar
// un pedido. upsert_customer_from_order es un helper interno, no invocable
// directamente por anon/authenticated; las lecturas siguen protegidas por RLS.

/**
 * Obtiene el historial de pedidos de un cliente en una tienda.
 * Pensado para contexto de dueño (RLS owner read) — no para el flujo público.
 */
export async function getCustomerOrders(storeId, customerId) {
  try {
    const { createClient } = await import('@/lib/supabase/client');
    const supabase = createClient();

    const { data: customer } = await supabase
      .from('customers')
      .select('*')
      .eq('id', customerId)
      .eq('store_id', storeId)
      .single();

    if (!customer) return { success: false, error: 'Cliente no encontrado', orders: [] };

    // Buscar pedidos por teléfono o nombre
    let query = supabase
      .from('orders')
      .select('*')
      .eq('store_id', storeId)
      .order('created_at', { ascending: false });

    if (customer.phone) {
      query = query.eq('customer_phone', customer.phone);
    } else {
      query = query.ilike('customer_name', `%${customer.name}%`);
    }

    const { data: orders, error } = await query;

    if (error) throw error;
    return { success: true, orders: orders || [] };
  } catch (error) {
    console.error('Error fetching customer orders:', error);
    // PROMPT 13: mensaje seguro para la UI del admin; detalle en logs.
    return { success: false, error: 'No se pudo cargar el historial del cliente.', orders: [] };
  }
}