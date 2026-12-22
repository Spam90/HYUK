-- =============================================
-- ESQUEMA COMPLETO SUPABASE - HYUK Catálogo Digital
-- =============================================

-- =============================================
-- 1. EXTENSIÓN DE TABLA PROFILES
-- =============================================

-- Agregar columnas necesarias a profiles si no existen
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS slug TEXT UNIQUE;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS business_name TEXT;
-- Columnas usadas por el flujo de signup (antes solo existían en scripts FIX)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS full_name TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS store_name TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS tagline TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone_whatsapp TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_open BOOLEAN DEFAULT true;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS store_currency TEXT DEFAULT 'USD';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS social_links JSONB DEFAULT '{}'::jsonb;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS plan_type TEXT DEFAULT 'free';
-- Trial de 28 días con beneficios Pro (el catálogo público nunca se recorta)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMPTZ;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS layout_type TEXT DEFAULT 'grid_modern';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{
  "theme": {
    "primaryColor": "#10B981",
    "secondaryColor": "#0F172A",
    "backgroundColor": "#FAFAFA",
    "cardBackgroundColor": "#FFFFFF",
    "textColor": "#0F172A",
    "accentColor": "#F59E0B",
    "borderRadius": "rounded-2xl",
    "fontFamily": "font-sans",
    "mode": "light"
  },
  "layout": {
    "layoutType": "grid_modern",
    "productGrid": "grid-2-col",
    "headerStyle": "banner-large",
    "categoryStyle": "pills-scroll",
    "productCardStyle": "modern-shadow"
  },
  "banner": {
    "imageUrl": "",
    "tagline": "¡Los mejores productos a un clic!",
    "showAnnouncementBar": true,
    "announcementText": "🚚 Envíos gratis en pedidos mayores a $1,000"
  },
  "whatsapp_checkout": {
    "customMessageHeader": "🛒 *¡NUEVO PEDIDO DE CLIENTE!*",
    "askForAddress": true,
    "askForPaymentMethod": true,
    "paymentOptions": ["Efectivo", "Transferencia / Zelle", "Tarjeta al recibir"],
    "requireClientName": true,
    "deliveryMethods": ["A domicilio", "Retiro en local"]
  }
}'::jsonb;

-- Crear índice para búsquedas por slug
CREATE INDEX IF NOT EXISTS idx_profiles_slug ON profiles(slug);

-- =============================================
-- 2. TABLA DE CATEGORÍAS
-- =============================================

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  icon TEXT,
  image_url TEXT,
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Índice para búsquedas por tienda
CREATE INDEX IF NOT EXISTS idx_categories_store_id ON categories(store_id);

-- =============================================
-- 3. TABLA DE PRODUCTOS
-- =============================================

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  description TEXT,
  price DECIMAL(10,2) NOT NULL DEFAULT 0,
  compare_at_price DECIMAL(10,2),
  image_url TEXT,
  is_available BOOLEAN DEFAULT true,
  is_featured BOOLEAN DEFAULT false,
  badge TEXT,
  sort_order INTEGER DEFAULT 0,
  options JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Índices para rendimiento
CREATE INDEX IF NOT EXISTS idx_products_store_id ON products(store_id);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products(category_id);

-- =============================================
-- 4. TABLA DE OPCIONES DE PRODUCTO (Variantes)
-- =============================================

CREATE TABLE IF NOT EXISTS product_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  choices JSONB DEFAULT '[]'::jsonb,
  is_required BOOLEAN DEFAULT false,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Índice para búsquedas por producto
CREATE INDEX IF NOT EXISTS idx_product_options_product_id ON product_options(product_id);

-- =============================================
-- 5. TRIGGERS PARA UPDATED_AT
-- =============================================

-- Función genérica para actualizar updated_at
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger para profiles
CREATE TRIGGER update_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Trigger para categories
CREATE TRIGGER update_categories_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Trigger para products
CREATE TRIGGER update_products_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- 6. POLÍTICAS RLS (Row Level Security)
-- =============================================

-- Habilitar RLS en todas las tablas
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_options ENABLE ROW LEVEL SECURITY;

-- =============================================
-- POLÍTICAS PARA PROFILES
-- =============================================

-- Lectura pública SOLO de tiendas publicadas (slug) y SOLO columnas públicas.
-- email/whatsapp/teléfono/plan/stripe/trial están REVOCADOS para anon
-- (migraciones 11/13): el catálogo usa service_role para columnas completas.
CREATE POLICY "public_read_published_stores" ON profiles
  FOR SELECT USING (slug IS NOT NULL AND slug <> '');

