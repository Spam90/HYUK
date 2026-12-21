-- ============================================================================
-- MIGRACIÓN 20240101000022 — VALIDACIÓN FINAL DEL CHECKOUT PÚBLICO
-- Corrige la lectura de opciones agrupadas y endurece datos del pedido.
-- No modifica pedidos existentes ni ejecuta cambios sobre la BD al preparar
-- este archivo: debe aplicarse mediante el proceso normal de migraciones.
-- ============================================================================

BEGIN;

-- --------------------------------------------------------------------------
-- 1) Recalcular precios y entrega desde la configuración real de la tienda.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.orders_price_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_items       jsonb;
  v_item        jsonb;
  v_i           int;
  v_num         numeric;
  v_qty         int;
  v_pid         text;
  v_prod        public.products%ROWTYPE;
  v_unit        numeric;
  v_subtotal    numeric := 0;
  v_opts        jsonb;
  v_group       jsonb;
  v_values      jsonb;
  v_option      jsonb;
  v_chosen      jsonb;
  v_selected    jsonb;
  v_delta       numeric;
  v_label       text;
  v_coupon      record;
  v_discount    numeric := 0;
  v_zones       jsonb;
  v_zone        jsonb;
  v_fee         numeric := 0;
  v_fee_text    text;
  v_method      text;
  v_total       numeric;
