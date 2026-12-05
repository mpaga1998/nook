import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useConfirm, usePrompt } from '../../components/dialogContext';
import { imgThumbnail } from '../../lib/imageTransforms';
import {
  applyAdminAction,
  applyReportAction,
  decideHostelApplication,
  fetchAdminPins,
  type AdminAction,
  type AdminContentReport,
  type AdminHostelApplication,
  type HostelDecision,
  type AdminPin,
  type AdminPinsResponse,
  type ReportAction,
} from './adminApi';

/**
 * 4.5: Admin moderation dashboard at /admin.
 *
 * Two sections side-by-side:
 *   - Reported (visible) — pins with report_count > 0 still visible. Action: Hide.
 *   - Hidden — pins currently hidden. Actions: Restore, Delete (permanent).
 *
 * Visibility of this route is gated upstream in App.tsx via isCurrentUserAdmin().
 * Non-admins see a generic "Not found" page (rendered by App, not this file)
 * so the URL doesn't reveal admin tooling exists.
 *
 * After every action we re-fetch — the queue is small enough (200/200 cap)
 * that a full reload is simpler than reasoning about local state diffs.
 */

interface AdminPageProps {
  onBack: () => void;
}

export function AdminPage({ onBack }: AdminPageProps) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [data, setData] = useState<AdminPinsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await fetchAdminPins();
      setData(next);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Failed to load';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleAction = useCallback(
    async (pin: AdminPin, action: AdminAction) => {
      // Confirm-gate destructive ones. "Hide" is reversible so we let it
      // through without a prompt to keep the queue snappy.
      if (action !== 'hide') {
        const labels: Record<Exclude<AdminAction, 'hide'>, { title: string; confirm: string; destructive: boolean }> = {
          restore: { title: `Restore "${pin.title}"?`, confirm: 'Restore', destructive: false },
          delete: { title: `Delete "${pin.title}" permanently?`, confirm: 'Delete', destructive: true },
        };
        const { title, confirm: confirmLabel, destructive } = labels[action];
        const ok = await confirm({
          title,
          message:
            action === 'delete'
              ? 'This cannot be undone. The pin row, its reports, reactions, and bookmarks will all be removed.'
              : 'The pin will be visible on the map again. Reports stay on file.',
          confirmLabel,
          destructive,
        });
        if (!ok) return;
      }

      try {
        await applyAdminAction(pin.id, action);
        toast.success(
          action === 'hide'
            ? 'Pin hidden'
            : action === 'restore'
              ? 'Pin restored'
              : 'Pin deleted'
        );
        await reload();
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Action failed';
        toast.error(message);
      }
    },
    [confirm, reload]
  );

  const handleReport = useCallback(
    async (report: AdminContentReport, action: ReportAction) => {
      if (action !== 'dismiss') {
        const ok = await confirm(
          action === 'delete_comment'
            ? {
                title: 'Delete this comment?',
                message: 'The comment and every report on it are removed. This cannot be undone.',
                confirmLabel: 'Delete comment',
                destructive: true,
              }
            : {
                title: `Hide every pin by ${report.targetUserLabel}?`,
                message: 'Their pins leave the map. You can restore them one by one from Hidden.',
                confirmLabel: 'Hide pins',
                destructive: true,
              },
        );
        if (!ok) return;
      }
      try {
        await applyReportAction(report.id, action);
        toast.success(
          action === 'dismiss' ? 'Report dismissed' : action === 'delete_comment' ? 'Comment deleted' : 'Pins hidden',
        );
        await reload();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Action failed');
      }
    },
    [confirm, reload],
  );

  const handleHostel = useCallback(
    async (app: AdminHostelApplication, decision: HostelDecision) => {
      let note: string | undefined;
      if (decision === 'approve') {
        const ok = await confirm({
          title: `Approve ${app.hostelName}?`,
          message: `${app.applicantLabel} becomes a verified hostel. Their pins get the hostel badge right away.`,
          confirmLabel: 'Approve',
          destructive: false,
        });
        if (!ok) return;
      } else {
        const typed = await prompt({
          title: `Reject ${app.hostelName}?`,
          message: 'Tell them why. They see this note and can apply again.',
          placeholder: "e.g. We couldn't reach the hostel through its website.",
          confirmLabel: 'Reject',
          maxLength: 500,
          allowEmpty: true,
        });
        if (typed === null) return;
        note = typed;
      }
      try {
        await decideHostelApplication(app.id, decision, note);
        toast.success(decision === 'approve' ? `${app.hostelName} is now a verified hostel` : 'Application rejected');
        await reload();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Action failed');
      }
    },
    [confirm, prompt, reload],
  );

  return (
    <div className="min-h-screen bg-gray-50 text-ink">
      <header className="sticky top-0 z-10 flex items-center gap-3 px-5 py-3 bg-white border-b border-black/[0.08]">
        <button
          type="button"
          onClick={onBack}
          className="px-3 py-1.5 rounded-md border border-black/15 bg-white text-sm font-medium hover:bg-gray-50"
        >
          ← Back
        </button>
        <h1 className="text-lg font-bold">🛡️ Moderation</h1>
        <div className="ml-auto flex items-center gap-2 text-xs text-gray-500">
          {data && (
            <>
              <span>{data.reported.length} reported</span>
              <span>·</span>
              <span>{data.hidden.length} hidden</span>
              <span>·</span>
              <span>{data.reports.length} other reports</span>
              <span>·</span>
              <span>{data.hostelApplications.length} hostel applications</span>
            </>
          )}
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="ml-2 px-3 py-1.5 rounded-md border border-black/15 bg-white text-xs font-medium disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </header>

      <main className="px-5 py-6 max-w-6xl mx-auto">
        {error && (
          <div className="mb-4 px-3.5 py-3 rounded-[10px] bg-red-100 text-red-900 text-sm border border-red-200">
            ❌ {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Section
            title="Reported"
            empty="No reported pins right now."
            pins={data?.reported ?? []}
            loading={loading && !data}
            renderActions={(pin) => (
              <button
                type="button"
                onClick={() => handleAction(pin, 'hide')}
                className="px-3 py-1.5 rounded-md bg-amber-500 text-white text-xs font-semibold hover:bg-amber-600"
              >
                Hide
              </button>
            )}
          />

          <Section
            title="Hidden"
            empty="No hidden pins."
            pins={data?.hidden ?? []}
            loading={loading && !data}
            renderActions={(pin) => (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleAction(pin, 'restore')}
                  className="px-3 py-1.5 rounded-md bg-green-600 text-white text-xs font-semibold hover:bg-green-700"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(pin, 'delete')}
                  className="px-3 py-1.5 rounded-md bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                >
                  Delete
                </button>
              </div>
            )}
          />
        </div>

        <HostelApplicationsSection
          applications={data?.hostelApplications ?? []}
          loading={loading && !data}
          onDecide={handleHostel}
        />

        <ReportsSection
          reports={data?.reports ?? []}
          loading={loading && !data}
          onAction={handleReport}
        />
      </main>
    </div>
  );
}

