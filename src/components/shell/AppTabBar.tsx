import { useEffect, useState, type ComponentType } from "react";
import { NavLink, useLocation } from "react-router";
import { MapTrifold, Newspaper, Sparkle, UserCircle, type IconProps } from "@phosphor-icons/react";
import { LogoMark } from "../ui";
import { useSession } from "../../lib/session";
import { countUnread } from "../../features/notifications/notificationsApi";

type Tab = { to: string; label: string; Icon: ComponentType<IconProps>; also?: string[] };

const TABS: Tab[] = [
  { to: "/map", label: "Explore", Icon: MapTrifold },
  { to: "/feed", label: "Feed", Icon: Newspaper },
  { to: "/plan", label: "Plan", Icon: Sparkle },
  { to: "/me", label: "Profile", Icon: UserCircle, also: ["/notifications"] },
];

/** Unread notifications for the Profile tab's badge; refreshes on focus and navigation. */
function useUnreadCount(): number {
  const { session } = useSession();
  const { pathname } = useLocation();
  const [unread, setUnread] = useState(0);
  const signedIn = !!session;
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    const refresh = () => {
      countUnread()
        .then((n) => { if (!cancelled) setUnread(n); })
        .catch(() => { /* badge is best-effort */ });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [signedIn, pathname]);
  return signedIn ? unread : 0;
}

/**
 * Main navigation: a bottom tab bar on phones and tablets, a left rail on
 * wide screens (lg and up).
 */
export function AppTabBar() {
  const unread = useUnreadCount();
  const { pathname } = useLocation();

  return (
    <nav
      aria-label="Main"
      className="shrink-0 order-last lg:order-first z-20 bg-surface border-t border-black/[0.06] pb-[env(safe-area-inset-bottom)] lg:w-24 lg:border-t-0 lg:border-r lg:py-4"
    >
      <div className="hidden lg:flex justify-center mb-6" aria-hidden="true">
        <LogoMark className="h-9 w-auto text-brand" />
      </div>
      <ul className="m-0 p-0 list-none flex lg:flex-col lg:gap-1">
        {TABS.map(({ to, label, Icon, also }) => {
          const badge = to === "/me" && unread > 0 ? unread : 0;
          const extraActive = also?.some((p) => pathname.startsWith(p)) ?? false;
          return (
            <li key={to} className="flex-1 lg:flex-none">
              <NavLink
                to={to}
                aria-label={badge ? `${label} (${badge} unread notifications)` : undefined}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-0.5 min-h-[56px] lg:min-h-[64px] lg:mx-2 lg:rounded-2xl no-underline transition-colors ${
                    isActive || extraActive ? "text-brand-700 lg:bg-brand-50" : "text-muted hover:text-ink"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span className="relative inline-flex">
                      <Icon size={24} weight={isActive || extraActive ? "fill" : "regular"} aria-hidden="true" />
                      {badge > 0 && (
                        <span
                          aria-hidden="true"
                          className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-peach-700 text-white text-[10px] font-bold leading-4 text-center"
                        >
                          {badge > 99 ? "99+" : badge}
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] font-semibold leading-tight">{label}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
