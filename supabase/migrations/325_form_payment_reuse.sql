-- A captured payment can be attached to the form on a later submit, so a person
-- whose bank already paid is not charged again when the portal failed to save it.

ALTER TABLE public.form_payments
  ADD COLUMN IF NOT EXISTS payer_email text;

CREATE OR REPLACE FUNCTION public.open_form_payment(p_form_id uuid, p_email text)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(coalesce(p_email, '')));
  v_id uuid;
  v_payment text;
  v_count integer;
BEGIN
  IF v_email <> '' THEN
    SELECT p.id, p.razorpay_payment_id
      INTO v_id, v_payment
    FROM public.form_payments p
    WHERE p.form_id = p_form_id
      AND p.status = 'paid'
      AND p.form_response_id IS NULL
      AND p.paid_at > now() - interval '3 days'
      AND lower(coalesce(p.payer_email, '')) = v_email
    ORDER BY p.paid_at DESC
    LIMIT 1;
  END IF;

  IF v_id IS NULL THEN
    SELECT count(*) INTO v_count
    FROM public.form_payments p
    WHERE p.form_id = p_form_id
      AND p.status = 'paid'
      AND p.form_response_id IS NULL
      AND p.paid_at > now() - interval '6 hours';
    IF v_count = 1 THEN
      SELECT p.id, p.razorpay_payment_id
        INTO v_id, v_payment
      FROM public.form_payments p
      WHERE p.form_id = p_form_id
        AND p.status = 'paid'
        AND p.form_response_id IS NULL
        AND p.paid_at > now() - interval '6 hours'
      LIMIT 1;
    END IF;
  END IF;

  IF v_id IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN json_build_object('payment_record_id', v_id, 'payment_id', v_payment);
END;
$$;

REVOKE ALL ON FUNCTION public.open_form_payment(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_form_payment(uuid, text) TO anon, authenticated;
