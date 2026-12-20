import { useEffect, useState } from "react";
import { DeviceMobile, Export } from "@phosphor-icons/react";
import {
  installHintKind,
  markInstallHintDismissed,
  onInstallPromptChange,
  promptInstall,
  type InstallKind,
} from "../../lib/installHint";
import { track } from "../../lib/analytics";

/**
 * Batch 9: a small card on home suggesting to install nook. On Android the
 * installed app also appears in the share sheet, so TikTok and Instagram
 * posts can be sent straight to nook.
 */
export function InstallHint() {
  const [kind, setKind] = useState<InstallKind>(() => installHintKind());

  useEffect(() => onInstallPromptChange(() => setKind(installHintKind())), []);

  if (!kind) return null;

  const dismiss = () => {
    markInstallHintDismissed();
    setKind(null);
  };

  const install = async () => {
    const accepted = await promptInstall();
    track("app_install_prompt", { accepted });
    if (accepted) dismiss();
    else setKind(installHintKind());
  };

  return (
    <section
      aria-label="Install nook"
      className="w-full max-w-[375px] rounded-2xl bg-white/90 px-4 py-3 flex items-start gap-3 shadow-[0_4px_16px_rgba(0,0,0,0.06)]"
    >
      <DeviceMobile size={22} className="text-brand-700 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className="m-0 text-sm font-semibold text-dusk">Add nook to your home screen</p>
        {kind === "prompt" ? (
          <p className="m-0 mt-0.5 text-xs text-sand-600 leading-relaxed">
            It opens like an app, keeps your saved trips offline, and shows up when you share a TikTok or Instagram post.
          </p>
        ) : (
          <p className="m-0 mt-0.5 text-xs text-sand-600 leading-relaxed">
            Tap <strong>Share</strong> <Export size={14} className="inline align-[-2px]" aria-hidden="true" /> in Safari, then <strong>Add to Home Screen</strong>. It opens like an app and keeps your saved trips offline.
          </p>
        )}
        <div className="flex gap-2 mt-2">
          {kind === "prompt" && (
            <button
              type="button"
              onClick={() => void install()}
              className="px-3 py-1.5 rounded-full border-none bg-brand-700 text-white text-xs font-semibold cursor-pointer min-h-[32px]"
            >
              Install
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="px-3 py-1.5 rounded-full border border-black/[0.15] bg-white text-sand-700 text-xs font-semibold cursor-pointer min-h-[32px]"
          >
            Not now
          </button>
        </div>
      </div>
    </section>
  );
}
