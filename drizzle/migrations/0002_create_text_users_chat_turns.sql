CREATE TABLE public.text_users (
  phone_hash text PRIMARY KEY,
  user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN public.text_users.phone_hash IS 'HMAC-SHA256 of the phone number. Never store the raw phone number.';
COMMENT ON COLUMN public.text_users.user_id IS 'Id of the auth user (anonymous or email). Plain uuid, no foreign key.';
CREATE INDEX text_users_user_id_idx ON public.text_users (user_id);

CREATE TABLE public.chat_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  sender_hash text NOT NULL,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  body text NOT NULL CHECK (char_length(body) <= 500)
);
CREATE INDEX chat_turns_sender_created_idx ON public.chat_turns (sender_hash, created_at DESC);

CREATE FUNCTION public.redact_chat_turn_body()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.body := regexp_replace(NEW.body, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g');
  NEW.body := regexp_replace(NEW.body, '\+?\d[\d\s().-]{7,}\d', '[phone]', 'g');
  NEW.body := left(NEW.body, 500);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.redact_chat_turn_body() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER chat_turns_redact_body
BEFORE INSERT OR UPDATE OF body ON public.chat_turns
FOR EACH ROW EXECUTE FUNCTION public.redact_chat_turn_body();

REVOKE ALL ON public.text_users, public.chat_turns FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.text_users, public.chat_turns TO service_role;

ALTER TABLE public.text_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_turns ENABLE ROW LEVEL SECURITY;