REVOKE SELECT ON public.profiles FROM anon;
GRANT SELECT (
  id, slug, business_name, store_name, full_name, logo_url, settings,
  store_currency, is_open, social_links, primary_color, secondary_color,
  tagline, layout_type, created_at, updated_at
) ON public.profiles TO anon;

-- Authenticated users can read their own profile and published store info
GRANT SELECT (
  id, slug, business_name, store_name, full_name, logo_url, settings,
  store_currency, is_open, social_links, primary_color, secondary_color,
  tagline, layout_type, created_at, updated_at
) ON public.profiles TO authenticated;

-- El usuario puede actualizar su propio perfil
CREATE POLICY "Owner update profile" ON profiles
  FOR UPDATE USING (auth.uid() = id);

-- El usuario puede insertar su propio perfil
CREATE POLICY "Owner insert profile" ON profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

-- =============================================
-- POLÍTICAS PARA CATEGORIES
-- =============================================

-- Lectura pública de categorías activas SOLO de tiendas publicadas (slug).
CREATE POLICY "public_read_categories_published" ON categories
  FOR SELECT USING (
    is_active = true AND store_id IN (
      SELECT id FROM profiles WHERE slug IS NOT NULL AND slug <> ''
    )
  );

-- Lectura de todas las categorías para el dueño
CREATE POLICY "Owner read categories" ON categories
  FOR SELECT USING (auth.uid() = store_id);

-- El dueño puede crear categorías
CREATE POLICY "Owner insert categories" ON categories
  FOR INSERT WITH CHECK (auth.uid() = store_id);

-- El dueño puede actualizar categorías
CREATE POLICY "Owner update categories" ON categories
  FOR UPDATE USING (auth.uid() = store_id);

-- El dueño puede eliminar categorías
CREATE POLICY "Owner delete categories" ON categories
  FOR DELETE USING (auth.uid() = store_id);

-- =============================================
-- POLÍTICAS PARA PRODUCTS
-- =============================================

-- Lectura pública de productos SOLO de tiendas publicadas (slug).
CREATE POLICY "public_read_products_published" ON products
  FOR SELECT USING (
    is_available = true AND store_id IN (
      SELECT id FROM profiles WHERE slug IS NOT NULL AND slug <> ''
    )
  );

-- Lectura de todos los productos para el dueño
CREATE POLICY "Owner read products" ON products
  FOR SELECT USING (auth.uid() = store_id);

-- El dueño puede crear productos
CREATE POLICY "Owner insert products" ON products
  FOR INSERT WITH CHECK (auth.uid() = store_id);

-- El dueño puede actualizar productos
CREATE POLICY "Owner update products" ON products
  FOR UPDATE USING (auth.uid() = store_id);

-- El dueño puede eliminar productos
CREATE POLICY "Owner delete products" ON products
  FOR DELETE USING (auth.uid() = store_id);

-- =============================================
-- POLÍTICAS PARA PRODUCT_OPTIONS
-- =============================================

-- Lectura pública de opciones de productos SOLO de tiendas publicadas (slug).
CREATE POLICY "public_read_product_options_published" ON product_options
  FOR SELECT USING (
    product_id IN (
      SELECT p.id FROM products p
      WHERE p.store_id IN (
        SELECT id FROM profiles WHERE slug IS NOT NULL AND slug <> ''
      )
    )
  );

-- El dueño puede crear opciones (a través de sus productos)
CREATE POLICY "Owner insert product options" ON product_options
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_options.product_id
      AND p.store_id = auth.uid()
    )
  );

-- El dueño puede actualizar opciones
CREATE POLICY "Owner update product options" ON product_options
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_options.product_id
      AND p.store_id = auth.uid()
    )
  );

-- El dueño puede eliminar opciones
CREATE POLICY "Owner delete product options" ON product_options
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM products p
      WHERE p.id = product_options.product_id
      AND p.store_id = auth.uid()
    )
  );

-- =============================================
-- 7. SEED DATA (Datos de prueba)
-- =============================================

-- Insertar perfil demo
-- Nota: Esto requiere que exista un usuario en auth.users con este UUID
-- Para propósitos de desarrollo, puedes crear el usuario manualmente en Supabase Auth
-- y luego ejecutar este INSERT, o modificar el UUID para usar uno existente

