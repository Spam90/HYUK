-- ============================================================================
-- REGRESIÓN MIGRACIÓN 22 — CHECKOUT PÚBLICO
-- Ejecutar SOLO después de aplicar 20240101000022 en una BD cuyo nombre
-- contenga el segmento "test" (por ejemplo, hyuk_test).
-- Antes de ejecutar, en la MISMA sesión SQL, establecer explícitamente:
--   SET hyuk.checkout_test_store_id = '<UUID de una tienda exclusiva de QA>';
-- El script rechaza otras bases y no selecciona perfiles arbitrariamente.
-- Usa BEGIN/ROLLBACK para revertir settings, cupones, pedidos y productos.
-- ============================================================================
BEGIN;

DO $preflight$
DECLARE
  v_store_id uuid := NULLIF(current_setting('hyuk.checkout_test_store_id', true), '')::uuid;
BEGIN
  IF current_database() !~ '(^|[_-])test([_-]|$)' THEN
    RAISE EXCEPTION 'checkout regression requires a dedicated test database; current database: %', current_database();
  END IF;
  IF v_store_id IS NULL THEN
    RAISE EXCEPTION 'set hyuk.checkout_test_store_id to an exclusive QA store UUID before running this script';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_store_id) THEN
    RAISE EXCEPTION 'configured checkout QA store does not exist in public.profiles';
  END IF;
END;
$preflight$;

CREATE TEMP TABLE checkout_validation_results (
  test_name text NOT NULL,
  outcome text NOT NULL
);

DO $test$
DECLARE
  v_store uuid;
  v_product uuid;
  v_order_id uuid;
  v_result jsonb;
  v_total numeric;
  v_unit numeric;
  v_coupon_uses int;
  v_zone jsonb := '[{"label":"Zona QA checkout","fee":80}]'::jsonb;
