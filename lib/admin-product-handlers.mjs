import { getEffectivePlan } from './config/plan-access.mjs';

const MAX_PRICE = 99999999.99;
const TEXT_LIMITS = { name: 160, description: 5000, badge: 80, image_url: 2048 };
const WRITABLE_FIELDS = ['name', 'description', 'price', 'compare_at_price', 'category_id', 'is_available', 'is_featured', 'badge', 'image_url', 'flash_sale_end', 'flash_sale_price'];

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } });
}

function parseNonNegativePrice(value) {
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return null;
  }

  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > MAX_PRICE) return null;
  return Math.round(price * 100) / 100;
}

function safeDbError(error, action) {
  console.error(`[admin-products] ${action}:`, error?.message, error?.code || '');
  if (error?.code === 'P0001' && error?.message?.includes('FREE_PRODUCT_LIMIT_REACHED')) {
    return json({ ok: false, error: 'Has alcanzado el límite de productos de tu plan' }, 403);
  }
  if (error?.code === '23505') return json({ ok: false, error: 'Ya existe un producto con esos datos' }, 409);
  if (['23503', '23514', '22P02', '22007', '22003'].includes(error?.code)) return json({ ok: false, error: 'Datos inválidos o referencia inexistente' }, 400);
  return json({ ok: false, error: 'Error interno al guardar el producto' }, 500);
}

async function getContext(deps) {
  let auth;
  try {
    auth = await deps.createClient().auth.getUser();
  } catch {
    return { response: json({ ok: false, error: 'No autenticado' }, 401) };
  }
  const user = auth?.data?.user;
  if (auth?.error || !user?.id) return { response: json({ ok: false, error: 'No autenticado' }, 401) };
  const admin = deps.createServiceClient();
  if (!admin) return { response: json({ ok: false, error: 'Servicio de base de datos no configurado' }, 503) };
  return { user, admin };
}

function validateProduct(input, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Datos inválidos' };
  const data = {};
  for (const field of Object.keys(input)) {
    if (field === 'original_price') continue; // API legacy del formulario → compare_at_price en DB.
    if (field === 'store_id' || field === 'created_at' || field === 'updated_at') return { error: 'Campo no permitido' };
    if (field === 'id') continue;
    if (!WRITABLE_FIELDS.includes(field)) return { error: `Campo no permitido: ${field}` };
  }
  for (const [field, max] of Object.entries(TEXT_LIMITS)) {
    if (input[field] === undefined) continue;
    if (input[field] !== null && typeof input[field] !== 'string') return { error: `Campo inválido: ${field}` };
    const value = input[field] == null ? null : input[field].trim();
    if (value && value.length > max) return { error: `Campo demasiado largo: ${field}` };
    data[field] = value || null;
  }
  if (!partial && !data.name) return { error: 'El nombre del producto es obligatorio' };
  if (!partial && input.price === undefined) return { error: 'El precio es obligatorio' };
  const priceInput = input.price;
  if (priceInput !== undefined) {
    const price = parseNonNegativePrice(priceInput);
    if (price === null) return { error: 'Precio inválido' };
    data.price = price;
  }
  const compareInput = input.original_price !== undefined ? input.original_price : input.compare_at_price;
  if (compareInput !== undefined) {
    if (compareInput === '' || compareInput === null) data.compare_at_price = null;
    else {
      const price = parseNonNegativePrice(compareInput);
      if (price === null) return { error: 'Precio anterior inválido' };
      data.compare_at_price = price;
    }
  }
  if (input.category_id !== undefined) {
    if (input.category_id !== null && typeof input.category_id !== 'string') return { error: 'Categoría inválida' };
    data.category_id = input.category_id || null;
  }
  for (const field of ['is_available', 'is_featured']) {
    if (input[field] !== undefined) {
      if (typeof input[field] !== 'boolean') return { error: `Campo inválido: ${field}` };
      data[field] = input[field];
    }
  }
  if (input.flash_sale_price !== undefined) {
    if (input.flash_sale_price === '' || input.flash_sale_price === null) data.flash_sale_price = null;
    else {
      const price = parseNonNegativePrice(input.flash_sale_price);
      if (price === null) return { error: 'Precio de oferta inválido' };
      data.flash_sale_price = price;
    }
  }
  if (input.flash_sale_end !== undefined) {
    if (input.flash_sale_end === '' || input.flash_sale_end === null) data.flash_sale_end = null;
    else if (typeof input.flash_sale_end !== 'string' || Number.isNaN(Date.parse(input.flash_sale_end))) return { error: 'Fecha de oferta inválida' };
    else data.flash_sale_end = input.flash_sale_end;
  }
  if (data.flash_sale_price != null && data.flash_sale_end == null) return { error: 'La oferta necesita una fecha de finalización' };
  return { data };
}

