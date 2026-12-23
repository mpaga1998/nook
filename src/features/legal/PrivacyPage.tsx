import { useState } from 'react';
import { PageHeader } from '../../components/ui';
import { getConsent, setConsent, type ConsentChoice } from '../../lib/consent';

interface PrivacyPageProps {
  onBack: () => void;
}

export function PrivacyPage({ onBack }: PrivacyPageProps) {
  return (
    <div className="h-screen overflow-y-auto bg-lace text-ink">
      <PageHeader onBack={onBack} title="Privacy Policy" />

      <main className="max-w-3xl mx-auto px-4 py-8">
        {/* Draft notice */}
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 text-sm">
          Draft pending legal review.
        </div>

        <p className="text-sm text-sand-500 mb-8">Last updated: December 23, 2026</p>

        <h1 className="text-2xl font-bold mb-6">Privacy Policy</h1>

        <p className="mb-6 leading-relaxed text-sand-700">
          nook ("we", "our", "us") is committed to protecting your personal data. This policy explains
          what data we collect, why we collect it, how we use it, and what rights you have under the
          General Data Protection Regulation (GDPR) and applicable Italian law.
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">1. Data Controller</h2>
        <p className="mb-4 leading-relaxed">
          The data controller is the operator of nook. For any privacy-related requests, contact us
          through the app.
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">2. Data We Collect</h2>
        <p className="mb-3 leading-relaxed">We collect only what is necessary to operate the service:</p>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>
            <strong>Account data:</strong> email address, username, optional first name and profile
            picture — provided when you sign up. We also record when you confirmed you are 18 or
            older and accepted the terms.
          </li>
          <li>
            <strong>Content you create:</strong> pins (title, description, category, photos, tips,
            geographic coordinates), itineraries, comments, reactions, bookmarks, saved places and
            trip lists.
          </li>
          <li>
            <strong>Trip feedback:</strong> how you rate the days of your trips, and which places you
            swap for others in a plan. Only you can see them in nook. They are deleted with your
            account, and with the trip they belong to.
          </li>
          <li>
            <strong>Safety data:</strong> the people you block, and reports you send about pins,
            comments or profiles (with the reason you give). Blocks and reports are private: the
            other person is never told who blocked or reported them.
          </li>
          <li>
            <strong>Hostel applications:</strong> if you apply for a hostel account, the hostel's
            name, city, website, booking page and your message, so an admin can check it.
          </li>
          <li>
            <strong>Notification settings:</strong> if you turn on push notifications, we store the
            push address your browser gives us for each device, and which notifications you want.
          </li>
          <li>
            <strong>Usage data:</strong> timestamps of actions (e.g. when a pin was created or a trip was planned), your
            IP address (retained in server logs for up to 30 days for security purposes).
          </li>
          <li>
            <strong>AI inputs:</strong> the trip details you submit to the itinerary generator
            (destination, dates, preferences, notes). These are sent to OpenAI for processing — see
            Section 5.
          </li>
          <li>
            <strong>Imported links and screenshots:</strong> when you import places from a TikTok or
            Instagram link or a screenshot, the post's text or the image is sent to OpenAI to find
            the places in it. We don't store the image or the post; only the places you choose to
            save are kept.
          </li>
          <li>
            <strong>Measurement (only if you allow it):</strong> anonymous page visits and app
            events (Vercel Web Analytics), page speed timings (Vercel Speed Insights), and crash
            reports (Sentry). See Section 6.
          </li>
        </ul>
        <p className="mb-4 leading-relaxed">
          We do <strong>not</strong> collect payment information or advertising identifiers. If you
          let nook use your location, it is used on your device to centre the map and is not stored.
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">3. Legal Basis for Processing</h2>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>
            <strong>Performance of a contract (Art. 6(1)(b) GDPR):</strong> processing your account
            data and content is necessary to provide the service you signed up for.
          </li>
          <li>
            <strong>Legitimate interests (Art. 6(1)(f) GDPR):</strong> security logging, fraud
            prevention, and service improvement.
          </li>
          <li>
            <strong>Consent (Art. 6(1)(a) GDPR):</strong> analytics and crash reports, and push
            notifications. You may withdraw consent at any time (Section 6, or the notification
            settings).
          </li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">4. How We Use Your Data</h2>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>To create and manage your account.</li>
          <li>To display your pins and itineraries on the map and to other users.</li>
          <li>To generate AI-powered itineraries based on your trip inputs.</li>
          <li>
            To learn from day ratings and swapped places what makes a good day, and improve the trip
            planner.
          </li>
          <li>To find places in links and screenshots you import.</li>
          <li>To send the notifications you turned on.</li>
          <li>To enforce our Community Guidelines and Terms of Service, including reviewing reports.</li>
          <li>To investigate security incidents and prevent abuse.</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">5. Third-Party Services</h2>
        <p className="mb-3 leading-relaxed">We use the following sub-processors:</p>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>
            <strong>Supabase</strong> (database and authentication) — data is stored in EU data
            centres. See <a href="https://supabase.com/privacy" target="_blank" rel="noopener noreferrer" className="underline">supabase.com/privacy</a>.
          </li>
          <li>
            <strong>Mapbox</strong> (maps and geocoding) — location search queries are sent to
            Mapbox. See <a href="https://www.mapbox.com/legal/privacy" target="_blank" rel="noopener noreferrer" className="underline">mapbox.com/legal/privacy</a>.
          </li>
          <li>
            <strong>OpenAI</strong> (itinerary generation, place import and content moderation) — your
            trip inputs, pin and comment text, and imported links or screenshots are sent to OpenAI's API. OpenAI does not use API data to train its models
            by default. See <a href="https://openai.com/policies/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline">openai.com/policies/privacy-policy</a>.
          </li>
          <li>
            <strong>Vercel</strong> (hosting and serverless functions) — request logs including IP
            addresses are retained per Vercel's data retention policy. See <a href="https://vercel.com/legal/privacy-policy" target="_blank" rel="noopener noreferrer" className="underline">vercel.com/legal/privacy-policy</a>.
          </li>
          <li>
            <strong>Sentry</strong> (crash reports, only if you allow measurement) — error reports
            may include anonymised request context. No personal data is intentionally sent to Sentry.
          </li>
          <li>
            <strong>Vercel Web Analytics</strong> (only if you allow measurement) — counts page
            visits without cookies and without storing your IP address.
          </li>
          <li>
            <strong>Vercel Speed Insights</strong> (only if you allow measurement) — records how
            long pages take to load and respond on your device, without cookies and without
            identifying you.
          </li>
          <li>
            <strong>Your browser's push service</strong> (Google, Apple or Mozilla, depending on
            your browser) — delivers push notifications if you turn them on. The message includes
            a short text such as "Ana liked your pin".
          </li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">6. Cookies and Local Storage</h2>
        <p className="mb-4 leading-relaxed">
          nook uses <strong>no third-party advertising or tracking cookies</strong>. We use:
        </p>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>
            <strong>Authentication session storage</strong> (via Supabase): a session token stored in
            your browser's local storage to keep you signed in. This is strictly necessary for the
            service to function and does not require consent under the ePrivacy Directive.
          </li>
          <li>
            <strong>App preferences</strong> in local storage: your measurement choice, trips saved
            for offline use, and small UI hints. They never leave your device.
          </li>
        </ul>
        <MeasurementChoice />
        <p className="mb-4 leading-relaxed">
          You can clear this data at any time by signing out or clearing your browser storage.
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">7. Data Retention</h2>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li>Account and content data: retained until you delete your account.</li>
          <li>Server logs (IP addresses): deleted after 30 days.</li>
          <li>Reports: kept while the reported content exists, so admins can see repeat problems.</li>
          <li>Push device addresses: removed when you turn notifications off or the push service says the device is gone.</li>
          <li>Deleted content: removed from our database immediately; may persist in backups for up to 30 days.</li>
        </ul>

        <h2 className="text-lg font-semibold mt-8 mb-3">8. Your Rights (GDPR)</h2>
        <p className="mb-3 leading-relaxed">Under the GDPR you have the right to:</p>
        <ul className="list-disc pl-6 mb-4 space-y-2 text-sand-700">
          <li><strong>Access</strong> a copy of the personal data we hold about you — use "Download my data" in your profile settings.</li>
          <li><strong>Rectification</strong> of inaccurate or incomplete data.</li>
          <li><strong>Erasure</strong> ("right to be forgotten") — delete your account from your profile settings.</li>
          <li><strong>Restriction</strong> of processing in certain circumstances.</li>
          <li><strong>Data portability</strong> — receive your data in a machine-readable format (the same JSON download).</li>
          <li><strong>Object</strong> to processing based on legitimate interests.</li>
          <li><strong>Withdraw consent</strong> at any time where processing is consent-based.</li>
        </ul>
        <p className="mb-4 leading-relaxed">
          To exercise any of these rights, contact us through the app. We will respond within 30 days.
          You also have the right to lodge a complaint with the Italian data protection authority
          (Garante per la protezione dei dati personali, <a href="https://www.garanteprivacy.it" target="_blank" rel="noopener noreferrer" className="underline">garanteprivacy.it</a>).
        </p>

        <h2 className="text-lg font-semibold mt-8 mb-3">9. Changes to This Policy</h2>
        <p className="mb-4 leading-relaxed">
          We may update this policy from time to time. When we do, we will revise the "Last updated"
          date at the top of this page. For material changes we will notify you by email or in-app
          notice. Your continued use of the service after any change constitutes acceptance of the
          revised policy.
        </p>

        <hr className="my-8 border-sand-200" />
        <p className="text-sm text-sand-500">
          Privacy questions? Contact us through the app.
        </p>
      </main>
    </div>
  );
}

function MeasurementChoice() {
  const [choice, setChoice] = useState<ConsentChoice | null>(() => getConsent());
  const pick = (c: ConsentChoice) => {
    setConsent(c);
    setChoice(c);
  };
  const label =
    choice === 'all' ? 'You allowed analytics and crash reports.'
      : choice === 'essential' ? 'You turned analytics and crash reports off.'
        : "You haven't chosen yet.";
  return (
    <div className="mb-4 rounded-lg border border-sand-200 px-4 py-3 text-sm">
      <p className="m-0 mb-2">{label}</p>
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => pick('all')}
          aria-pressed={choice === 'all'}
          className="px-3 py-1.5 rounded-md border border-black/15 bg-white font-medium"
        >
          Allow
        </button>
        <button
          type="button"
          onClick={() => pick('essential')}
          aria-pressed={choice === 'essential'}
          className="px-3 py-1.5 rounded-md border border-black/15 bg-white font-medium"
        >
          Turn off
        </button>
      </div>
    </div>
  );
}
