BEGIN;

-- Los registros existentes representan eventos históricos ya procesados.
ALTER TABLE public.payment_events
  ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'processed',
  ADD COLUMN IF NOT EXISTS processing_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

UPDATE public.payment_events
SET completed_at = COALESCE(completed_at, processed_at)
WHERE processing_status = 'processed'
  AND completed_at IS NULL;

-- processed_at no debe aparentar que un evento sigue processing ya fue completado.
-- Los registros históricos conservan su timestamp; los nuevos lo reciben al finalizar.
ALTER TABLE public.payment_events
  ALTER COLUMN processed_at DROP NOT NULL,
  ALTER COLUMN processed_at DROP DEFAULT;

ALTER TABLE public.payment_events
  ALTER COLUMN processing_status SET DEFAULT 'processing';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.payment_events'::regclass
      AND conname = 'payment_events_processing_status_check'
  ) THEN
    ALTER TABLE public.payment_events
      ADD CONSTRAINT payment_events_processing_status_check
      CHECK (processing_status IN ('processing', 'processed', 'failed'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_payment_events_processing_lease
  ON public.payment_events (processing_status, processing_started_at);

COMMIT;
