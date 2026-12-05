import { toast } from "sonner";

export type ShareMethod = "native" | "copy";

/**
 * Share a link: the native share sheet where there is one (phones),
 * otherwise copy it. Resolves with how it was shared, or null when the user
 * closed the sheet or copying failed.
 */
export async function shareLink(opts: { url: string; title: string; text?: string }): Promise<ShareMethod | null> {
  const { url, title, text } = opts;
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text: text ?? title, url });
      return "native";
    } catch (err) {
      // The user closed the share sheet: nothing to do.
      if (err instanceof DOMException && err.name === "AbortError") return null;
      // Anything else (not allowed here): fall back to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
    return "copy";
  } catch {
    toast.error("Couldn't copy the link.");
    return null;
  }
}
