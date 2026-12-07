-- Hiring managers can change the interview rubric from the hiring board.

ALTER TABLE public.hiring_settings
  ADD COLUMN IF NOT EXISTS rubric jsonb;

UPDATE public.hiring_settings
SET rubric = '[
  {"key":"communication","label":"Communication","max":10},
  {"key":"leadership","label":"Leadership","max":10},
  {"key":"wing_fit","label":"Fit for the wing","max":10},
  {"key":"commitment","label":"Commitment","max":10},
  {"key":"problem_solving","label":"Problem solving","max":10}
]'::jsonb
WHERE rubric IS NULL;