BEGIN
  -- Datos de contacto: límites también para inserciones que no pasen por RPC.
  NEW.customer_name := NULLIF(btrim(NEW.customer_name), '');
  IF NEW.customer_name IS NULL OR char_length(NEW.customer_name) > 120
     OR char_length(COALESCE(NEW.customer_phone, '')) > 32
     OR char_length(COALESCE(NEW.delivery_address, '')) > 500
     OR char_length(COALESCE(NEW.delivery_method, '')) > 80
     OR char_length(COALESCE(NEW.delivery_zone, '')) > 120
     OR char_length(COALESCE(NEW.payment_method, '')) > 80
     OR char_length(COALESCE(NEW.notes, '')) > 1000
     OR char_length(COALESCE(NEW.coupon_code, '')) > 64 THEN
    RAISE EXCEPTION 'order_customer_input_invalid';
  END IF;

  -- ---------- items: array válido y acotado ----------
  IF jsonb_typeof(COALESCE(NEW.items, 'null'::jsonb)) <> 'array' THEN
    RAISE EXCEPTION 'order_items_invalid';
  END IF;
  v_items := NEW.items;
  IF jsonb_array_length(v_items) = 0 THEN
    RAISE EXCEPTION 'order_items_empty';
  END IF;
  IF jsonb_array_length(v_items) > 50 THEN
    RAISE EXCEPTION 'order_items_too_many';
  END IF;

  FOR v_i IN 0 .. jsonb_array_length(v_items) - 1 LOOP
    v_item := v_items -> v_i;
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'order_items_invalid';
    END IF;

    -- ---------- cantidad: entero positivo entre 1 y 99 ----------
    IF COALESCE(v_item ->> 'quantity', '') !~ '^[0-9]{1,2}$' THEN
      RAISE EXCEPTION 'order_quantity_invalid';
    END IF;
    v_num := (v_item ->> 'quantity')::numeric;
    IF v_num < 1 OR v_num > 99 THEN
      RAISE EXCEPTION 'order_quantity_invalid';
    END IF;
    v_qty := v_num::int;

    -- ---------- producto: existe, disponible y pertenece a la tienda ----------
    v_pid := v_item ->> 'id';
    IF v_pid IS NULL OR char_length(v_pid) > 64 THEN
      RAISE EXCEPTION 'order_product_missing';
    END IF;
    SELECT * INTO v_prod
      FROM public.products
     WHERE id::text = v_pid AND store_id = NEW.store_id;
    IF NOT FOUND OR v_prod.is_available = false THEN
      RAISE EXCEPTION 'order_product_invalid %', v_pid;
    END IF;

    -- ---------- precio base y oferta vigente ----------
    v_unit := v_prod.price;
    IF v_prod.flash_sale_price IS NOT NULL AND v_prod.flash_sale_price > 0
       AND v_prod.flash_sale_end IS NOT NULL AND v_prod.flash_sale_end > now() THEN
      v_unit := v_prod.flash_sale_price;
    END IF;

    -- ---------- opciones: recorrer CADA grupo y su values/choices ----------
    v_opts := CASE WHEN jsonb_typeof(v_prod.options) = 'array'
                   THEN v_prod.options ELSE '[]'::jsonb END;
    v_selected := COALESCE(v_item -> 'selectedOptions', '[]'::jsonb);
    IF jsonb_typeof(v_selected) <> 'array' THEN
      RAISE EXCEPTION 'order_option_invalid';
    END IF;
    IF jsonb_array_length(v_selected) > 20 THEN
      RAISE EXCEPTION 'order_option_invalid';
    END IF;

    FOR v_chosen IN
      SELECT value FROM jsonb_array_elements(v_selected) AS selected(value)
    LOOP
      IF jsonb_typeof(v_chosen) <> 'object' THEN
        RAISE EXCEPTION 'order_option_invalid';
      END IF;
      v_label := NULLIF(btrim(v_chosen ->> 'label'), '');
      IF v_label IS NULL OR char_length(v_label) > 100 THEN
        RAISE EXCEPTION 'order_option_invalid';
      END IF;

      v_delta := NULL;
      FOR v_group IN
        SELECT value FROM jsonb_array_elements(v_opts) AS groups(value)
      LOOP
        v_values := CASE
          WHEN jsonb_typeof(v_group -> 'values') = 'array' THEN v_group -> 'values'
          WHEN jsonb_typeof(v_group -> 'choices') = 'array' THEN v_group -> 'choices'
          WHEN v_group ? 'label' THEN jsonb_build_array(v_group)
          ELSE '[]'::jsonb
        END;

        FOR v_option IN
          SELECT value FROM jsonb_array_elements(v_values) AS choices(value)
        LOOP
          IF v_option ->> 'label' = v_label THEN
            IF COALESCE(v_option ->> 'priceDelta', '0')
                 !~ '^-?[0-9]{1,8}([.][0-9]{1,2})?$' THEN
              RAISE EXCEPTION 'order_option_invalid';
            END IF;
            v_delta := COALESCE((v_option ->> 'priceDelta')::numeric, 0);
            EXIT;
          END IF;
        END LOOP;
        EXIT WHEN v_delta IS NOT NULL;
      END LOOP;

      IF v_delta IS NULL THEN
        RAISE EXCEPTION 'order_option_invalid %', v_label;
      END IF;
      v_unit := v_unit + v_delta;
    END LOOP;

    IF v_unit < 0 THEN
      RAISE EXCEPTION 'order_option_invalid';
    END IF;
    v_subtotal := v_subtotal + round(v_unit * v_qty, 2);
  END LOOP;

  -- ---------- cupón: uso atómico y descuento calculado en BD ----------
  IF NEW.coupon_code IS NOT NULL AND btrim(NEW.coupon_code) <> '' THEN
    UPDATE public.coupons
       SET used_count = used_count + 1, updated_at = now()
     WHERE store_id = NEW.store_id
       AND code = upper(btrim(NEW.coupon_code))
       AND is_active = true
       AND (expires_at IS NULL OR expires_at > now())
       AND (max_uses = 0 OR used_count < max_uses)
    RETURNING discount_type, discount_value, min_purchase INTO v_coupon;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order_coupon_invalid';
    END IF;
    IF COALESCE(v_coupon.min_purchase, 0) < 0
       OR v_coupon.discount_value < 0 THEN
      RAISE EXCEPTION 'order_coupon_invalid';
    END IF;
    IF v_subtotal < COALESCE(v_coupon.min_purchase, 0) THEN
      RAISE EXCEPTION 'order_coupon_min_purchase';
    END IF;
    IF v_coupon.discount_type = 'percent' THEN
      IF v_coupon.discount_value > 100 THEN
        RAISE EXCEPTION 'order_coupon_invalid';
      END IF;
      v_discount := round(v_subtotal * v_coupon.discount_value / 100.0, 2);
    ELSIF v_coupon.discount_type = 'fixed' THEN
      v_discount := least(v_coupon.discount_value, v_subtotal);
    ELSE
      RAISE EXCEPTION 'order_coupon_invalid';
    END IF;
  END IF;

  -- ---------- delivery: reconocer variantes con y sin tilde ----------
  v_method := translate(lower(btrim(COALESCE(NEW.delivery_method, ''))),
                        'áéíóúü', 'aeiouu');
  IF v_method LIKE '%domicilio%'
     OR v_method LIKE '%delivery%'
     OR v_method LIKE '%envio%' THEN
    SELECT jsonb_extract_path(settings, 'theme', 'deliveryZones')
      INTO v_zones
      FROM public.profiles
     WHERE id = NEW.store_id;

    IF v_zones IS NULL OR jsonb_typeof(v_zones) <> 'array' THEN
      RAISE EXCEPTION 'order_delivery_zone_invalid';
    END IF;
    IF jsonb_array_length(v_zones) = 0 THEN
      RAISE EXCEPTION 'order_delivery_zone_invalid';
    END IF;

    v_zone := NULL;
    IF NEW.delivery_zone IS NOT NULL AND btrim(NEW.delivery_zone) <> '' THEN
      SELECT value INTO v_zone
        FROM jsonb_array_elements(v_zones) AS zones(value)
       WHERE lower(btrim(COALESCE(value ->> 'label', ''))) =
             lower(btrim(NEW.delivery_zone))
       LIMIT 1;
    END IF;
    IF v_zone IS NULL THEN
      RAISE EXCEPTION 'order_delivery_zone_invalid';
    END IF;

    v_fee_text := COALESCE(v_zone ->> 'fee', v_zone ->> 'price');
    IF COALESCE(v_fee_text, '') !~ '^[0-9]{1,7}([.][0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'order_delivery_fee_invalid';
    END IF;
    v_fee := v_fee_text::numeric;
    IF v_fee > 1000000 THEN
      RAISE EXCEPTION 'order_delivery_fee_invalid';
    END IF;
  ELSE
    -- El navegador no puede añadir una zona o tarifa a retiro/recogida.
    NEW.delivery_zone := NULL;
    v_fee := 0;
  END IF;

  -- ---------- total final: la BD sobrescribe cualquier total del cliente ----------
  v_total := round(GREATEST(v_subtotal - v_discount, 0) + v_fee, 2);
  NEW.discount_amount := v_discount;
  NEW.delivery_fee := v_fee;
  NEW.total_amount := v_total;
  NEW.total := v_total;
  RETURN NEW;