-- INSERT INTO profiles (id, slug, business_name, tagline, phone_whatsapp, plan_type, settings)
-- VALUES (
--   '00000000-0000-0000-0000-000000000000'::uuid,
--   'demo',
--   'Demo Store',
--   'Los mejores productos a un clic',
--   '+1234567890',
--   'free',
--   '{
--     "theme": {
--       "primaryColor": "#EF4444",
--       "secondaryColor": "#F59E0B",
--       "backgroundColor": "#FFFBEB",
--       "cardBackgroundColor": "#FFFFFF",
--       "textColor": "#1F2937",
--       "accentColor": "#F59E0B",
--       "borderRadius": "rounded-xl",
--       "fontFamily": "font-sans",
--       "mode": "light"
--     },
--     "layout": {
--       "productGrid": "grid-2-col",
--       "headerStyle": "banner-large",
--       "categoryStyle": "pills-scroll",
--       "productCardStyle": "modern-shadow"
--     },
--     "banner": {
--       "imageUrl": "https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1200",
--       "tagline": "¡Los mejores productos a un clic!",
--       "showAnnouncementBar": true,
--       "announcementText": "🚚 Envíos gratis en pedidos mayores a $1,000"
--     },
--     "whatsapp_checkout": {
--       "customMessageHeader": "🛒 *¡NUEVO PEDIDO DE CLIENTE!*",
--       "askForAddress": true,
--       "askForPaymentMethod": true,
--       "paymentOptions": ["Efectivo", "Transferencia / Zelle", "Tarjeta al recibir"],
--       "requireClientName": true,
--       "deliveryMethods": ["A domicilio", "Retiro en local"]
--     }
--   }'::jsonb
-- );

-- =============================================
-- NOTAS PARA DESARROLLO
-- =============================================

-- Para crear el usuario demo:
-- 1. Ir a Supabase Dashboard → Authentication → Users
-- 2. Crear un nuevo usuario con email: demo@hyuk.app
-- 3. Copiar el UUID del usuario creado
-- 4. Reemplazar '00000000-0000-0000-0000-000000000000' en el INSERT anterior con ese UUID
-- 5. Ejecutar el INSERT

-- Para insertar datos de prueba después de crear el perfil demo:
-- 1. Obtener el store_id del perfil demo
-- 2. Insertar categorías asociadas a ese store_id
-- 3. Insertar productos asociados a esas categorías

-- Ejemplo de inserción de categorías demo:
-- INSERT INTO categories (store_id, name, slug, icon, sort_order)
-- VALUES
--   ('UUID_DEL_PERFIL_DEMO', 'Entradas', 'entradas', '🥗', 1),
--   ('UUID_DEL_PERFIL_DEMO', 'Platos Fuertes', 'platos-fuertes', '🍖', 2),
--   ('UUID_DEL_PERFIL_DEMO', 'Bebidas', 'bebidas', '🥤', 3);

-- Ejemplo de inserción de productos demo:
-- INSERT INTO products (store_id, category_id, name, description, price, image_url, badge, is_available, sort_order)
-- VALUES
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_ENTRADAS', 'Ensalada César', 'Lechuga romana, crutones, queso parmesano y aderezo césar', 12.99, 'https://images.unsplash.com/photo-1546793665-c74683f339c1?w=400', 'Popular', true, 1),
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_ENTRADAS', 'Bruschetta', 'Pan tostado con tomate, albahaca y aceite de oliva', 8.99, 'https://images.unsplash.com/photo-1572695157366-5e585ab2b69f?w=400', null, true, 2),
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_PLATOS_FUERTES', 'Hamburguesa Clásica', 'Carne angus, queso cheddar, lechuga, tomate y cebolla', 15.99, 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=400', 'Popular', true, 1),
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_PLATOS_FUERTES', 'Pizza Margherita', 'Salsa de tomate, mozzarella fresca y albahaca', 18.99, 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?w=400', null, true, 2),
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_PLATOS_FUERTES', 'Pasta Carbonara', 'Spaghetti con salsa carbonara, panceta y queso pecorino', 16.99, 'https://images.unsplash.com/photo-1612874742237-6526221588e3?w=400', 'Nuevo', true, 3),
--   ('UUID_DEL_PERFIL_DEMO', 'UUID_CATEGORIA_BEBIDAS', 'Limonada Fresca', 'Limones frescos exprimidos con hielo y menta', 4.99, 'https://images.unsplash.com/photo-1621263764928-df1444c5e859?w=400', null, true, 1);

-- =============================================
-- 8. TABLA DE PEDIDOS
-- =============================================

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT,
  delivery_address TEXT,
  delivery_method TEXT,
  payment_method TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'preparing', 'ready', 'completed', 'cancelled')),
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Índice para búsquedas por tienda y estado
CREATE INDEX IF NOT EXISTS idx_orders_store_id ON orders(store_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);

