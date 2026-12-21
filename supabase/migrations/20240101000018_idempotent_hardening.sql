-- ============================================================================
-- MIGRACIÓN 20240101000018 — ENDURECIMIENTO DE SEGURIDAD
-- ============================================================================
-- Finaliza el modelo de acceso para orders/order_items:
-- solo SELECT del propietario; ninguna escritura directa desde clientes;
-- checkout público por create_order_with_items SECURITY DEFINER;
-- transiciones por set_order_status; helpers internos no invocables por clientes.
-- El customer upsert ocurre dentro del INSERT del pedido, no por RPC pública.
-- No modifica ni elimina filas existentes. Idempotente.

BEGIN;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS "owners_modify_order_items" ON public.order_items;
DROP POLICY IF EXISTS "public_read_order_items" ON public.order_items;
DROP POLICY IF EXISTS "service_insert_order_items" ON public.order_items;
DROP POLICY IF EXISTS "service_update_order_items" ON public.order_items;
DROP POLICY IF EXISTS "owners_select_order_items" ON public.order_items;
DROP POLICY IF EXISTS "owner_read_order_items" ON public.order_items;
DROP POLICY IF EXISTS owner_read_order_items_v2 ON public.order_items;
DROP POLICY IF EXISTS owner_delete_order_items ON public.order_items;

CREATE POLICY owner_read_orders ON public.orders
  FOR SELECT USING (auth.uid() = store_id);

CREATE POLICY owner_read_order_items_v2 ON public.order_items
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_items.order_id
        AND o.store_id = auth.uid()
    )
  );

REVOKE ALL PRIVILEGES ON TABLE public.orders, public.order_items FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.orders, public.order_items FROM authenticated;
GRANT SELECT ON TABLE public.orders, public.order_items TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.orders, public.order_items TO service_role;

REVOKE EXECUTE ON FUNCTION public._sync_order_items(uuid)
  FROM PUBLIC, anon, authenticated;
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

REVOKE EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text
) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.set_order_status(uuid, text, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_order_status(uuid, text, text, text, text)
  TO authenticated, service_role;

COMMIT;
