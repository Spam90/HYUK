-- Public writes are handled by validated server routes using service_role.
-- Remove direct anon/PUBLIC inserts to prevent bypassing API validation and rate limits.
DROP POLICY IF EXISTS public_insert_orders ON public.orders;
DROP POLICY IF EXISTS public_insert_analytics_events ON public.analytics_events;
