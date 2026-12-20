import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Wordmark } from "../../components/ui";
import { supabase } from "../../lib/supabaseClient";
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { safeNextPath } from '../../lib/guest';

/** Google's "G" mark, as their sign-in branding guidelines ask for. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
    </svg>
  );
}

const inputClass =
  "px-3 py-2.5 rounded-[10px] border border-black/20 outline-none text-sand-900 bg-white";

const secondaryBtnClass =
  "px-4 py-3 min-h-[48px] rounded-full border border-black/20 bg-white text-ink font-bold cursor-pointer";

function primaryBtnClass(disabled: boolean): string {
  return [
    "px-4 py-3 min-h-[48px] rounded-full border-none text-white font-bold",
    disabled ? "bg-black/25 cursor-not-allowed" : "bg-brand-700 hover:bg-brand-800 cursor-pointer",
  ].join(" ");
}

export function AuthPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  const [username, setUsername] = useState("");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // Both are stored on the profile (adult_confirmed_at, terms_accepted_at)
  // by handle_new_user from the signup metadata.
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isAdult, setIsAdult] = useState(false);
  const signupReady = agreedToTerms && isAdult;

  async function handleGoogle() {
    setErr(null);
    setMsg(null);
    setBusy(true);
    // Come back to where the visitor was (/signin?next=... or the current page).
    const next = location.pathname === "/signin"
      ? safeNextPath(new URLSearchParams(location.search).get("next"))
      : `${location.pathname}${location.search}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${next}` },
    });
    if (error) {
      setErr(errorMessage(error, "Couldn't start Google sign-in."));
      setBusy(false);
    }
    // On success the browser leaves for Google; the 18+ check happens on return.
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);

    const cleanEmail = email.trim();
    const cleanPassword = password;

    if (!cleanEmail || !cleanPassword) {
      setErr("Email and password are required.");
      return;
    }

    if (mode === "signup") {
      if (!username.trim()) {
        setErr("Username is required.");
        return;
      }
      if (!signupReady) {
        setErr("Please confirm you're 18 or older and accept the terms.");
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === "signin") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: cleanPassword,
        });
        if (signInError) throw signInError;
        return; // App.tsx handles session -> redirect
      }

      // SIGN UP (with metadata for trigger-based profile creation)
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password: cleanPassword,
        options: {
          emailRedirectTo: `${window.location.origin}/`, // Redirect to home after email confirmation
          data: {
            username: username.trim(),
            adult_confirmed: true,
            terms_accepted: true,
          },
        },
      });

      if (signUpError) throw signUpError;
      track('signup');

      // If email confirmations are ON, there is no session yet.
      if (!signUpData.session) {
        setMsg("Account created! Please check your email to confirm your account.");
      } else {
        setMsg("Account created! You are now signed in.");
      }

      setMode("signin");
      setPassword("");
    } catch (e) {
      setErr(errorMessage(e, "Something went wrong."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-lace px-4 py-10">
    <div className="max-w-[420px] mx-auto mb-6 flex flex-col items-center text-center gap-3">
      <Wordmark className="text-2xl" />
      <p className="m-0 font-display text-xl text-ink leading-snug">
        Hidden corners, shared by travelers who actually went.
      </p>
    </div>
    <div className="max-w-[420px] mx-auto p-5 bg-white rounded-card border border-black/[0.08] shadow-card text-ink">
      <h2 className="m-0 text-lg font-semibold">{mode === "signin" ? "Sign in" : "Create account"}</h2>

      <button
        type="button"
        onClick={handleGoogle}
        disabled={busy}
        className={`${secondaryBtnClass} w-full mt-3 flex items-center justify-center gap-2`}
      >
        <GoogleMark />
        Continue with Google
      </button>

      <div className="flex items-center gap-2 mt-3 text-xs text-sand-500" aria-hidden="true">
        <span className="flex-1 h-px bg-black/10" />
        or with email
        <span className="flex-1 h-px bg-black/10" />
      </div>

      <form onSubmit={handleSubmit} className="grid gap-2.5 mt-3">
        {mode === "signup" && (
          <>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              autoComplete="username"
              className={inputClass}
            />
          </>
        )}

        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          autoComplete="email"
          className={inputClass}
        />

        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          className={inputClass}
        />

        {mode === "signup" && (
          <label className="flex items-start gap-2 text-sm text-sand-700 cursor-pointer">
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="mt-0.5 shrink-0 cursor-pointer"
            />
            <span>I'm 18 or older</span>
          </label>
        )}

        {mode === "signup" && (
          <label className="flex items-start gap-2 text-sm text-sand-700 cursor-pointer">
            <input
              type="checkbox"
              checked={agreedToTerms}
              onChange={(e) => setAgreedToTerms(e.target.checked)}
              className="mt-0.5 shrink-0 cursor-pointer"
            />
            <span>
              I agree to the{' '}
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-sand-900"
              >
                Terms of Service
              </a>
              {', '}
              <a
                href="/guidelines"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-sand-900"
              >
                Community Guidelines
              </a>
              {' and '}
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="underline text-sand-900"
              >
                Privacy Policy
              </a>
            </span>
          </label>
        )}

        {err && <div className="text-[crimson] text-[13px]">{err}</div>}
        {msg && <div className="text-green-700 text-[13px]">{msg}</div>}

        <button type="submit" disabled={busy || (mode === 'signup' && !signupReady)} className={primaryBtnClass(busy || (mode === 'signup' && !signupReady))}>
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Sign up"}
        </button>

        <button
          type="button"
          onClick={() => {
            setErr(null);
            setMsg(null);
            setMode(mode === "signin" ? "signup" : "signin");
            setAgreedToTerms(false);
            setIsAdult(false);
            setPassword("");
          }}
          className={secondaryBtnClass}
        >
          {mode === "signin" ? "Create an account" : "I already have an account"}
        </button>
      </form>

      <div className="mt-2.5 text-xs text-muted">
        If you don't receive the confirmation email, check spam/junk.
      </div>

      {/* Guests can look around before signing up (content review item 4). */}
      {location.pathname !== "/map" && (
        <button
          type="button"
          onClick={() => navigate("/map")}
          className="mt-4 w-full bg-transparent border-none p-0 text-sm font-semibold text-brand-700 underline underline-offset-2 cursor-pointer"
        >
          Browse the map first
        </button>
      )}
    </div>
    </div>
  );
}
