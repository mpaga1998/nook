import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { Toaster } from "sonner";

// ── Eager imports — shown on the critical path (every visit) ────────────────
import { AuthPage }    from "./features/auth/AuthPage";
import { LoadingPage } from "./features/auth/LoadingPage";
import { AppTabBar } from "./components/shell/AppTabBar";
import { FirstRunTour } from "./features/home/FirstRunTour";
import { shouldShowTour } from "./features/home/tour";
import type { PlanRouteState } from "./features/plan/PlanPage";
import { FeatureErrorBoundary } from "./components/FeatureErrorBoundary";
import { ConfirmDialogProvider } from "./components/ConfirmDialog";
import { PromptDialogProvider } from "./components/PromptDialog";
import { NotFoundPage } from "./components/NotFoundPage";
import { SessionProvider } from "./lib/SessionProvider";
import { useSession } from "./lib/session";
import { pinMapPath, tripPath, useGoBack, type MapRouteState } from "./lib/navigation";
import { safeNextPath } from "./lib/guest";
import { takeUpdate } from "./lib/appUpdate";
import { AdultGate } from "./features/auth/AdultGate";
import { shareTargetDestination } from "./features/import/shareTarget";

// adminApi is called in a useEffect (not render), so we import it statically.
// The heavy AdminPage component itself is lazy.
import { isCurrentUserAdmin } from "./features/admin/adminApi";
import { getMyProfile } from "./features/profile/profileApi";

// ── Lazy imports — loaded only when the user navigates to that route ─────────
// Named-export components need the `.then(m => ({ default: m.X }))` wrapper
// so React.lazy (which expects a default export) works correctly.
const MapView           = lazy(() => import("./features/map/MapView")
  .then(m => ({ default: m.MapView })));
const AdminPage         = lazy(() => import("./features/admin/AdminPage")
  .then(m => ({ default: m.AdminPage })));
const TermsPage         = lazy(() => import("./features/legal/TermsPage")
  .then(m => ({ default: m.TermsPage })));
const GuidelinesPage    = lazy(() => import("./features/legal/GuidelinesPage")
  .then(m => ({ default: m.GuidelinesPage })));
const PrivacyPage       = lazy(() => import("./features/legal/PrivacyPage")
  .then(m => ({ default: m.PrivacyPage })));
const PublicProfilePage = lazy(() => import("./features/profile/PublicProfilePage")
  .then(m => ({ default: m.PublicProfilePage })));
const FeedPage          = lazy(() => import("./features/feed/FeedPage")
  .then(m => ({ default: m.FeedPage })));
const NotificationsPage = lazy(() => import("./features/notifications/NotificationsPage")
  .then(m => ({ default: m.NotificationsPage })));
const ItineraryMapPage  = lazy(() => import("./features/itinerary/ItineraryMapPage")
  .then(m => ({ default: m.ItineraryMapPage })));
const PlanPage          = lazy(() => import("./features/plan/PlanPage")
  .then(m => ({ default: m.PlanPage })));
const ProfilePage       = lazy(() => import("./features/profile/ProfilePage")
  .then(m => ({ default: m.ProfilePage })));
const HostelApplyPage   = lazy(() => import("./features/hostels/HostelApplyPage")
  .then(m => ({ default: m.HostelApplyPage })));
const MapLab            = lazy(() => import("./features/dev/MapLab")
  .then(m => ({ default: m.MapLab })));

// Dev/preview-only map lab (see features/dev/MapLab.tsx). Never in production.
const MAP_LAB_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_VERCEL_ENV === "preview";

const noop = () => {};

/**
 * Routes (F24, React Router):
 *   public      /terms  /guidelines  /privacy  /u/:handle  /map  /trip/:id  /p/:id  /t/:id
 *               /signin?next=<path>  (sign-in page, then back to <path>)
 *   signed in   /feed  /plan  /me  /notifications  /admin  /hostels/apply
 *   /           the map for signed-in people (map is home), sign-in page for guests
 * /map, /feed, /plan, /me and /notifications sit in the tab shell (bottom tab
 * bar on phones, left rail on wide screens).
 *   anything else → 404
 * Signed-out visitors on a signed-in route see the sign-in page at that URL,
 * so a deep link still lands where it pointed once they sign in.
 */
export default function App() {
  // The Toaster + confirm/prompt providers wrap every page so toast() and
  // useConfirm()/usePrompt() work from anywhere in the tree, including deep
  // children mounted inside modals.
  return (
    <BrowserRouter>
      <SessionProvider>
        <ConfirmDialogProvider>
          <PromptDialogProvider>
            <Toaster position="top-center" richColors closeButton />
            <AdultGate />
            {/* Suspense catches lazy chunks while they load.
                LoadingPage is eager so it renders instantly as the fallback. */}
            <Suspense fallback={<LoadingPage onLoadingComplete={noop} />}>
              <AppRoutes />
            </Suspense>
          </PromptDialogProvider>
        </ConfirmDialogProvider>
      </SessionProvider>
    </BrowserRouter>
  );
}

