-- Public screens line their live match clock up with the database clock through this function.
-- (The clock, lineup confirmation and penalty design itself is in 319_kickoff_phase3_timer_referee.sql.)
CREATE OR REPLACE FUNCTION public.kickoff_server_time()
RETURNS timestamptz
LANGUAGE sql
STABLE
AS $$ SELECT now(); $$;

GRANT EXECUTE ON FUNCTION public.kickoff_server_time() TO anon, authenticated;