-- Trigger para actualizar updated_at en orders
CREATE TRIGGER update_orders_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Políticas RLS finales para orders: solo lectura del propietario.
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read orders" ON public.orders;
DROP POLICY IF EXISTS "Public insert orders" ON public.orders;
DROP POLICY IF EXISTS "public_read_orders" ON public.orders;
DROP POLICY IF EXISTS "public_insert_orders" ON public.orders;
DROP POLICY IF EXISTS "owners_modify_orders" ON public.orders;
DROP POLICY IF EXISTS "owners_insert_orders" ON public.orders;
DROP POLICY IF EXISTS "owners_select_orders" ON public.orders;
DROP POLICY IF EXISTS "owners_update_orders" ON public.orders;
DROP POLICY IF EXISTS "Owner read orders" ON public.orders;
DROP POLICY IF EXISTS "Owner update orders" ON public.orders;
DROP POLICY IF EXISTS "Owner insert orders" ON public.orders;
DROP POLICY IF EXISTS "Owner delete orders" ON public.orders;
DROP POLICY IF EXISTS owner_read_orders ON public.orders;
DROP POLICY IF EXISTS owner_insert_orders ON public.orders;
DROP POLICY IF EXISTS owner_update_orders ON public.orders;
DROP POLICY IF EXISTS owner_delete_orders ON public.orders;

CREATE POLICY owner_read_orders ON public.orders
  FOR SELECT USING (auth.uid() = store_id);

-- El catálogo crea pedidos únicamente mediante create_order_with_items SECURITY DEFINER.
-- El tracking público usa una ruta server-side con service_role y token; no necesita SELECT anon.
-- =============================================
-- 9. STORAGE PARA IMÁGENES (Supabase Storage)
-- =============================================

-- Crear bucket para almacenamiento de imágenes
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'store-assets',
  'store-assets',
  true,
  5242880, -- 5MB límite
  ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']::text[]
) ON CONFLICT (id) DO NOTHING;

-- Políticas RLS para Storage
-- Lectura pública de objetos
CREATE POLICY "Public read store assets" ON storage.objects
  FOR SELECT USING (bucket_id = 'store-assets');

