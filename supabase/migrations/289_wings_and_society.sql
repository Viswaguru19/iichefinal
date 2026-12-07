-- Joint AIChE & IIChE wings. Old committees stay in the database so past events keep their link.
ALTER TABLE public.committees
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

UPDATE public.committees
SET active = false,
    updated_at = now()
WHERE type = 'regular'
  AND name IN (
    'Alumni and Industry Connect Committee',
    'Editorial Committee',
    'Graphics Committee',
    'PR Committee',
    'Program Committee',
    'Publicity Committee',
    'Social and Environmental Committee',
    'Technical Committee'
  );

INSERT INTO public.committees (name, description, type, active)
SELECT v.name, v.description, 'regular'::committee_type, true
FROM (VALUES
  ('Multimedia and Content Creation Wing', 'Posters, photos, video, and creative content'),
  ('Public Relations and Human Resources Wing', 'Outreach, publicity, and people coordination'),
  ('Research and Development Wing', 'Technical work and research'),
  ('Event and Logistics Wing', 'Event planning and logistics'),
  ('K-12 and Industrial Relations Wing', 'School outreach and industry relations'),
  ('Documentation and Communications Wing', 'Reports, minutes, and communications'),
  ('Web Development Wing', 'Portal and digital platforms'),
  ('Liaison', 'Coordination across the chapter and with external contacts')
) AS v(name, description)
WHERE NOT EXISTS (
  SELECT 1 FROM public.committees c WHERE c.name = v.name
);

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS society text NOT NULL DEFAULT 'iiche';

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_society_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_society_check CHECK (society IN ('aiche', 'iiche'));