/** Loads a waiting new version of the app when the user goes to another page. */
function useAppUpdate() {
  const { pathname, state } = useLocation();
  const shown = useRef(pathname);
  useEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    // Something handed to this page would arrive twice, so wait for the next one.
    if (!state && takeUpdate()) window.location.reload();
  }, [pathname, state]);
}

function AppRoutes() {
  useAppUpdate();
  return (
    <Routes>
      <Route path="/terms" element={<LegalRoute page="terms" />} />
      <Route path="/guidelines" element={<LegalRoute page="guidelines" />} />
      <Route path="/privacy" element={<LegalRoute page="privacy" />} />
      <Route path="/u/:handle" element={<ProfileRoute />} />
      <Route path="/trip/:id" element={<TripRoute />} />
      <Route path="/p/:id" element={<SharedPinRoute />} />
      <Route path="/t/:id" element={<SharedTripRoute />} />
      <Route path="/share" element={<ShareTargetRoute />} />
      <Route path="/signin" element={<SignInRoute />} />
      {MAP_LAB_ENABLED && <Route path="/dev/map-lab" element={<MapLab />} />}

      <Route path="/" element={<HomeRoute />} />

      <Route element={<TabsLayout />}>
        <Route path="/map" element={<MapRoute />} />
        <Route element={<RequireAuth />}>
          <Route path="/feed" element={<FeedRoute />} />
          <Route path="/plan" element={<PlanRoute />} />
          <Route path="/me" element={<MeRoute />} />
          <Route path="/me/settings" element={<SettingsRoute />} />
          <Route path="/notifications" element={<NotificationsRoute />} />
        </Route>
      </Route>

      <Route element={<RequireAuth />}>
        <Route path="/admin" element={<AdminRoute />} />
        <Route path="/hostels/apply" element={<HostelApplyRoute />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

/** Shows the loading screen, then the sign-in page or the signed-in route. */
function RequireAuth() {
  const { session, loading } = useSession();
  if (loading) return <LoadingPage onLoadingComplete={noop} />;
  if (!session) return <AuthPage />;
  return <Outlet />;
}

/** /signin?next=/map — the sign-in page, then back to where the guest was. */
function SignInRoute() {
  const { session, loading } = useSession();
  const [params] = useSearchParams();
  if (loading) return <LoadingPage onLoadingComplete={noop} />;
  if (session) return <Navigate to={safeNextPath(params.get("next"))} replace />;
  return <AuthPage />;
}

function LegalRoute({ page }: { page: "terms" | "guidelines" | "privacy" }) {
  const goBack = useGoBack();
  if (page === "terms") return <TermsPage onBack={goBack} />;
  if (page === "guidelines") return <GuidelinesPage onBack={goBack} />;
  return <PrivacyPage onBack={goBack} />;
}

function ProfileRoute() {
  const { handle = "" } = useParams();
  const goBack = useGoBack();
  // Handles are stored lowercase (DB CHECK); URLs are forgiving about case.
  return (
    <FeatureErrorBoundary featureName="Profile">
      <PublicProfilePage handle={handle.toLowerCase()} onBack={goBack} />
    </FeatureErrorBoundary>
  );
}

/**
 * The tab shell: the page above, the tab bar below (or the rail on the left
 * on wide screens). Pages inside scroll in <main>, so they use h-full /
 * min-h-full rather than the screen height.
 */
function TabsLayout() {
  return (
    <div className="h-[100dvh] flex flex-col lg:flex-row bg-lace overflow-hidden">
      <main className="relative flex-1 min-h-0 min-w-0 overflow-y-auto">
        <Suspense fallback={<LoadingPage onLoadingComplete={noop} />}>
          <Outlet />
        </Suspense>
      </main>
      <AppTabBar />
    </div>
  );
}

/** "/": the map is home once signed in; guests get the sign-in page. */
function HomeRoute() {
  const { session, loading } = useSession();
  const location = useLocation();
  if (loading) return <LoadingPage onLoadingComplete={noop} />;
  if (!session) return <AuthPage />;
  return <Navigate to="/map" replace state={location.state} />;
}

function PlanRoute() {
  return (
    <FeatureErrorBoundary featureName="Plan">
      <PlanPage />
    </FeatureErrorBoundary>
  );
}

/** The Profile tab: your own public profile, with a gear for settings. */
function MeRoute() {
  const navigate = useNavigate();
  const [handle, setHandle] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    getMyProfile()
      .then((p) => { if (!cancelled) setHandle(p.handle ?? null); })
      .catch(() => { if (!cancelled) setHandle(null); });
    return () => { cancelled = true; };
  }, []);
  if (handle === undefined) return <LoadingPage onLoadingComplete={noop} />;
  // No handle yet (very old accounts): settings is the useful page.
  if (handle === null) return <Navigate to="/me/settings" replace />;
  return (
    <FeatureErrorBoundary featureName="Profile">
      <PublicProfilePage handle={handle} onOpenSettings={() => navigate("/me/settings")} />
    </FeatureErrorBoundary>
  );
}

function SettingsRoute() {
  const navigate = useNavigate();
  return (
    <FeatureErrorBoundary featureName="Settings">
      <ProfilePage onBack={() => navigate("/me")} />
    </FeatureErrorBoundary>
  );
}

function MapRoute() {
  const location = useLocation();
  const [params] = useSearchParams();
  const { session } = useSession();
  const state = location.state as MapRouteState | null;
  const center = state?.center ?? null;
  const focusPinId = params.get("pin");
  const importRequest = params.get("import");
  const navigate = useNavigate();
  const [tourOpen, setTourOpen] = useState(shouldShowTour);
  const clearImport = useCallback(() => {
    navigate({ pathname: "/map", search: "" }, { replace: true, state: location.state });
  }, [navigate, location.state]);
  return (
    <FeatureErrorBoundary featureName="Map">
      <MapView
        initialCenter={center}
        locateUser={!!state?.locate}
        focusPinId={focusPinId}
        importRequest={importRequest}
        onImportHandled={clearImport}
      />
      {/* First-run tour, once, for signed-in people (not on a shared-pin link). */}
      {session && tourOpen && !focusPinId && !importRequest && (
        <div className="absolute inset-x-0 bottom-4 z-30 px-4 flex justify-center pointer-events-none">
          <div className="w-full max-w-[375px] pointer-events-auto">
            <FirstRunTour
              onOpenMap={() => setTourOpen(false)}
              onPlanTrip={() => {
                const planState: PlanRouteState = { openPlanner: true };
                navigate("/plan", { state: planState });
              }}
              onDone={() => setTourOpen(false)}
            />
          </div>
        </div>
      )}
    </FeatureErrorBoundary>
  );
}

/**
 * /p/:id and /t/:id are served by api/share/page on Vercel (link previews).
 * These routes only run when the app shell answers instead (installed PWA,
 * local dev).
 */
function SharedPinRoute() {
  const { id = "" } = useParams();
  return <Navigate to={pinMapPath(id)} replace />;
}

/** Batch 9: the share sheet lands here (manifest share_target → service worker). */
function ShareTargetRoute() {
  const [params] = useSearchParams();
  return <Navigate to={shareTargetDestination(params)} replace />;
}

function SharedTripRoute() {
  const { id = "" } = useParams();
  return <Navigate to={tripPath(id)} replace />;
}

function TripRoute() {
  const { id = "" } = useParams();
  const goBack = useGoBack();
  return (
    <FeatureErrorBoundary featureName="Trip">
      <ItineraryMapPage itineraryId={id} onBack={goBack} />
    </FeatureErrorBoundary>
  );
}

function FeedRoute() {
  const navigate = useNavigate();
  return (
    <FeatureErrorBoundary featureName="Feed">
      <FeedPage onOpenMap={() => navigate("/map")} />
    </FeatureErrorBoundary>
  );
}

function HostelApplyRoute() {
  const navigate = useNavigate();
  const goBack = useGoBack();
  return (
    <FeatureErrorBoundary featureName="Hostel accounts">
      <HostelApplyPage onBack={goBack} onOpenMap={() => navigate("/map")} />
    </FeatureErrorBoundary>
  );
}

function NotificationsRoute() {
  const navigate = useNavigate();
  const goBack = useGoBack();
  return (
    <FeatureErrorBoundary featureName="Notifications">
      <NotificationsPage
        onBack={goBack}
        onOpenMap={(center) => {
          const state: MapRouteState = { center: center ?? null };
          navigate("/map", { state });
        }}
      />
    </FeatureErrorBoundary>
  );
}

/**
 * /admin runs an is_admin check. Non-admins see the generic 404 so the route
 * does not reveal that admin tooling exists.
 */
function AdminRoute() {
  const { session } = useSession();
  const goBack = useGoBack();
  const userId = session?.user.id;
  // Keyed by user so a sign-in/out cycle re-checks.
  const [check, setCheck] = useState<{ userId?: string; ok: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    isCurrentUserAdmin().then((ok) => {
      if (!cancelled) setCheck({ userId, ok });
    });
    return () => { cancelled = true; };
  }, [userId]);

  if (!check || check.userId !== userId) return <LoadingPage onLoadingComplete={noop} />;
  if (!check.ok) return <NotFoundPage />;
  return (
    <FeatureErrorBoundary featureName="Admin">
      <AdminPage onBack={goBack} />
    </FeatureErrorBoundary>
  );
}
