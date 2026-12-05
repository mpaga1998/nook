import type { Pin } from "./pinTypes";
import { track } from "../../lib/analytics";
import { pinShareUrl } from "../../lib/navigation";
import { shareLink } from "../../lib/shareLink";

/**
 * Share a pin: the native share sheet where there is one (phones), otherwise
 * copy the link. The link (/p/:id) shows a preview card in chat apps.
 */
export async function sharePin(pin: Pick<Pin, "id" | "title">): Promise<void> {
  const method = await shareLink({ url: pinShareUrl(pin.id), title: pin.title, text: `${pin.title} on nook` });
  if (method) track("pin_shared", { method });
}
