import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { z } from "zod";
import { ArrowLeft, Zap } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CenteredSpinner, Spinner } from "@/components/spinner";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Optional sign in — Spotter" },
      {
        name: "description",
        content: "Sign in or add an email account to your Spotter guest profile.",
      },
      { property: "og:title", content: "Optional sign in — Spotter" },
      {
        property: "og:description",
        content: "Sign in or add an email account to your Spotter guest profile.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const schema = z.object({
  email: z.string().trim().email("Enter a valid email").max(255),
  password: z.string().min(6, "Password must be at least 6 characters").max(72),
});

function AuthPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [guestUser, setGuestUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkEmail, setCheckEmail] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user && !data.user.is_anonymous) {
        void navigate({ to: "/log", replace: true });
        return;
      }
      setGuestUser(data.user);
      setChecking(false);
    });
  }, [navigate]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check your details");
      return;
    }
    setBusy(true);
    setUnconfirmedEmail(null);
    try {
      if (mode === "signup" && guestUser?.is_anonymous) {
        const { data: emailData, error: emailErr } = await supabase.auth.updateUser(
          { email: parsed.data.email },
          { emailRedirectTo: window.location.origin + "/log" },
        );
        if (emailErr) throw emailErr;

        if (emailData.user?.email_confirmed_at) {
          const { error: pwErr } = await supabase.auth.updateUser({
            password: parsed.data.password,
          });
          if (pwErr) throw pwErr;
          toast.success("Account created");
          await navigate({ to: "/log", replace: true });
        } else {
          setCheckEmail(true);
        }
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          ...parsed.data,
          options: { emailRedirectTo: window.location.origin + "/log" },
        });
        if (error) throw error;
        if (data.session) {
          toast.success("Account created");
          await navigate({ to: "/log", replace: true });
        } else {
          setCheckEmail(true);
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword(parsed.data);
        if (error) throw error;
        await navigate({ to: "/log", replace: true });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Something went wrong";
      if (/invalid login credentials/i.test(msg)) {
        toast.error("Wrong email or password");
      } else if (/email not confirmed/i.test(msg)) {
        setUnconfirmedEmail(parsed.data.email);
        toast.error("Confirm your email first");
      } else if (/at least 6/i.test(msg)) {
        toast.error("Use at least 6 characters");
      } else if (/weak.?password|easy to guess/i.test(msg)) {
        toast.error("Choose a stronger password");
      } else if (/already registered|already exists|user_already_exists/i.test(msg)) {
        if (!(mode === "signup" && guestUser?.is_anonymous)) {
          setMode("login");
        }
        toast.error("Account exists, log in instead");
      } else if (/rate limit|too many/i.test(msg)) {
        toast.error("Too many tries, wait a minute");
      } else {
        toast.error(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Zap className="size-5" />
          </span>
          <div>
            <p className="font-display text-xl font-bold">Spotter</p>
            <p className="text-sm text-muted-foreground">An account is optional.</p>
          </div>
        </div>
        <Button asChild variant="ghost" size="sm" className="gap-1">
          <Link to="/log">
            <ArrowLeft className="size-4" /> Back
          </Link>
        </Button>
      </div>

      {checking ? (
        <CenteredSpinner />
      ) : checkEmail ? (
        <div className="rounded-3xl bg-card p-6 text-center">
          <h1 className="text-2xl font-bold">Check your inbox 📬</h1>
          <p className="mt-2 text-muted-foreground">
            We sent a confirmation link to{" "}
            <span className="font-semibold text-foreground">{email}</span>.
            {guestUser?.is_anonymous
              ? " Confirm it to finish adding email sign-in to your guest profile."
              : " Tap it to start tracking."}
          </p>
          <Button asChild variant="ghost" className="mt-4">
            <Link to="/log">Back to the tracker</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4 rounded-3xl bg-card p-6">
          <div>
            <h1 className="text-2xl font-bold">
              {mode === "login"
                ? "Sign in"
                : guestUser?.is_anonymous
                  ? "Add an email account"
                  : "Create your account"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {guestUser?.is_anonymous && mode === "signup"
                ? "Keep your guest history and make sign-in available on other devices."
                : guestUser?.is_anonymous && mode === "login"
                  ? "Signing in replaces your current guest session; guest data stays on the guest profile."
                  : "You can also go back and keep tracking as a guest."}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-12 rounded-xl"
            />
          </div>
          <Button
            type="submit"
            disabled={busy}
            className="h-12 w-full rounded-xl text-base font-bold shadow-glow"
          >
            {busy ? (
              <Spinner className="size-5 text-primary-foreground" />
            ) : mode === "login" ? (
              "Sign in"
            ) : guestUser?.is_anonymous ? (
              "Add email & password"
            ) : (
              "Sign up"
            )}
          </Button>
          {unconfirmedEmail && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              className="w-full rounded-xl"
              onClick={async () => {
                setBusy(true);
                const { error } = await supabase.auth.resend({
                  type: "signup",
                  email: unconfirmedEmail,
                });
                setBusy(false);
                if (error) {
                  toast.error(error.message);
                } else {
                  toast.success("Confirmation email resent");
                }
              }}
            >
              Resend confirmation email
            </Button>
          )}
          <p className="text-center text-sm text-muted-foreground">
            {mode === "login" ? "Need an email account?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="font-semibold text-primary"
              onClick={() => setMode(mode === "login" ? "signup" : "login")}
            >
              {mode === "login"
                ? guestUser?.is_anonymous
                  ? "Add email to guest profile"
                  : "Create one"
                : "Sign in"}
            </button>
          </p>
        </form>
      )}
    </main>
  );
}