END;
$$;

-- Recalcula las líneas históricas con el mismo esquema de opciones que valida
-- orders_price_integrity. No concede EXECUTE a roles cliente.
CREATE OR REPLACE FUNCTION public._sync_order_items(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order   RECORD;
  v_item    jsonb;
  v_prod    public.products%ROWTYPE;
  v_qty     int;
  v_unit    numeric;
  v_total   numeric;
  v_name    text;
  v_sku     jsonb;
  v_delta   numeric;
  v_grp     jsonb;
  v_chosen  jsonb;
  v_sel     jsonb;
  v_opts    jsonb;
  v_values  jsonb;
  v_option  jsonb;
  v_label   text;
  v_sku_row record;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_not_found';
  END IF;

  IF auth.uid() IS NOT NULL AND auth.uid() <> v_order.store_id THEN
    RAISE EXCEPTION 'order_not_yours';
  END IF;

  DELETE FROM public.order_items WHERE order_id = p_order_id;
  IF v_order.items IS NULL OR jsonb_typeof(v_order.items) <> 'array' THEN
    RETURN;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items) AS items(value) LOOP
    SELECT * INTO v_prod
      FROM public.products
     WHERE id::text = v_item ->> 'id' AND store_id = v_order.store_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'order_product_invalid';
    END IF;

    v_qty := (v_item ->> 'quantity')::int;
    v_unit := COALESCE(v_prod.price, 0);
    IF v_prod.flash_sale_price IS NOT NULL AND v_prod.flash_sale_price > 0
       AND v_prod.flash_sale_end IS NOT NULL AND v_prod.flash_sale_end > now() THEN
      v_unit := v_prod.flash_sale_price;
    END IF;

    v_opts := CASE WHEN jsonb_typeof(v_prod.options) = 'array'
                   THEN v_prod.options ELSE '[]'::jsonb END;
    v_sel := COALESCE(v_item -> 'selectedOptions', '[]'::jsonb);

    FOR v_chosen IN
      SELECT value FROM jsonb_array_elements(v_sel) AS selected(value)
    LOOP
      v_label := btrim(v_chosen ->> 'label');
      v_delta := NULL;

      FOR v_grp IN
        SELECT value FROM jsonb_array_elements(v_opts) AS groups(value)
      LOOP
        v_values := CASE
          WHEN jsonb_typeof(v_grp -> 'values') = 'array' THEN v_grp -> 'values'
          WHEN jsonb_typeof(v_grp -> 'choices') = 'array' THEN v_grp -> 'choices'
          WHEN v_grp ? 'label' THEN jsonb_build_array(v_grp)
          ELSE '[]'::jsonb
        END;

        FOR v_option IN
          SELECT value FROM jsonb_array_elements(v_values) AS choices(value)
        LOOP
          IF v_option ->> 'label' = v_label THEN
            v_delta := COALESCE((v_option ->> 'priceDelta')::numeric, 0);
            EXIT;
          END IF;
        END LOOP;
        EXIT WHEN v_delta IS NOT NULL;
      END LOOP;

      IF v_delta IS NULL THEN
        RAISE EXCEPTION 'order_option_invalid';
      END IF;
      v_unit := v_unit + v_delta;
    END LOOP;

    v_unit := round(v_unit, 2);
    v_total := round(v_unit * v_qty, 2);
    v_name := COALESCE(v_prod.name, 'Producto');

    v_sku := NULL;
    IF v_item ->> 'skuId' IS NOT NULL OR v_item ->> 'sku' IS NOT NULL THEN
      IF v_item ->> 'skuId' IS NOT NULL THEN
        SELECT * INTO v_sku_row
          FROM public.product_skus
         WHERE id::text = v_item ->> 'skuId'
           AND product_id = v_prod.id
           AND active = true;
      ELSE
        SELECT * INTO v_sku_row
          FROM public.product_skus
         WHERE product_id = v_prod.id
           AND sku = v_item ->> 'sku'
           AND active = true
         LIMIT 1;
      END IF;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'invalid_sku';
      END IF;
      v_sku := jsonb_build_object('id', v_sku_row.id, 'sku', v_sku_row.sku);
    END IF;

    INSERT INTO public.order_items
      (order_id, product_id, product_name, product_name_snapshot,
       quantity, unit_price, unit_price_snapshot, total_price,
       options, options_snapshot, sku_snapshot)
    VALUES
      (p_order_id, v_prod.id, v_name, v_name,
       v_qty, v_unit, v_unit, v_total,
       v_sel, v_sel, v_sku);
  END LOOP;
