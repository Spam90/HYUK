BEGIN;

-- Conserva el último Checkout de suscripción para reintentos seguros y CAS
-- entre pestañas. El identificador se actualiza al reemplazar una sesión
-- expirada o completada que ya no tenga una suscripción bloqueante.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stripe_subscription_checkout_session_id TEXT;

CREATE INDEX IF NOT EXISTS idx_profiles_subscription_checkout_session
  ON public.profiles (stripe_subscription_checkout_session_id)
  WHERE stripe_subscription_checkout_session_id IS NOT NULL;

COMMIT;
