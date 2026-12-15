-- Any form can charge a fee via settings.fee_inr (rupees). Event registration forms still prefer
-- the linked event's registration_fee when that parses to a positive amount.

CREATE OR REPLACE FUNCTION public.form_fee_paise(p_form_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    NULLIF((
      SELECT round(substring(e.registration_fee FROM '[0-9]+(?:\.[0-9]+)?')::numeric * 100)::integer
      FROM public.forms f
      JOIN public.events e ON e.id = f.event_id
      WHERE f.id = p_form_id
        AND f.form_type = 'event_registration'
        AND e.registration_fee IS NOT NULL
        AND substring(e.registration_fee FROM '[0-9]+(?:\.[0-9]+)?') IS NOT NULL
    ), 0),
    NULLIF((
      SELECT CASE
        WHEN COALESCE(f.settings->>'fee_inr', '') ~ '^[0-9]+([.][0-9]+)?$'
          THEN round((f.settings->>'fee_inr')::numeric * 100)::integer
        ELSE 0
      END
      FROM public.forms f
      WHERE f.id = p_form_id
    ), 0),
    0
  );
$$;

GRANT EXECUTE ON FUNCTION public.form_fee_paise(uuid) TO anon, authenticated;