END;
$$;

-- --------------------------------------------------------------------------
-- 2) RPC pública: límites de tamaño y validación de todos los textos.
-- Mantiene la firma y permisos usados por el catálogo actual.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order_with_items(
  p_store_id uuid,
  p_items jsonb,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_delivery_address text DEFAULT NULL,
  p_delivery_method text DEFAULT NULL,
  p_delivery_zone text DEFAULT NULL,
  p_payment_method text DEFAULT NULL,
  p_payment_provider text DEFAULT 'supabase',
  p_currency text DEFAULT 'DOP',
  p_notes text DEFAULT NULL,
  p_coupon_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_customer_name text;
  v_customer_phone text;
  v_delivery_address text;
  v_delivery_method text;
  v_delivery_zone text;
  v_payment_method text;
  v_payment_provider text;
  v_currency text;
  v_notes text;
  v_coupon_code text;
BEGIN
  IF p_store_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'store_required', 'status', 400);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_store_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'store_not_found', 'status', 404);
  END IF;
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_store_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'store_not_yours', 'status', 403);
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_items_invalid', 'status', 400);
  END IF;
  IF jsonb_array_length(p_items) = 0 OR jsonb_array_length(p_items) > 50
     OR octet_length(p_items::text) > 65536 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_items_invalid', 'status', 400);
  END IF;

  -- Campos normalizados; límites expresados en caracteres, no bytes.
  v_customer_name := COALESCE(NULLIF(btrim(p_customer_name), ''), 'Cliente');
  v_customer_phone := NULLIF(btrim(p_customer_phone), '');
  v_delivery_address := NULLIF(btrim(p_delivery_address), '');
  v_delivery_method := NULLIF(btrim(p_delivery_method), '');
  v_delivery_zone := NULLIF(btrim(p_delivery_zone), '');
  v_payment_method := NULLIF(btrim(p_payment_method), '');
  v_payment_provider := COALESCE(NULLIF(btrim(p_payment_provider), ''), 'supabase');
  v_currency := upper(COALESCE(NULLIF(btrim(p_currency), ''), 'DOP'));
  v_notes := COALESCE(p_notes, '');
  v_coupon_code := NULLIF(btrim(p_coupon_code), '');

  IF char_length(v_customer_name) > 120
     OR char_length(COALESCE(v_customer_phone, '')) > 32
     OR char_length(COALESCE(v_delivery_address, '')) > 500
     OR char_length(COALESCE(v_delivery_method, '')) > 80
     OR char_length(COALESCE(v_delivery_zone, '')) > 120
     OR char_length(COALESCE(v_payment_method, '')) > 80
     OR char_length(v_payment_provider) > 32
     OR v_currency !~ '^[A-Z]{3}$'
     OR char_length(v_notes) > 1000
     OR char_length(COALESCE(v_coupon_code, '')) > 64 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'order_customer_input_invalid', 'status', 400);
  END IF;

  INSERT INTO public.orders
    (store_id, customer_name, customer_phone, delivery_address,
     delivery_method, delivery_zone, payment_method, payment_provider,
     currency, items, notes, coupon_code, status, payment_status)
  VALUES
    (p_store_id, v_customer_name, v_customer_phone, v_delivery_address,
     v_delivery_method, v_delivery_zone, v_payment_method,
     v_payment_provider, v_currency, p_items, v_notes, v_coupon_code,
     'pending', 'pending')
  RETURNING * INTO v_order;

  PERFORM public._sync_order_items(v_order.id);

  RETURN jsonb_build_object('ok', true, 'order', to_jsonb(v_order));
EXCEPTION
  WHEN OTHERS THEN
    IF    SQLERRM LIKE 'order_quantity_invalid%' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_quantity_invalid', 'status', 400);
    ELSIF SQLERRM LIKE 'order_product_invalid%' OR SQLERRM LIKE 'order_product_missing%' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_product_invalid', 'status', 400);
    ELSIF SQLERRM LIKE 'order_option_invalid%' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_option_invalid', 'status', 400);
    ELSIF SQLERRM = 'order_customer_input_invalid' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_customer_input_invalid', 'status', 400);
    ELSIF SQLERRM LIKE 'order_delivery%' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_delivery_zone_invalid', 'status', 400);
    ELSIF SQLERRM = 'order_coupon_min_purchase' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_coupon_min_purchase', 'status', 409);
    ELSIF SQLERRM = 'order_coupon_invalid' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_coupon_invalid', 'status', 409);
    ELSIF SQLERRM = 'invalid_sku' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'invalid_sku', 'status', 400);
    ELSIF SQLERRM LIKE 'order_insufficient_stock%' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'order_insufficient_stock', 'status', 409);
    ELSE
      RETURN jsonb_build_object('ok', false, 'error', 'internal_error', 'status', 500);
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text
) TO anon, authenticated;

COMMIT;