-- Usuarios autenticados pueden subir archivos a su propia carpeta
CREATE POLICY "Owner upload store assets" ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'store-assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- Usuarios autenticados pueden actualizar sus propios archivos
CREATE POLICY "Owner update store assets" ON storage.objects
  FOR UPDATE USING (
    bucket_id = 'store-assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- Usuarios autenticados pueden eliminar sus propios archivos
CREATE POLICY "Owner delete store assets" ON storage.objects
  FOR DELETE USING (
    bucket_id = 'store-assets'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- =============================================
-- 10. MÓDULO DE MARKETING - TABLA DE CUPONES
-- =============================================

-- Corregir constraint de orders para soportar los estados del ciclo de vida
-- (incluye 'paid', usado por el webhook de Stripe)
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending', 'paid', 'preparing', 'ready', 'completed', 'cancelled'));

-- Agregar columnas de descuento/cupón a orders
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon_code TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS discount_amount DECIMAL(10,2) DEFAULT 0;

-- Campos de pasarela de pagos y estado
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (payment_status IN ('pending','paid','failed','refunded'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_provider TEXT NOT NULL DEFAULT 'supabase';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_session_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'DOP';

CREATE TABLE IF NOT EXISTS coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent', 'fixed')),
  discount_value DECIMAL(10,2) NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used_count INTEGER DEFAULT 0,
  expires_at TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(store_id, code)
);

CREATE INDEX IF NOT EXISTS idx_coupons_store_id ON coupons(store_id);
CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);

ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;

-- El dueño puede ver sus cupones
CREATE POLICY "Owner read coupons" ON coupons
  FOR SELECT USING (auth.uid() = store_id);

-- Lectura pública de cupones activos (para validar códigos en el catálogo)
CREATE POLICY "Public read active coupons" ON coupons
  FOR SELECT USING (is_active = true);

-- El dueño crea cupones
CREATE POLICY "Owner insert coupons" ON coupons
  FOR INSERT WITH CHECK (auth.uid() = store_id);

-- El dueño actualiza cupones
CREATE POLICY "Owner update coupons" ON coupons
  FOR UPDATE USING (auth.uid() = store_id);

-- El dueño elimina cupones
CREATE POLICY "Owner delete coupons" ON coupons
  FOR DELETE USING (auth.uid() = store_id);

-- Trigger para actualizar used_count automáticamente al crear un pedido con cupón
CREATE OR REPLACE FUNCTION increment_coupon_usage()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.coupon_code IS NOT NULL AND NEW.coupon_code != '' THEN
    UPDATE coupons
    SET used_count = used_count + 1
    WHERE store_id = NEW.store_id AND code = NEW.coupon_code;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS inc_coupon_usage_on_order ON orders;
CREATE TRIGGER inc_coupon_usage_on_order
  AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION increment_coupon_usage();

-- =============================================
-- 11. MÓDULO DE CLIENTES - DIRECTORIO AUTOMÁTICO
-- =============================================

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  last_order_date TIMESTAMPTZ,
  total_spent DECIMAL(12,2) DEFAULT 0,
  total_orders INTEGER DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Un cliente por (tienda, teléfono) cuando hay teléfono
CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_store_phone
  ON customers(store_id, phone) WHERE phone IS NOT NULL;

-- Un cliente por (tienda, nombre) cuando no hay teléfono
CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_store_name_nophone
  ON customers(store_id, name) WHERE phone IS NULL;

CREATE INDEX IF NOT EXISTS idx_customers_store_id ON customers(store_id);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

-- El dueño puede ver, actualizar y eliminar sus clientes
CREATE POLICY "Owner read customers" ON customers
  FOR SELECT USING (auth.uid() = store_id);

CREATE POLICY "Owner update customers" ON customers
  FOR UPDATE USING (auth.uid() = store_id);

CREATE POLICY "Owner delete customers" ON customers
  FOR DELETE USING (auth.uid() = store_id);

-- El upsert automático de clientes (flujo público de pedidos) NO usa políticas
-- públicas: lo realiza la función SECURITY DEFINER upsert_customer_from_order,
-- que escribe siempre dentro del store_id recibido y jamás expone lecturas.
-- (Ver migración 20240101000012_phase05_stability.sql — misma definición.)
CREATE OR REPLACE FUNCTION upsert_customer_from_order(
  p_store_id uuid,
  p_name     text,
  p_phone    text DEFAULT NULL,
  p_address  text DEFAULT NULL,
  p_total    numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_name  text := nullif(trim(coalesce(p_name, '')), '');
  v_addr  text := nullif(trim(coalesce(p_address, '')), '');
  v_total numeric := greatest(coalesce(p_total, 0), 0);
  v_id    uuid;
BEGIN
  IF p_store_id IS NULL OR v_name IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_phone IS NOT NULL THEN
    INSERT INTO customers (store_id, name, phone, address, last_order_date, total_spent, total_orders)
    VALUES (p_store_id, v_name, v_phone, v_addr, now(), v_total, 1)
    ON CONFLICT (store_id, phone) WHERE phone IS NOT NULL
    DO UPDATE
      SET name = EXCLUDED.name,
          phone = EXCLUDED.phone,
          address = COALESCE(EXCLUDED.address, customers.address),
          last_order_date = now(),
          total_spent = customers.total_spent + EXCLUDED.total_spent,
          total_orders = customers.total_orders + 1
    RETURNING id INTO v_id;
  ELSE
    INSERT INTO customers (store_id, name, phone, address, last_order_date, total_spent, total_orders)
    VALUES (p_store_id, v_name, NULL, v_addr, now(), v_total, 1)
    ON CONFLICT (store_id, name) WHERE phone IS NULL
    DO UPDATE
      SET address = COALESCE(EXCLUDED.address, customers.address),
          last_order_date = now(),
          total_spent = customers.total_spent + EXCLUDED.total_spent,
          total_orders = customers.total_orders + 1
    RETURNING id INTO v_id;
  END IF;

  RETURN v_id;
END;
$$;

-- La función helper no es invocable desde clientes. El trigger la ejecuta
-- dentro de la misma transacción que crea el pedido.
REVOKE EXECUTE ON FUNCTION public.upsert_customer_from_order(uuid, text, text, text, numeric)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_customer_from_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.upsert_customer_from_order(
    NEW.store_id,
    NEW.customer_name,
    NEW.customer_phone,
    NEW.delivery_address,
    NEW.total_amount
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'sync_customer_from_order failed with SQLSTATE %', SQLSTATE;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_customer_from_order()
  FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS sync_customer_from_order ON public.orders;
CREATE TRIGGER sync_customer_from_order
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_customer_from_order();

-- Trigger updated_at para customers
CREATE TRIGGER update_customers_updated_at
  BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Trigger updated_at para coupons
CREATE TRIGGER update_coupons_updated_at
  BEFORE UPDATE ON coupons
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================
-- 12. CONFIGURACIÓN DE MARKETING EN PROFILES
-- =============================================

-- Agregar nodo marketing a settings de perfiles existentes
UPDATE profiles
SET settings = jsonb_set(
  COALESCE(settings, '{}'::jsonb),
  '{marketing}',
  '{
    "showAnnouncementBar": true,
    "announcementText": "🎉 ¡Usa el cupón HYUK10 para obtener 10% de descuento en tu primer pedido!",
    "showPopup": false,
    "popupTitle": "🎁 ¡Bienvenido a nuestra tienda!",
    "popupText": "Obtén un 10% de descuento en tu primer pedido usando el cupón HYUK10.",
    "popupButtonLabel": "¡Comenzar!"
  }'::jsonb,
  true
)
WHERE settings IS NULL OR NOT settings ? 'marketing';
-- =============================================
-- 13. GATILLOS DE VENTA - OFERTAS RELÁMPAGO + ZONAS DE DELIVERY
-- =============================================

-- Oferta relámpago: fecha límite de la oferta y precio especial opcional
ALTER TABLE products ADD COLUMN IF NOT EXISTS flash_sale_end TIMESTAMPTZ;
ALTER TABLE products ADD COLUMN IF NOT EXISTS flash_sale_price DECIMAL(10,2);

-- Zonas de delivery: se guardan en settings.theme.deliveryZones (JSONB en profiles).
-- Las siguientes columnas en orders guardan el histórico de envío al confirmar.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_zone TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee DECIMAL(10,2) DEFAULT 0;

-- Stock físico: base para alertas de escasez ("¡Solo quedan N!")
ALTER TABLE products ADD COLUMN IF NOT EXISTS stock INTEGER DEFAULT 0;

-- Bucket de almacenamiento para banners/imágenes del admin
INSERT INTO storage.buckets (id, name, public) VALUES ('banners', 'banners', true)
  ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, public) VALUES ('products', 'products', true)
  ON CONFLICT (id) DO NOTHING;

-- Políticas de storage para banners/imágenes admin
DROP POLICY IF EXISTS "Public storage read banners" ON storage.objects;
CREATE POLICY "Public storage read banners" ON storage.objects
  FOR SELECT USING (bucket_id = 'banners');
DROP POLICY IF EXISTS "Authenticated storage insert banners" ON storage.objects;
CREATE POLICY "Authenticated storage insert banners" ON storage.objects
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND bucket_id = 'banners');

-- ============================================================================
-- product_skus — VARIANTES / INVENTARIO (migraciones 9 + 15 + 16)
-- Fuente de verdad del stock. Estructura real verificada contra la BD.
-- ============================================================================
CREATE TABLE IF NOT EXISTS product_skus (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id     UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku            TEXT,
  variant_label  TEXT,          -- ej. "Grande / Extra queso"
  stock          INTEGER NOT NULL DEFAULT 0,
  price_override DECIMAL(10,2), -- null => usa products.price
  active         BOOLEAN NOT NULL DEFAULT true,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Integridad (migración 16 — CHECKs verificados en BD real):
  CONSTRAINT product_skus_stock_nonneg        CHECK (stock >= 0),
  CONSTRAINT product_skus_price_override_valid
    CHECK (price_override IS NULL OR (price_override >= 0 AND price_override <= 9999999.99)),
  CONSTRAINT product_skus_sku_len             CHECK (sku IS NULL OR length(sku) <= 100),
  CONSTRAINT product_skus_variant_label_len   CHECK (variant_label IS NULL OR length(variant_label) <= 200)
);
-- Duplicados de código SKU dentro del mismo producto:
CREATE UNIQUE INDEX IF NOT EXISTS product_skus_product_id_sku_key ON product_skus (product_id, sku);
CREATE INDEX IF NOT EXISTS idx_product_skus_active_stock ON product_skus (active, stock);

-- RLS: el dueño gestiona vía ownership del producto; público solo lee
-- SKUs activos de tiendas publicadas (sin exponer el CRM de otras tiendas).
ALTER TABLE product_skus ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "owner_manage_product_skus" ON product_skus;
CREATE POLICY "owner_manage_product_skus" ON product_skus
  FOR ALL USING (
    auth.uid() = (SELECT p.store_id FROM products p WHERE p.id = product_skus.product_id)
  );
DROP POLICY IF EXISTS "public_read_product_skus_published" ON product_skus;
CREATE POLICY "public_read_product_skus_published" ON product_skus
  FOR SELECT USING (
    active = true
    AND product_id IN (
      SELECT p.id FROM products p
      WHERE p.store_id IN (SELECT s.id FROM profiles s WHERE s.slug IS NOT NULL AND s.slug <> '')
    )
  );

-- =============================================
-- 8. TABLA DE ITEMS DE PEDIDO (order_items)
-- =============================================

CREATE TABLE IF NOT EXISTS order_items (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       UUID,
  product_name     TEXT NOT NULL,
  quantity         INTEGER NOT NULL DEFAULT 1,
  unit_price       DECIMAL(10,2) NOT NULL DEFAULT 0,
  total_price      DECIMAL(10,2) NOT NULL DEFAULT 0,
  options          JSONB DEFAULT '[]'::jsonb,
  notes            TEXT,
  product_name_snapshot  TEXT,
  unit_price_snapshot  NUMERIC(12,2),
  total_price_snapshot NUMERIC(10,2) NOT NULL DEFAULT 0,
  options_snapshot JSONB DEFAULT '[]'::jsonb,
  sku_snapshot     JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owners_modify_order_items" ON public.order_items;
DROP POLICY IF EXISTS "public_read_order_items" ON public.order_items;
DROP POLICY IF EXISTS "service_insert_order_items" ON public.order_items;
DROP POLICY IF EXISTS "service_update_order_items" ON public.order_items;
DROP POLICY IF EXISTS "owners_select_order_items" ON public.order_items;
DROP POLICY IF EXISTS "owner_read_order_items" ON public.order_items;
DROP POLICY IF EXISTS owner_read_order_items_v2 ON public.order_items;
DROP POLICY IF EXISTS owner_delete_order_items ON public.order_items;

CREATE POLICY owner_read_order_items_v2 ON public.order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.store_id = auth.uid()
    )
  );