BEGIN
  v_store := current_setting('hyuk.checkout_test_store_id')::uuid;

  UPDATE public.profiles
     SET settings = jsonb_set(
       COALESCE(settings, '{}'::jsonb),
       '{theme}',
       COALESCE(settings -> 'theme', '{}'::jsonb)
         || jsonb_build_object('deliveryZones', v_zone),
       true
     )
   WHERE id = v_store;

  INSERT INTO public.products (store_id, name, price, options)
  VALUES (
    v_store,
    '__test_checkout_validation_22',
    100,
    jsonb_build_array(
      jsonb_build_object(
        'name', 'Tamaño',
        'values', jsonb_build_array(
          jsonb_build_object('label', 'Grande', 'priceDelta', 50)
        )
      ),
      jsonb_build_object(
        'name', 'Extras',
        'choices', jsonb_build_array(
          jsonb_build_object('label', 'Queso', 'priceDelta', 25)
        )
      ),
      jsonb_build_object('label', 'Aguacate', 'priceDelta', 10)
    )
  )
  RETURNING id INTO v_product;

  -- Grupos values + choices + opción legacy plana, y tarifa de envío real.
  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object(
      'id', v_product::text,
      'quantity', 1,
      'selectedOptions', jsonb_build_array(
        jsonb_build_object('label', 'Grande'),
        jsonb_build_object('label', 'Queso'),
        jsonb_build_object('label', 'Aguacate')
      )
    )),
    'Cliente QA', '8095550101', 'Dirección QA',
    'Envío a domicilio', 'Zona QA checkout',
    'Efectivo', 'supabase', 'DOP', 'Prueba de migración 22', NULL
  );

  IF v_result ->> 'ok' <> 'true' THEN
    INSERT INTO checkout_validation_results VALUES
      ('OPTIONS_AND_DELIVERY', 'FAIL — ' || COALESCE(v_result ->> 'error', 'sin código'));
  ELSE
    v_order_id := (v_result -> 'order' ->> 'id')::uuid;
    SELECT total_amount INTO v_total FROM public.orders WHERE id = v_order_id;
    SELECT unit_price_snapshot INTO v_unit
      FROM public.order_items WHERE order_id = v_order_id LIMIT 1;

    INSERT INTO checkout_validation_results VALUES (
      'OPTIONS_AND_DELIVERY',
      CASE WHEN v_total = 265 AND v_unit = 185
        THEN 'PASS — subtotal 185 + envío 80 = total 265'
        ELSE 'FAIL — total=' || COALESCE(v_total::text, 'NULL')
          || ', unit=' || COALESCE(v_unit::text, 'NULL')
      END
    );
  END IF;

  -- El método de retiro no puede conservar una zona ni una tarifa inyectadas.
  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object(
      'id', v_product::text,
      'quantity', 1,
      'selectedOptions', jsonb_build_array(jsonb_build_object('label', 'Grande'))
    )),
    'Cliente QA', NULL, NULL, 'Retiro en local', 'Zona QA checkout',
    NULL, 'supabase', 'DOP', NULL, NULL
  );

  IF v_result ->> 'ok' = 'true' THEN
    v_order_id := (v_result -> 'order' ->> 'id')::uuid;
    SELECT delivery_fee INTO v_total FROM public.orders WHERE id = v_order_id;
    INSERT INTO checkout_validation_results VALUES (
      'PICKUP_IGNORES_DELIVERY',
      CASE WHEN v_total = 0
        AND (SELECT delivery_zone IS NULL FROM public.orders WHERE id = v_order_id)
        THEN 'PASS — zona eliminada y tarifa cero'
        ELSE 'FAIL — zona o tarifa inesperada'
      END
    );
  ELSE
    INSERT INTO checkout_validation_results VALUES
      ('PICKUP_IGNORES_DELIVERY', 'FAIL — ' || COALESCE(v_result ->> 'error', 'sin código'));
  END IF;

  -- Un método a domicilio no puede crear pedido si la tienda no configuró zonas.
  UPDATE public.profiles
     SET settings = jsonb_set(
       COALESCE(settings, '{}'::jsonb),
       '{theme}',
       COALESCE(settings -> 'theme', '{}'::jsonb)
         || jsonb_build_object('deliveryZones', '[]'::jsonb),
       true
     )
   WHERE id = v_store;

  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object('id', v_product::text, 'quantity', 1)),
    'Cliente QA', NULL, 'Dirección QA', 'A domicilio', 'Zona QA checkout',
    NULL, 'supabase', 'DOP', NULL, NULL
  );
  INSERT INTO checkout_validation_results VALUES (
    'MISSING_DELIVERY_ZONE_CONFIG',
    CASE WHEN v_result ->> 'ok' = 'false'
           AND v_result ->> 'error' = 'order_delivery_zone_invalid'
      THEN 'PASS — checkout rechazado'
      ELSE 'FAIL — ' || COALESCE(v_result ->> 'error', 'pedido aceptado inesperadamente')
    END
  );

  -- Los textos largos se rechazan antes de insertar.
  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object('id', v_product::text, 'quantity', 1)),
    repeat('X', 121), NULL, NULL, 'Retiro en local', NULL,
    NULL, 'supabase', 'DOP', NULL, NULL
  );
  INSERT INTO checkout_validation_results VALUES (
    'CUSTOMER_NAME_LIMIT',
    CASE WHEN v_result ->> 'ok' = 'false'
           AND v_result ->> 'error' = 'order_customer_input_invalid'
      THEN 'PASS — nombre superior a 120 caracteres rechazado'
      ELSE 'FAIL — ' || COALESCE(v_result ->> 'error', 'pedido aceptado inesperadamente')
    END
  );

  -- La compra mínima se valida en BD y el intento fallido no consume el cupón.
  INSERT INTO public.coupons
    (store_id, code, discount_type, discount_value, min_purchase, is_active, max_uses, used_count)
  VALUES
    (v_store, 'MINQA22', 'percent', 10, 500, true, 0, 0)
  ON CONFLICT (store_id, code) DO UPDATE
    SET discount_type = 'percent', discount_value = 10, min_purchase = 500,
        is_active = true, max_uses = 0, used_count = 0;

  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object('id', v_product::text, 'quantity', 1)),
    'Cliente QA', NULL, NULL, 'Retiro en local', NULL,
    NULL, 'supabase', 'DOP', NULL, 'MINQA22'
  );
  SELECT used_count INTO v_coupon_uses
    FROM public.coupons WHERE store_id = v_store AND code = 'MINQA22';
  INSERT INTO checkout_validation_results VALUES (
    'COUPON_MINIMUM_PURCHASE',
    CASE WHEN v_result ->> 'ok' = 'false'
           AND v_result ->> 'error' = 'order_coupon_min_purchase'
           AND v_coupon_uses = 0
      THEN 'PASS — compra mínima rechazada y uso no consumido'
      ELSE 'FAIL — error=' || COALESCE(v_result ->> 'error', 'pedido aceptado')
        || ', used_count=' || COALESCE(v_coupon_uses::text, 'NULL')
    END
  );

  -- Una selección que no existe en el producto no debe pasar al snapshot.
  v_result := public.create_order_with_items(
    v_store,
    jsonb_build_array(jsonb_build_object(
      'id', v_product::text,
      'quantity', 1,
      'selectedOptions', jsonb_build_array(jsonb_build_object('label', 'Opción falsa'))
    )),
    'Cliente QA', NULL, NULL, 'Retiro en local', NULL,
    NULL, 'supabase', 'DOP', NULL, NULL
  );
  INSERT INTO checkout_validation_results VALUES (
    'UNKNOWN_OPTION',
    CASE WHEN v_result ->> 'ok' = 'false'
           AND v_result ->> 'error' = 'order_option_invalid'
      THEN 'PASS — opción desconocida rechazada'
      ELSE 'FAIL — ' || COALESCE(v_result ->> 'error', 'pedido aceptado inesperadamente')
    END
  );
END;
$test$;

SELECT test_name, outcome FROM checkout_validation_results ORDER BY test_name;

DO $assertions$
DECLARE
  v_failures integer;
BEGIN
  SELECT count(*) INTO v_failures
    FROM checkout_validation_results
   WHERE outcome LIKE 'FAIL%' OR outcome LIKE 'SKIP%';
  IF v_failures > 0 THEN
    RAISE EXCEPTION 'checkout regression failed: % assertion(s) failed or skipped', v_failures;
  END IF;
END;
$assertions$;

ROLLBACK;
