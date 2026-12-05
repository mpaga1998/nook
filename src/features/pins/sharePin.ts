import { toast } from "sonner";
import type { Pin } from "./pinTypes";
import { track } from "../../lib/analytics";
import { pinShareUrl } from "../../lib/navigation";

/**
 * Share a pin: the native share sheet where there is one (phones), otherwise
 * copy the link. The link (/p/:id) shows a preview card in chat apps.
 */
export async function sharePin(pin: Pick<Pin, "id" | "title">): Promise<void> {
  const url = pinShareUrl(pin.id);
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: pin.title, text: `${pin.title} on nook`, url });
      track("pin_shared", { method: "native" });
      return;
    } catch (err) {
      // The user closed the share sheet: nothing to do.
      if (err instanceof DOMException && err.name === "AbortError") return;
      // Anything else (not allowed here): fall back to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    track("pin_shared", { method: "copy" });
    toast.success("Link copied");
  } catch {
    toast.error("Couldn't copy the link.");
  }
}