-- Privilegios finales consolidados para ambas tablas de pedidos.
REVOKE ALL PRIVILEGES ON TABLE public.orders, public.order_items FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.orders, public.order_items FROM authenticated;
GRANT SELECT ON TABLE public.orders, public.order_items TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.orders, public.order_items TO service_role;

-- ============================================================================
-- MIGRACIÓN 20240101000019 — LÍMITE ATÓMICO DE PRODUCTOS FREE
-- La fila de profiles actúa como mutex transaccional por tienda. Todas las
-- inserciones de productos deben pasar por esta función.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.create_product_with_plan_limit(
  p_store_id UUID,
  p_product JSONB
)
RETURNS SETOF public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_plan_type TEXT;
  v_plan TEXT;
  v_trial_ends_at TIMESTAMPTZ;
  v_effective_plan TEXT;
  v_product public.products%ROWTYPE;
  v_product_count BIGINT;
BEGIN
  IF p_store_id IS NULL OR p_product IS NULL OR jsonb_typeof(p_product) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_INPUT' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_product) AS supplied(key)
    WHERE supplied.key NOT IN (
      'name', 'description', 'price', 'compare_at_price', 'category_id',
      'is_available', 'is_featured', 'badge', 'image_url',
      'flash_sale_end', 'flash_sale_price'
    )
  ) THEN
    RAISE EXCEPTION 'INVALID_PRODUCT_FIELDS' USING ERRCODE = '22023';
  END IF;

  -- Serializa creaciones de una misma tienda hasta terminar la transacción.
  SELECT profile.plan_type, profile.plan, profile.trial_ends_at
    INTO v_plan_type, v_plan, v_trial_ends_at
  FROM public.profiles AS profile
  WHERE profile.id = p_store_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'STORE_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  v_effective_plan := COALESCE(
    NULLIF(lower(btrim(v_plan_type)), ''),
    NULLIF(lower(btrim(v_plan)), ''),
    'free'
  );

  IF v_effective_plan = 'free'
     AND (v_trial_ends_at IS NULL OR v_trial_ends_at <= now()) THEN
    SELECT count(*) INTO v_product_count
    FROM public.products
    WHERE store_id = p_store_id;

    IF v_product_count >= 6 THEN
      RAISE EXCEPTION 'FREE_PRODUCT_LIMIT_REACHED' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_product := jsonb_populate_record(NULL::public.products, p_product);

  IF v_product.category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.categories
    WHERE id = v_product.category_id AND store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'CATEGORY_NOT_FOUND_FOR_STORE' USING ERRCODE = '23503';
  END IF;

  RETURN QUERY
  INSERT INTO public.products (
    store_id, category_id, name, description, price, compare_at_price,
    image_url, is_available, is_featured, badge, flash_sale_end, flash_sale_price
  )
  VALUES (
    p_store_id, v_product.category_id, v_product.name, v_product.description,
    v_product.price, v_product.compare_at_price, v_product.image_url,
    COALESCE(v_product.is_available, true), COALESCE(v_product.is_featured, false),
    v_product.badge, v_product.flash_sale_end, v_product.flash_sale_price
  )
  RETURNING *;
