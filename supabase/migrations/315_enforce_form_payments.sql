-- Apply together with the portal deploy that adds the Razorpay step to forms.
-- Live registrations on a paid form must carry a verified payment that no other response has used.
CREATE OR REPLACE FUNCTION public.form_responses_require_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment uuid;
BEGIN
  IF COALESCE(NEW.is_test, false) OR public.form_fee_paise(NEW.form_id) <= 0 THEN
    RETURN NEW;
  END IF;

  BEGIN
    v_payment := (NEW.responses -> '__payment' ->> 'id')::uuid;
  EXCEPTION WHEN others THEN
    v_payment := NULL;
  END;

  IF v_payment IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.form_payments p
    WHERE p.id = v_payment
      AND p.form_id = NEW.form_id
      AND p.status = 'paid'
      AND p.form_response_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Please pay the registration fee to submit this form';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.form_responses_claim_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment uuid;
BEGIN
  IF COALESCE(NEW.is_test, false) OR public.form_fee_paise(NEW.form_id) <= 0 THEN
    RETURN NEW;
  END IF;
  v_payment := (NEW.responses -> '__payment' ->> 'id')::uuid;
  UPDATE public.form_payments
  SET form_response_id = NEW.id
  WHERE id = v_payment AND form_response_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This payment has already been used for a registration';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS form_responses_require_payment ON public.form_responses;
CREATE TRIGGER form_responses_require_payment
  BEFORE INSERT ON public.form_responses
  FOR EACH ROW EXECUTE FUNCTION public.form_responses_require_payment();

DROP TRIGGER IF EXISTS form_responses_claim_payment ON public.form_responses;
CREATE TRIGGER form_responses_claim_payment
  AFTER INSERT ON public.form_responses
  FOR EACH ROW EXECUTE FUNCTION public.form_responses_claim_payment();
