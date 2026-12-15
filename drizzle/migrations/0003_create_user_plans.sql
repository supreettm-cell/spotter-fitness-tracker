CREATE TABLE public.user_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  days jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(days) = 'array'),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX user_plans_one_active_idx ON public.user_plans (user_id) WHERE is_active;
CREATE INDEX user_plans_user_created_idx ON public.user_plans (user_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_plans TO authenticated;
GRANT ALL ON public.user_plans TO service_role;

ALTER TABLE public.user_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own plans select" ON public.user_plans FOR SELECT TO authenticated
  USING ((select auth.uid()) = user_id);
CREATE POLICY "own plans insert" ON public.user_plans FOR INSERT TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own plans update" ON public.user_plans FOR UPDATE TO authenticated
  USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "own plans delete" ON public.user_plans FOR DELETE TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE FUNCTION public.user_plans_before_write() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at = now();
  END IF;
  IF NEW.is_active THEN
    UPDATE public.user_plans SET is_active = false
    WHERE user_id = NEW.user_id AND is_active AND id <> NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER user_plans_before_write BEFORE INSERT OR UPDATE ON public.user_plans
FOR EACH ROW EXECUTE FUNCTION public.user_plans_before_write();