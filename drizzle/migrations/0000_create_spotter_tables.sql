CREATE TABLE public.workouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  exercise_name text NOT NULL,
  sets int NOT NULL,
  reps int NOT NULL,
  weight_kg numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workouts_user_created_idx ON public.workouts (user_id, created_at DESC);

CREATE TABLE public.meals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  meal_name text NOT NULL,
  protein_grams int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX meals_user_created_idx ON public.meals (user_id, created_at DESC);

CREATE TABLE public.user_settings (
  user_id uuid PRIMARY KEY DEFAULT auth.uid(),
  daily_protein_goal int NOT NULL DEFAULT 120
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.workouts, public.meals, public.user_settings TO authenticated;

ALTER TABLE public.workouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own workouts select" ON public.workouts FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "own workouts insert" ON public.workouts FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own workouts update" ON public.workouts FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own workouts delete" ON public.workouts FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

CREATE POLICY "own meals select" ON public.meals FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "own meals insert" ON public.meals FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own meals update" ON public.meals FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own meals delete" ON public.meals FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

CREATE POLICY "own settings select" ON public.user_settings FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "own settings insert" ON public.user_settings FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own settings update" ON public.user_settings FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own settings delete" ON public.user_settings FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);