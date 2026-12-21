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
