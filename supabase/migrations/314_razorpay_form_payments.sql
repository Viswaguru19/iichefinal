-- Razorpay payments for event registration forms whose event has a registration fee.
-- The Razorpay key secret also lives in Vault as 'razorpay_key_secret' (set it outside migrations):
--   SELECT vault.create_secret('<key secret>', 'razorpay_key_secret');
--   SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name = 'razorpay_key_secret'), '<new secret>');

CREATE TABLE IF NOT EXISTS public.form_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.forms(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.events(id) ON DELETE SET NULL,
  razorpay_order_id text NOT NULL UNIQUE,
  razorpay_payment_id text NOT NULL UNIQUE,
  amount_paise integer NOT NULL CHECK (amount_paise >= 100),
  currency text NOT NULL DEFAULT 'INR',
  status text NOT NULL DEFAULT 'paid',
  form_response_id uuid UNIQUE REFERENCES public.form_responses(id) ON DELETE SET NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS form_payments_form_id_idx ON public.form_payments (form_id);

ALTER TABLE public.form_payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS form_payments_select_viewers ON public.form_payments;
CREATE POLICY form_payments_select_viewers ON public.form_payments
  FOR SELECT TO authenticated
  USING (public.can_view_form_response_row(form_id, NULL));

-- Fee in paise for a registration form, read from the linked event's free-text fee ("100", "₹630 per team").
CREATE OR REPLACE FUNCTION public.form_fee_paise(p_form_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT round(substring(e.registration_fee FROM '[0-9]+(?:\.[0-9]+)?')::numeric * 100)::integer
    FROM public.forms f
    JOIN public.events e ON e.id = f.event_id
    WHERE f.id = p_form_id
      AND f.form_type = 'event_registration'
  ), 0);
$$;

GRANT EXECUTE ON FUNCTION public.form_fee_paise(uuid) TO anon, authenticated;

-- Called by /api/verify-payment after it checks Razorpay's signature and the order.
-- p_attestation = hex HMAC-SHA256("form_id|order_id|payment_id|amount_paise", key secret), so only the server can record a payment.
CREATE OR REPLACE FUNCTION public.record_form_payment(
  p_form_id uuid,
  p_order_id text,
  p_payment_id text,
  p_amount_paise integer,
  p_attestation text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret text;
  v_expected text;
  v_fee integer;
  v_id uuid;
BEGIN
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'razorpay_key_secret'
  LIMIT 1;
  IF v_secret IS NULL THEN
    RAISE EXCEPTION 'Online payment is not configured';
  END IF;

  v_expected := encode(
    extensions.hmac(p_form_id::text || '|' || p_order_id || '|' || p_payment_id || '|' || p_amount_paise::text, v_secret, 'sha256'),
    'hex'
  );
  IF p_attestation IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'Payment could not be verified';
  END IF;

  v_fee := public.form_fee_paise(p_form_id);
  IF v_fee <= 0 OR p_amount_paise < v_fee THEN
    RAISE EXCEPTION 'Payment amount does not match the registration fee';
  END IF;

  INSERT INTO public.form_payments (form_id, event_id, razorpay_order_id, razorpay_payment_id, amount_paise)
  SELECT p_form_id, f.event_id, p_order_id, p_payment_id, p_amount_paise
  FROM public.forms f
  WHERE f.id = p_form_id
  ON CONFLICT (razorpay_payment_id) DO NOTHING;

  SELECT id INTO v_id
  FROM public.form_payments
  WHERE razorpay_payment_id = p_payment_id AND form_id = p_form_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Payment could not be verified';
  END IF;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.record_form_payment(uuid, text, text, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_form_payment(uuid, text, text, integer, text) TO anon, authenticated;