async function ensureCategory(admin, categoryId, storeId) {
  if (!categoryId) return true;
  const { data, error } = await admin.from('categories').select('id').eq('id', categoryId).eq('store_id', storeId).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}


async function POST(request, deps) {
  try {
    const { user, admin, response } = await getContext(deps);
    if (response) return response;
    const body = await request.json().catch(() => null);
    const validated = validateProduct(body);
    if (validated.error) return json({ ok: false, error: validated.error }, 400);

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('plan_type, plan, trial_ends_at, subscription_status, plan_expires_at')
      .eq('id', user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return json({ ok: false, error: 'Perfil de tienda no encontrado' }, 404);

    const storedPlan = String(profile.plan_type ?? profile.plan ?? 'free').trim().toLowerCase();
    const effectivePlan = getEffectivePlan(profile);
    // The SQL RPC still protects ordinary Free accounts atomically. This
    // additional check covers stale paid plan_type values after expiry/cancellation.
    if (effectivePlan === 'free' && storedPlan !== 'free') {
      const { count, error: countError } = await admin
        .from('products')
        .select('id', { count: 'exact', head: true })
        .eq('store_id', user.id);
      if (countError) throw countError;
      if ((count ?? 0) >= 6) {
        return json({ ok: false, error: 'Has alcanzado el límite de productos de tu plan' }, 403);
      }
    }

    if (!await ensureCategory(admin, validated.data.category_id, user.id)) return json({ ok: false, error: 'Categoría no encontrada' }, 404);
    // El RPC bloquea la fila de perfil y aplica el límite dentro de la misma
    // transacción que inserta el producto: no existe ventana de carrera.
    const { data, error } = await admin.rpc('create_product_with_plan_limit', {
      p_store_id: user.id,
      p_product: validated.data,
    });
    if (error) throw error;
    const product = Array.isArray(data) ? data[0] : data;
    if (!product) throw new Error('La base de datos no devolvió el producto creado.');
    return json({ ok: true, product }, 201);
  } catch (error) { return safeDbError(error, 'POST'); }
}

async function PATCH(request, deps) {
  try {
    const { user, admin, response } = await getContext(deps);
    if (response) return response;
    const body = await request.json().catch(() => null);
    if (!body?.id || typeof body.id !== 'string') return json({ ok: false, error: 'ID de producto requerido' }, 400);
    const validated = validateProduct(body, { partial: true });
    if (validated.error) return json({ ok: false, error: validated.error }, 400);
    if (!Object.keys(validated.data).length) return json({ ok: false, error: 'No hay cambios para guardar' }, 400);
    const { data: existing, error: findError } = await admin.from('products').select('id').eq('id', body.id).eq('store_id', user.id).maybeSingle();
    if (findError) throw findError;
    if (!existing) return json({ ok: false, error: 'Producto no encontrado' }, 404);
    if (validated.data.category_id !== undefined && !await ensureCategory(admin, validated.data.category_id, user.id)) return json({ ok: false, error: 'Categoría no encontrada' }, 404);
    const { data, error } = await admin.from('products').update(validated.data).eq('id', body.id).eq('store_id', user.id).select('*').single();
    if (error) throw error;
    return json({ ok: true, product: data });
  } catch (error) { return safeDbError(error, 'PATCH'); }
}

async function DELETE(request, deps) {
  try {
    const { user, admin, response } = await getContext(deps);
    if (response) return response;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ ok: false, error: 'ID de producto requerido' }, 400);
    const { data: existing, error: findError } = await admin.from('products').select('id').eq('id', id).eq('store_id', user.id).maybeSingle();
    if (findError) throw findError;
    if (!existing) return json({ ok: false, error: 'Producto no encontrado' }, 404);
    const { error } = await admin.from('products').delete().eq('id', id).eq('store_id', user.id);
    if (error) throw error;
    return json({ ok: true });
  } catch (error) { return safeDbError(error, 'DELETE'); }
}

export function createAdminProductHandlers(deps = {}) {
  if (typeof deps.createClient !== 'function' || typeof deps.createServiceClient !== 'function') throw new TypeError('Dependencias de productos incompletas');
  return { POST: (request) => POST(request, deps), PATCH: (request) => PATCH(request, deps), DELETE: (request) => DELETE(request, deps) };
}
