import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Modal } from "../../components/ui";
import { useSession } from "../../lib/session";
import { supabase } from "../../lib/supabaseClient";
import { confirmAdultAndTerms, needsAdultConfirmation } from "../profile/profileApi";

/**
 * One-time check for accounts that skipped the signup form (Google sign-in):
 * confirm 18+ and accept the terms before using nook. Email signups confirm
 * on the form, so they never see this. Declining signs the person out.
 */
export function AdultGate() {
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const [open, setOpen] = useState(false);
  const [isAdult, setIsAdult] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userId) {
      setOpen(false);
      return;
    }
    let cancelled = false;
    needsAdultConfirmation()
      .then((needed) => { if (!cancelled) setOpen(needed); })
      .catch(() => { /* never lock people out on a read error */ });
    return () => { cancelled = true; };
  }, [userId]);

  if (!open) return null;

  async function confirm() {
    setBusy(true);
    try {
      await confirmAdultAndTerms();
      setOpen(false);
    } catch {
      toast.error("Couldn't save that. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    setOpen(false);
    await supabase.auth.signOut();
    toast("nook is for travelers aged 18 and over.");
  }

  return (
    <Modal onClose={() => void decline()} labelledBy="adult-gate-title" zClassName="z-[2000]" panelClassName="w-[min(380px,calc(100vw-32px))] p-6">
      <h2 id="adult-gate-title" className="m-0 mb-2 text-xl font-bold text-ink">One quick check</h2>
      <p className="m-0 mb-4 text-sm text-muted">Before you start pinning, please confirm:</p>
      <div className="grid gap-3 mb-5">
        <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
          <input type="checkbox" checked={isAdult} onChange={(e) => setIsAdult(e.target.checked)} className="mt-0.5 shrink-0 cursor-pointer" />
          <span>I'm 18 or older</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-ink cursor-pointer">
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 shrink-0 cursor-pointer" />
          <span>
            I agree to the{" "}
            <a href="/terms" target="_blank" rel="noopener noreferrer" className="underline">Terms of Service</a>
            {", "}
            <a href="/guidelines" target="_blank" rel="noopener noreferrer" className="underline">Community Guidelines</a>
            {" and "}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" className="underline">Privacy Policy</a>
          </span>
        </label>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={() => void decline()} disabled={busy} className="flex-1">Sign out</Button>
        <Button onClick={() => void confirm()} disabled={busy || !isAdult || !agreed} className="flex-1">
          {busy ? "Saving…" : "Continue"}
        </Button>
      </div>
    </Modal>
  );
}
