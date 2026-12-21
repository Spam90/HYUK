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
