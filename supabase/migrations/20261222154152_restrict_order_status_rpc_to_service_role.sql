-- The admin API authenticates the owner and checks tenant ownership before
-- using the service client. Direct browser execution is no longer needed.
REVOKE ALL ON FUNCTION public.set_order_status(
  uuid, text, text, text, text
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.set_order_status(
  uuid, text, text, text, text
) TO service_role;
