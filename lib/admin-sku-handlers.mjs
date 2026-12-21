// =============================================================
// /api/products/skus — CRUD de SKUs con AUTORIZACIÓN OBLIGATORIA.
//
// FASE 0 SEGURIDAD (corrige IDOR crítico de la auditoría):
//  - Antes: se usaba service_role confiando en storeId/id del
//    cliente SIN verificar sesión → acceso cross-tenant total.
//  - Ahora: 401 sin sesión; el store_id efectivo SIEMPRE es el
//    usuario autenticado (modelo auth.users.id = profiles.id =
//    store_id). storeId ajeno enviado por el cliente → 403.
//    PUT/DELETE verifican propiedad del SKU antes de escribir.
//  - service_role SOLO tras autenticar+autorizar (nunca como
//    sustituto de la autorización).
//
// POLÍTICA HTTP (especificación de respuestas):
//   GET    200 {ok,skus} | 401 | 403 | 404 | 400 | 500 | 503
//   POST   201 {ok,sku}  | 400 | 401 | 403 | 404 | 409 dup | 500 | 503
//   PUT    200 {ok,sku}  | 400 | 401 | 403 | 404 | 500 | 503
//   DELETE 200 {ok}      | 400 | 401 | 403 | 404 | 500 | 503
//   (DELETE mantiene 200+JSON en vez de 204: sin consumidores activos
//    hoy, pero se conserva el formato {ok} por convención del proyecto.)
//   Los errores nunca exponen detalles internos de Postgres; solo log
//   server-side (dbErrorResponse). Formato de error: {ok:false, error}.
// =============================================================


function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Sesión obligatoria. Devuelve user o null (la ruta responde 401). */
async function requireUser(createClient) {
  try {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    return user || null;
  } catch {
    return null;
  }
}

/**
 * Trae el SKU junto al store_id de su producto (service_role).
 * SOLO invocar después de validar la sesión del usuario.
 */
async function getSkuWithStore(admin, id) {
  const { data } = await admin
    .from('product_skus')
    .select('*, products!inner(store_id)')
    .eq('id', id)
    .maybeSingle();
  if (!data) return null;
  return { sku: data, storeId: data?.products?.store_id };
}

/** ¿El cliente intenta operar una tienda distinta a la suya? */
function rejectsForeignStore(user, storeIdFromClient) {
  return Boolean(storeIdFromClient && String(storeIdFromClient) !== String(user.id));
}

/**
 * Traduce errores de BD a respuestas seguras (FASE 14): nunca exponer
 * detalles internos de Postgres al cliente; solo log en servidor.
 */
function dbErrorResponse(err, context) {
  console.error(`[skus] ${context} error:`, err?.message, err?.code || '');
  if (err?.code === '23505') {
    return json({ ok: false, error: 'Ya existe un SKU con ese código para este producto' }, 409);
  }
  if (err?.code === '23514' || err?.code === '22P02') {
    return json({ ok: false, error: 'Datos inválidos (verifica stock y precio)' }, 400);
  }
  return json({ ok: false, error: 'Error interno al guardar el SKU' }, 500);
}

async function GET(req, deps = {}) {
  try {
    const user = await requireUser(deps.createClient);
    if (!user) return json({ ok: false, error: 'No autenticado' }, 401);

    const { searchParams } = new URL(req.url);
    if (rejectsForeignStore(user, searchParams.get('storeId'))) {
      return json({ ok: false, error: 'No autorizado para esta tienda' }, 403);
    }

    const admin = deps.createServiceClient?.();
    if (!admin) return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, 503);

    let query = admin
      .from('product_skus')
      .select('*, products!inner(store_id, name, price)')
      .eq('products.store_id', user.id);

    // Filtro opcional por producto (scoped siempre a la tienda del dueño).
    const productId = searchParams.get('productId');
    if (productId) query = query.eq('product_id', productId);

    const { data, error } = await query;
    if (error) {
      // Tabla aún no migrada → graceful igual que antes.
      const msg = error?.message || '';
      if (msg.includes('does not exist') || error?.code === 'PGRST205' || error?.code === 'PGRST200') {
        return json({ ok: true, skus: [] });
      }
      throw error;
    }

    const skus = (data || []).map((s) => ({
      id: s.id,
      product_id: s.product_id,
      product_name: s.products?.name,
      product_price: s.products?.price,
      sku: s.sku,
      variant_label: s.variant_label,
      stock: s.stock,
      price_override: s.price_override,
      active: s.active,
      created_at: s.created_at,
    }));
    return json({ ok: true, skus });
  } catch (err) {
    return dbErrorResponse(err, 'GET');
  }
}

