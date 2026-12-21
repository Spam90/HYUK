-- MIGRACION 21: las RPC internas de inventario solo se ejecutan desde funciones
-- SECURITY DEFINER del servidor (set_order_status) o service_role.
-- Los clientes deben usar set_order_status; no llamar estas RPC directamente.
BEGIN;
REVOKE ALL ON FUNCTION public.decrement_order_stock(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restore_order_stock(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.decrement_order_stock(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.restore_order_stock(uuid) TO service_role;
COMMIT;
