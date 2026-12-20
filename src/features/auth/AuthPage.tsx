import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { MapTrifold } from "@phosphor-icons/react";
import { CategoryIcon, Wordmark } from "../../components/ui";
import { supabase } from "../../lib/supabaseClient";
import { track } from '../../lib/analytics';
import { errorMessage } from '../../lib/errors';
import { safeNextPath } from '../../lib/guest';
import { getConsent, onConsentChange } from '../../lib/consent';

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

/**
 * Top of the sign-in page: a loose grid of place cards that says "map of
 * places" before any copy is read. No photos (prod pin photos aren't
 * reliable yet), so each card is a category tint with its icon.
 */
const HERO_TILES = [
  { category: "cafe", label: "Courtyard café", tint: "bg-peach/25", h: "h-[130px] lg:h-[260px]" },
  { category: "viewpoint", label: "Sunset viewpoint", tint: "bg-brand-100", h: "h-[96px] lg:h-[200px]" },
  { category: "nature", label: "Quiet garden", tint: "bg-dusk/10", h: "h-[96px] lg:h-[200px]" },
  { category: "food", label: "Family tasca", tint: "bg-sand-200", h: "h-[130px] lg:h-[260px]" },
];

function HeroCollage() {
  return (
    <div aria-hidden="true" className="relative overflow-hidden h-[260px] lg:h-auto lg:min-h-[100dvh]">
      <div className="grid grid-cols-2 gap-2.5 px-5 pt-6 items-start lg:p-10 lg:gap-4 lg:content-center lg:h-full">
        {HERO_TILES.map((t, i) => (
          <div
            key={t.label}
            className={`${t.tint} ${t.h} ${i % 2 === 1 ? "lg:mt-10" : ""} rounded-[14px] p-3 flex flex-col justify-between`}
          >
            <span className="self-start grid place-items-center w-9 h-9 rounded-full bg-white/80 text-brand-700">
              <CategoryIcon category={t.category} size={20} weight="bold" />
            </span>
            <span className="text-xs font-semibold text-sand-700">{t.label}</span>
          </div>
        ))}
      </div>
      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-b from-lace/0 to-lace lg:hidden" />
    </div>
  );
}

const inputClass =
  "h-12 px-4 rounded-xl border border-sand-300 text-[15px] text-sand-900 bg-white placeholder:text-sand-500 focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-200";

const secondaryBtnClass =
  "px-4 py-3 min-h-[52px] rounded-full border border-sand-300 bg-white text-ink text-base font-semibold cursor-pointer flex items-center justify-center";

function primaryBtnClass(disabled: boolean): string {
  return [
    "px-4 py-3 min-h-[52px] rounded-full border-none text-white text-base font-semibold",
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

  // While the privacy banner is up it covers the bottom of the screen on
  // phones, so leave room to scroll the last buttons clear of it.
  const [bannerUp, setBannerUp] = useState(() => getConsent() === null);
  useEffect(() => onConsentChange((c) => setBannerUp(c === null)), []);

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

  const switchMode = () => {
    setErr(null);
    setMsg(null);
    setMode(mode === "signin" ? "signup" : "signin");
    setAgreedToTerms(false);
    setIsAdult(false);
    setPassword("");
  };
  const submitDisabled = busy || (mode === "signup" && !signupReady);

  return (
    <div className="min-h-[100dvh] bg-lace text-ink lg:grid lg:grid-cols-2">
      {/* On desktop the form sits on the left, so the privacy banner
          (bottom-right) covers only the decorative collage. */}
      <HeroCollage />

      <div className="relative px-6 pb-10 lg:mt-0 lg:order-first lg:flex lg:items-center lg:justify-center lg:py-12">
        <div className="w-full max-w-[400px] mx-auto flex flex-col gap-3.5">
          <Wordmark className="text-[28px] [&>svg]:h-8" />
          <h1 className="m-0 font-display text-[28px] leading-tight font-semibold text-ink">
            Hidden corners, shared by travelers who actually went.
          </h1>
          <p className="m-0 text-[15px] leading-relaxed text-muted">
            Save places from real trips, follow people you trust, and let nook plan the days.
          </p>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy}
            className={`${secondaryBtnClass} w-full mt-1.5 gap-2.5`}
          >
            <GoogleMark />
            Continue with Google
          </button>

          <div className="flex items-center gap-2 text-xs text-muted" aria-hidden="true">
            <span className="flex-1 h-px bg-black/10" />
            {mode === "signin" ? "or sign in with email" : "or create an account with email"}
            <span className="flex-1 h-px bg-black/10" />
          </div>

          <h2 className="sr-only">{mode === "signin" ? "Sign in" : "Create account"}</h2>

          <form onSubmit={handleSubmit} className="grid gap-2.5">
            {mode === "signup" && (
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Username"
                aria-label="Username"
                autoComplete="username"
                className={inputClass}
              />
            )}

            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              aria-label="Email"
              type="email"
              autoComplete="email"
              className={inputClass}
            />

            <input
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              aria-label="Password"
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
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline text-sand-900">
                    Terms of Service
                  </a>
                  {', '}
                  <a href="/guidelines" target="_blank" rel="noopener noreferrer" className="underline text-sand-900">
                    Community Guidelines
                  </a>
                  {' and '}
                  <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline text-sand-900">
                    Privacy Policy
                  </a>
                </span>
              </label>
            )}

            {err && <div role="alert" className="text-peach-700 text-[13px]">{err}</div>}
            {msg && <div role="status" className="text-brand-800 text-[13px]">{msg}</div>}

            <button type="submit" disabled={submitDisabled} className={primaryBtnClass(submitDisabled)}>
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Sign up"}
            </button>
          </form>

          <p className="m-0 text-center text-sm text-muted">
            {mode === "signin" ? "New to nook? " : "Already on nook? "}
            <button
              type="button"
              onClick={switchMode}
              className="!p-0 !min-h-0 bg-transparent border-none font-semibold text-brand-700 underline underline-offset-2 cursor-pointer"
            >
              {mode === "signin" ? "Create an account" : "I already have an account"}
            </button>
          </p>

          {mode === "signup" && (
            <p className="m-0 text-center text-xs text-muted">
              If you don't receive the confirmation email, check spam/junk.
            </p>
          )}

          {/* Guests can look around before signing up (content review item 4). */}
          {location.pathname !== "/map" && (
            <button
              type="button"
              onClick={() => navigate("/map")}
              className={`${secondaryBtnClass} w-full gap-2 !border-transparent !bg-transparent text-brand-700`}
            >
              <MapTrifold size={20} weight="bold" aria-hidden="true" />
              Browse the map first
            </button>
          )}
          {bannerUp && <div aria-hidden="true" className="h-44 shrink-0 lg:hidden" />}
        </div>
      </div>
    </div>
  );
}
