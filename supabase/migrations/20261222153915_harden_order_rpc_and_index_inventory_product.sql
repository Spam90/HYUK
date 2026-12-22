-- Public checkout must use the rate-limited server route and service_role.
-- Browser clients must not be able to bypass validation or rate limiting.
REVOKE ALL ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.create_order_with_items(
  uuid, jsonb, text, text, text, text, text, text, text, text, text, text, text
) TO service_role;

-- Support the FK lookup and joins from inventory movements to products.
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product_id
  ON public.inventory_movements (product_id);