interface SectionProps {
  title: string;
  empty: string;
  pins: AdminPin[];
  loading: boolean;
  renderActions: (pin: AdminPin) => React.ReactNode;
}

function Section({ title, empty, pins, loading, renderActions }: SectionProps) {
  return (
    <section>
      <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">
        {title} {pins.length > 0 && <span className="text-gray-500">({pins.length})</span>}
      </h2>
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-32 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : pins.length === 0 ? (
        <p className="text-sm text-gray-500 italic">{empty}</p>
      ) : (
        <div className="space-y-3">
          {pins.map((pin) => (
            <PinCard key={pin.id} pin={pin} actions={renderActions(pin)} />
          ))}
        </div>
      )}
    </section>
  );
}

interface PinCardProps {
  pin: AdminPin;
  actions: React.ReactNode;
}

function PinCard({ pin, actions }: PinCardProps) {
  const thumb = pin.imageUrls[0] ? imgThumbnail(pin.imageUrls[0]) : null;
  return (
    <article className="bg-white rounded-xl border border-black/[0.08] p-3 flex gap-3 shadow-sm">
      {thumb ? (
        <img
          src={thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className="w-20 h-20 rounded-lg object-cover bg-gray-100 flex-shrink-0"
        />
      ) : (
        <div className="w-20 h-20 rounded-lg bg-gray-100 flex items-center justify-center text-2xl flex-shrink-0">
          📍
        </div>
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold text-sm truncate">{pin.title}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {pin.category} · by {pin.authorLabel} · {pin.reportCount} report
              {pin.reportCount === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex-shrink-0">{actions}</div>
        </div>
        {pin.description && (
          <p className="text-xs text-gray-700 mt-1.5 line-clamp-2">{pin.description}</p>
        )}
        {pin.recentReports.length > 0 && (
          <ul className="mt-2 space-y-1">
            {pin.recentReports.map((r, i) => (
              <li
                key={i}
                className="text-xs text-gray-600 italic before:content-['—_'] before:text-gray-500"
              >
                {r.reason || '(no reason given)'}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

function ReportsSection({
  reports,
  loading,
  onAction,
}: {
  reports: AdminContentReport[];
  loading: boolean;
  onAction: (report: AdminContentReport, action: ReportAction) => void;
}) {
  const btn = 'px-3 py-1.5 rounded-md text-xs font-semibold';
  return (
    <section className="mt-8">
      <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">
        Comments and profiles {reports.length > 0 && <span>({reports.length})</span>}
      </h2>
      {loading ? (
        <div className="h-24 rounded-xl bg-gray-200 animate-pulse" />
      ) : reports.length === 0 ? (
        <p className="text-sm text-gray-500 italic">No open reports on comments or profiles.</p>
      ) : (
        <ul className="space-y-3">
          {reports.map((r) => (
            <li key={r.id} className="bg-white rounded-xl border border-black/[0.08] p-3 shadow-sm">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-gray-500">
                    {r.targetType === 'comment' ? 'Comment' : 'Profile'} by {r.targetUserLabel}
                    {r.pinTitle && <> on “{r.pinTitle}”</>} · reported by {r.reporterLabel} ·{' '}
                    {new Date(r.createdAt).toLocaleDateString()}
                  </p>
                  {r.commentBody && (
                    <p className="text-sm text-gray-900 mt-1 whitespace-pre-wrap break-words">{r.commentBody}</p>
                  )}
                  <p className="text-xs text-gray-600 italic mt-1.5">— {r.reason}</p>
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button type="button" onClick={() => onAction(r, 'dismiss')} className={`${btn} border border-black/15 bg-white`}>
                    Dismiss
                  </button>
                  {r.targetType === 'comment' && (
                    <button type="button" onClick={() => onAction(r, 'delete_comment')} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>
                      Delete comment
                    </button>
                  )}
                  {r.targetUserId && (
                    <button type="button" onClick={() => onAction(r, 'hide_user_pins')} className={`${btn} bg-amber-500 text-white hover:bg-amber-600`}>
                      Hide their pins
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function HostelApplicationsSection({
  applications,
  loading,
  onDecide,
}: {
  applications: AdminHostelApplication[];
  loading: boolean;
  onDecide: (app: AdminHostelApplication, decision: HostelDecision) => void;
}) {
  const btn = 'px-3 py-1.5 rounded-md text-xs font-semibold';
  return (
    <section className="mt-8">
      <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-1">
        Hostel applications {applications.length > 0 && <span>({applications.length})</span>}
      </h2>
      <p className="text-xs text-gray-500 mb-3">
        Check the website is a real hostel in that city and that the applicant can be reached through it before approving.
      </p>
      {loading ? (
        <div className="h-24 rounded-xl bg-gray-200 animate-pulse" />
      ) : applications.length === 0 ? (
        <p className="text-sm text-gray-500 italic">No hostel applications waiting.</p>
      ) : (
        <ul className="space-y-3">
          {applications.map((a) => (
            <li key={a.id} className="bg-white rounded-xl border border-black/[0.08] p-3 shadow-sm">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold m-0">
                    {a.hostelName} · {a.city}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    by {a.applicantLabel} · {new Date(a.createdAt).toLocaleDateString()}
                  </p>
                  <p className="text-xs mt-1.5 break-all">
                    <a href={a.websiteUrl} target="_blank" rel="noopener noreferrer" className="underline">{a.websiteUrl}</a>
                    {a.bookingUrl && (
                      <>
                        {' · '}
                        <a href={a.bookingUrl} target="_blank" rel="noopener noreferrer" className="underline">booking page</a>
                      </>
                    )}
                  </p>
                  {a.message && <p className="text-xs text-gray-700 mt-1.5 whitespace-pre-wrap">{a.message}</p>}
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button type="button" onClick={() => onDecide(a, 'reject')} className={`${btn} border border-black/15 bg-white`}>
                    Reject
                  </button>
                  <button type="button" onClick={() => onDecide(a, 'approve')} className={`${btn} bg-green-600 text-white hover:bg-green-700`}>
                    Approve
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