END;
$$;

REVOKE ALL ON FUNCTION public.create_product_with_plan_limit(UUID, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_product_with_plan_limit(UUID, JSONB)
  TO service_role;

-- Evita que clientes autenticados eludan el límite escribiendo directamente.
DROP POLICY IF EXISTS "Owner insert products" ON public.products;
REVOKE INSERT ON TABLE public.products FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.products TO service_role;

COMMIT;


-- ============================================================================
-- MIGRACIÓN 20240101000020 — CERRAR RPC LEGACY DE INVENTARIO
-- decrement_sku_stock() es SECURITY DEFINER y no valida ownership del SKU.
-- No se usa desde la aplicación: el flujo vigente usa decrement_order_stock().
-- Por tanto, solo service_role puede invocarla.
-- ============================================================================
BEGIN;

REVOKE ALL ON FUNCTION public.decrement_sku_stock(uuid, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decrement_sku_stock(uuid, integer)
  TO service_role;

COMMIT;


-- MIGRACION 21: las RPC internas de inventario solo se ejecutan desde funciones
-- SECURITY DEFINER del servidor (set_order_status) o service_role.
-- Los clientes deben usar set_order_status; no llamar estas RPC directamente.
BEGIN;
REVOKE ALL ON FUNCTION public.decrement_order_stock(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_order_stock(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decrement_order_stock(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.restore_order_stock(uuid) TO service_role;
COMMIT;

-- Final catalog RLS policy consolidation.
-- Consolidate owner and published-catalog SELECT access into one policy
-- per table. Preserve public visibility and tenant ownership while avoiding
-- repeated permissive SELECT policy evaluation for authenticated users.

-- CATEGORIES
DROP POLICY IF EXISTS owner_manage_categories ON public.categories;
DROP POLICY IF EXISTS public_read_categories_published ON public.categories;
CREATE POLICY catalog_read_categories ON public.categories
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_active = true
      AND store_id IN (
        SELECT p.id FROM public.profiles p
        WHERE p.slug IS NOT NULL AND p.slug <> ''
      )
    )
  );
CREATE POLICY owner_insert_categories ON public.categories
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_categories ON public.categories
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_categories ON public.categories
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- COUPONS
DROP POLICY IF EXISTS owner_manage_coupons ON public.coupons;
DROP POLICY IF EXISTS public_read_active_coupons ON public.coupons;
CREATE POLICY catalog_read_coupons ON public.coupons
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_active = true
      AND EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = coupons.store_id AND p.slug IS NOT NULL
      )
    )
  );