async function POST(req, deps = {}) {
  try {
    const user = await requireUser(deps.createClient);
    if (!user) return json({ ok: false, error: 'No autenticado' }, 401);

    const body = await req.json().catch(() => ({}));
    const { storeId, productId, sku, variant_label, stock = 0, price_override, active = true } = body || {};

    if (!productId) return json({ ok: false, error: 'productId requerido' }, 400);
    if (active !== undefined && typeof active !== 'boolean') {
      return json({ ok: false, error: 'active debe ser booleano' }, 400);
    }
    if (rejectsForeignStore(user, storeId)) {
      return json({ ok: false, error: 'No autorizado para esta tienda' }, 403);
    }

    // Validación de entrada (rechaza NaN, Infinity, -1, "abc", "10abc", etc.)
    const vSku = deps.parseText(sku, 100);
    const vLabel = deps.parseText(variant_label, 200);
    const vStock = deps.parseStock(stock);
    const vPrice = deps.parsePrice(price_override);
    if (vSku === null || vLabel === null || vStock === null || vPrice === null) {
      return json({
        ok: false,
        error: 'Datos inválidos: sku ≤100 caracteres, variante ≤200, stock entero ≥0 y precio ≥0',
      }, 400);
    }

    const admin = deps.createServiceClient?.();
    if (!admin) return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, 503);

    // Autorización previa: el producto debe pertenecer al usuario.
    const { data: product } = await admin
      .from('products')
      .select('id')
      .eq('id', productId)
      .eq('store_id', user.id)
      .maybeSingle();
    if (!product) return json({ ok: false, error: 'Producto no encontrado' }, 404);

    const { data, error } = await admin
      .from('product_skus')
      .insert({
        product_id: productId,
        sku: vSku ?? null,
        variant_label: vLabel ?? null,
        stock: vStock ?? 0,
        price_override: vPrice ?? null,
        active: Boolean(active),
      })
      .select()
      .single();
    if (error) throw error;
    return json({ ok: true, sku: data }, 201);
  } catch (err) {
    return dbErrorResponse(err, 'POST');
  }
}

async function PUT(req, deps = {}) {
  try {
    const user = await requireUser(deps.createClient);
    if (!user) return json({ ok: false, error: 'No autenticado' }, 401);

    const body = await req.json().catch(() => ({}));
    const { id, storeId, sku, variant_label, stock, price_override, active } = body || {};
    if (!id) return json({ ok: false, error: 'id requerido' }, 400);
    if (active !== undefined && typeof active !== 'boolean') {
      return json({ ok: false, error: 'active debe ser booleano' }, 400);
    }
    if (rejectsForeignStore(user, storeId)) {
      return json({ ok: false, error: 'No autorizado para esta tienda' }, 403);
    }

    const admin = deps.createServiceClient?.();
    if (!admin) return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, 503);

    // Autorización: existencia + propiedad del SKU ANTES de escribir.
    const found = await getSkuWithStore(admin, id);
    if (!found) return json({ ok: false, error: 'SKU no encontrado' }, 404);
    if (String(found.storeId) !== String(user.id)) {
      return json({ ok: false, error: 'SKU pertenece a otra tienda' }, 403);
    }

    const updates = {};
    // Validación de entrada igual que en POST (FASE 3). Un campo inválido
    // rechaza con 400 en lugar de llegar a la BD con NaN/-1/"abc".
    if (sku !== undefined) updates.sku = deps.parseText(sku, 100);
    if (variant_label !== undefined) updates.variant_label = deps.parseText(variant_label, 200);
    if (stock !== undefined) updates.stock = deps.parseStock(stock);
    if (price_override !== undefined) updates.price_override = deps.parsePrice(price_override);
    if (active !== undefined) updates.active = active;

    const invalidField = Object.entries(updates).find(([, v]) => v === null);
    if (invalidField) {
      return json({
        ok: false,
        error: `Valor inválido para '${invalidField[0]}': stock entero ≥0, precio ≥0 y longitudes acotadas`,
      }, 400);
    }

    const { data, error } = await admin.from('product_skus').update(updates).eq('id', id).select().single();
    if (error) throw error;
    return json({ ok: true, sku: data });
  } catch (err) {
    return dbErrorResponse(err, 'PUT');
  }
}

async function DELETE(req, deps = {}) {
  try {
    const user = await requireUser(deps.createClient);
    if (!user) return json({ ok: false, error: 'No autenticado' }, 401);

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return json({ ok: false, error: 'id requerido' }, 400);
    if (rejectsForeignStore(user, searchParams.get('storeId'))) {
      return json({ ok: false, error: 'No autorizado para esta tienda' }, 403);
    }

    const admin = deps.createServiceClient?.();
    if (!admin) return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY no configurada' }, 503);

    // Autorización: existencia + propiedad del SKU ANTES de borrar.
    const found = await getSkuWithStore(admin, id);
    if (!found) return json({ ok: false, error: 'SKU no encontrado' }, 404);
    if (String(found.storeId) !== String(user.id)) {
      return json({ ok: false, error: 'SKU pertenece a otra tienda' }, 403);
    }

    const { error } = await admin.from('product_skus').delete().eq('id', id);
    if (error) throw error;
    return json({ ok: true });
  } catch (err) {
    return dbErrorResponse(err, 'DELETE');
  }
}

export function createSkuRouteHandlers(dependencies = {}) {
  const deps = dependencies;
  if (typeof deps.createClient !== 'function' || typeof deps.createServiceClient !== 'function' || typeof deps.parseStock !== 'function' || typeof deps.parsePrice !== 'function' || typeof deps.parseText !== 'function') throw new TypeError('Dependencias SKU incompletas');
  return { GET: (req) => GET(req, deps), POST: (req) => POST(req, deps), PUT: (req) => PUT(req, deps), DELETE: (req) => DELETE(req, deps) };
}
