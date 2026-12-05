import { useEffect, useState } from 'react';
import { getMyProfile } from '../profile/profileApi';
import {
  applyAsHostel,
  fetchMyHostelApplication,
  validateHostelApplication,
  type HostelApplication,
  type HostelApplicationInput,
} from './hostelApi';

/**
 * Batch 13: /hostels/apply. Explains what a hostel account gets, shows the
 * state of the caller's application, or the form to apply.
 */
export function HostelApplyPage({ onBack, onOpenMap }: { onBack: () => void; onOpenMap: () => void }) {
  const [loading, setLoading] = useState(true);
  const [isHostel, setIsHostel] = useState(false);
  const [hostelName, setHostelName] = useState<string | null>(null);
  const [application, setApplication] = useState<HostelApplication | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applyAgain, setApplyAgain] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [profile, app] = await Promise.all([getMyProfile(), fetchMyHostelApplication()]);
        if (!alive) return;
        setIsHostel(profile.role === 'hostel');
        setHostelName(profile.hostel_name);
        setApplication(app);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Could not load your account.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  let body: React.ReactNode;
  if (loading) {
    body = <div className="h-40 rounded-2xl bg-gray-100 animate-pulse" />;
  } else if (isHostel) {
    body = (
      <Card>
        <p className="font-semibold m-0">✓ {hostelName ?? 'Your hostel'} is a verified hostel.</p>
        <p className="text-sm text-gray-600 mt-1 mb-3">
          Your pins carry the hostel badge and show up under 🏫 Hostels on the map.
        </p>
        <button type="button" onClick={onOpenMap} className={primaryBtn}>
          Pin a spot for your guests
        </button>
      </Card>
    );
  } else if (application?.status === 'pending' && !applyAgain) {
    body = (
      <Card>
        <p className="font-semibold m-0">We're checking {application.hostelName}.</p>
        <p className="text-sm text-gray-600 mt-1 mb-0">
          We look at the website you gave us and may get in touch through it. Most checks take a
          day or two. This page shows the answer.
        </p>
      </Card>
    );
  } else if (application?.status === 'rejected' && !applyAgain) {
    body = (
      <Card>
        <p className="font-semibold m-0">We couldn't verify {application.hostelName}.</p>
        {application.reviewNote && <p className="text-sm text-gray-700 mt-1">{application.reviewNote}</p>}
        <button type="button" onClick={() => setApplyAgain(true)} className={`${primaryBtn} mt-3`}>
          Apply again
        </button>
      </Card>
    );
  } else {
    body = (
      <ApplicationForm
        onDone={(app) => {
          setApplication(app);
          setApplyAgain(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-ink">
      <header className="sticky top-0 z-10 flex items-center gap-3 px-4 sm:px-6 py-3 bg-white border-b border-black/[0.08]">
        <button
          type="button"
          onClick={onBack}
          className="px-3 py-1.5 rounded-md border border-black/15 bg-white text-sm font-medium hover:bg-gray-50"
        >
          ← Back
        </button>
        <h1 className="text-base font-semibold text-gray-700 m-0">Hostel accounts</h1>
      </header>
      <main className="max-w-xl mx-auto px-4 py-6 flex flex-col gap-4">
        <section>
          <h2 className="text-xl font-bold m-0">Run a hostel? Share your city with your guests.</h2>
          <ul className="text-sm text-gray-700 mt-2 pl-5 list-disc space-y-1">
            <li>Your pins get a verified hostel badge.</li>
            <li>Travelers find them under 🏫 Hostels on the map.</li>
            <li>Your profile shows your hostel's name.</li>
          </ul>
          <p className="text-xs text-gray-500 mt-2 mb-0">
            Free. We check every hostel by hand before the badge goes live.
          </p>
        </section>
        {error && (
          <div className="px-3.5 py-3 rounded-[10px] bg-red-100 text-red-900 text-sm border border-red-200">{error}</div>
        )}
        {body}
      </main>
    </div>
  );
}

const primaryBtn =
  'px-4 py-2 rounded-lg bg-brand-700 hover:bg-brand-800 text-white text-sm font-semibold min-h-[40px] border-none cursor-pointer disabled:opacity-50';

function Card({ children }: { children: React.ReactNode }) {
  return <div className="bg-white rounded-2xl border border-black/[0.08] p-4 shadow-sm">{children}</div>;
}

function ApplicationForm({ onDone }: { onDone: (app: HostelApplication) => void }) {
  const [form, setForm] = useState<HostelApplicationInput>({
    hostelName: '',
    city: '',
    websiteUrl: '',
    bookingUrl: '',
    message: '',
  });
  const [errors, setErrors] = useState<ReturnType<typeof validateHostelApplication>>({});
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const set = (key: keyof HostelApplicationInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validateHostelApplication(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setBusy(true);
    setSendError(null);
    try {
      onDone(await applyAsHostel(form));
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send your application.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="bg-white rounded-2xl border border-black/[0.08] p-4 shadow-sm flex flex-col gap-3">
      <Field label="Hostel name" error={errors.hostelName}>
        <input value={form.hostelName} onChange={set('hostelName')} maxLength={80} className={inputCls} autoComplete="organization" />
      </Field>
      <Field label="City" error={errors.city}>
        <input value={form.city} onChange={set('city')} maxLength={80} className={inputCls} autoComplete="address-level2" />
      </Field>
      <Field label="Website" error={errors.websiteUrl} hint="We use it to check the hostel is yours.">
        <input value={form.websiteUrl} onChange={set('websiteUrl')} inputMode="url" placeholder="hostelname.com" className={inputCls} />
      </Field>
      <Field label="Booking page (optional)" error={errors.bookingUrl} hint="Hostelworld, Booking.com or similar.">
        <input value={form.bookingUrl} onChange={set('bookingUrl')} inputMode="url" className={inputCls} />
      </Field>
      <Field label="Anything we should know? (optional)" error={errors.message}>
        <textarea value={form.message} onChange={set('message')} maxLength={1000} rows={3} className={`${inputCls} resize-y`} />
      </Field>
      {sendError && <p className="text-sm text-red-700 m-0" role="alert">{sendError}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={busy} className={primaryBtn}>
          {busy ? 'Sending…' : 'Apply'}
        </button>
      </div>
    </form>
  );
}

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-black/[0.18] text-sm bg-white text-ink [color-scheme:light] focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/20';

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {hint && !error && <span className="text-xs font-normal text-gray-500">{hint}</span>}
      {error && <span className="text-xs font-normal text-red-700">{error}</span>}
    </label>
  );
}