CREATE POLICY owner_insert_coupons ON public.coupons
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_coupons ON public.coupons
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_coupons ON public.coupons
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- PRODUCTS
DROP POLICY IF EXISTS owner_manage_products ON public.products;
DROP POLICY IF EXISTS public_read_products_published ON public.products;
CREATE POLICY catalog_read_products ON public.products
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = store_id
    OR (
      is_available = true
      AND store_id IN (
        SELECT p.id FROM public.profiles p
        WHERE p.slug IS NOT NULL AND p.slug <> ''
      )
    )
  );
CREATE POLICY owner_insert_products ON public.products
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_update_products ON public.products
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = store_id)
  WITH CHECK ((SELECT auth.uid()) = store_id);
CREATE POLICY owner_delete_products ON public.products
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = store_id);

-- PRODUCT OPTIONS
DROP POLICY IF EXISTS "Owner manage product options" ON public.product_options;
DROP POLICY IF EXISTS public_read_product_options_published ON public.product_options;
CREATE POLICY catalog_read_product_options ON public.product_options
  FOR SELECT TO public
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND (
          p.store_id = (SELECT auth.uid())
          OR p.store_id IN (
            SELECT profile.id FROM public.profiles profile
            WHERE profile.slug IS NOT NULL AND profile.slug <> ''
          )
        )
    )
  );
CREATE POLICY owner_insert_product_options ON public.product_options
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );
CREATE POLICY owner_update_product_options ON public.product_options
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );
CREATE POLICY owner_delete_product_options ON public.product_options
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_options.product_id
        AND p.store_id = (SELECT auth.uid())
    )
  );

-- PRODUCT SKUS
DROP POLICY IF EXISTS owner_manage_product_skus ON public.product_skus;
DROP POLICY IF EXISTS public_read_product_skus_published ON public.product_skus;
CREATE POLICY catalog_read_product_skus ON public.product_skus
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
    OR (
      active = true
      AND product_id IN (
        SELECT p.id FROM public.products p
        WHERE p.store_id IN (
          SELECT profile.id FROM public.profiles profile
          WHERE profile.slug IS NOT NULL AND profile.slug <> ''
        )
      )
    )
  );
CREATE POLICY owner_insert_product_skus ON public.product_skus
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );
CREATE POLICY owner_update_product_skus ON public.product_skus
  FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  )
  WITH CHECK (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );
CREATE POLICY owner_delete_product_skus ON public.product_skus
  FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = (
      SELECT p.store_id FROM public.products p
      WHERE p.id = product_skus.product_id
    )
  );

-- PROFILES
DROP POLICY IF EXISTS "Owner manage profiles" ON public.profiles;
DROP POLICY IF EXISTS public_read_published_stores ON public.profiles;
CREATE POLICY owner_or_public_read_profiles ON public.profiles
  FOR SELECT TO public
  USING (
    (SELECT auth.uid()) = id
    OR (slug IS NOT NULL AND slug <> '')
  );
CREATE POLICY owner_insert_profiles ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY owner_update_profiles ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY owner_delete_profiles ON public.profiles
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = id);
