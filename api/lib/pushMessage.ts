/**
 * Batch 11: what a push says, and whether the recipient wants it.
 * Pure functions so they are unit-tested without web-push or Supabase.
 */

export type PushKind = 'like' | 'bookmark' | 'comment' | 'follow';

export interface PushSettings {
  push_like: boolean;
  push_bookmark: boolean;
  push_comment: boolean;
  push_follow: boolean;
}

export interface PushPayload {
  title: string;
  body: string;
  /** Same-site path the notification opens. */
  url: string;
  /** Replaces an older push about the same thing instead of stacking. */
  tag: string;
}

export const DEFAULT_PUSH_SETTINGS: PushSettings = {
  push_like: true,
  push_bookmark: true,
  push_comment: true,
  push_follow: true,
};

export function wantsPush(kind: string, settings: PushSettings | null | undefined): kind is PushKind {
  const s = settings ?? DEFAULT_PUSH_SETTINGS;
  switch (kind) {
    case 'like': return s.push_like;
    case 'bookmark': return s.push_bookmark;
    case 'comment': return s.push_comment;
    case 'follow': return s.push_follow;
    default: return false;
  }
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function pushMessage(input: {
  kind: PushKind;
  actorName: string;
  actorHandle?: string | null;
  pinId?: string | null;
  pinTitle?: string | null;
}): PushPayload {
  const actor = clip(input.actorName || 'Someone', 40);
  const pin = clip(input.pinTitle || 'your pin', 60);
  const pinUrl = input.pinId ? `/map?pin=${encodeURIComponent(input.pinId)}` : '/notifications';
  switch (input.kind) {
    case 'like':
      return { title: 'nook', body: `${actor} liked ${pin}`, url: pinUrl, tag: `like:${input.pinId}` };
    case 'bookmark':
      return { title: 'nook', body: `${actor} saved ${pin} to their map`, url: pinUrl, tag: `bookmark:${input.pinId}` };
    case 'comment':
      return { title: 'nook', body: `${actor} commented on ${pin}`, url: pinUrl, tag: `comment:${input.pinId}` };
    case 'follow':
      return {
        title: 'nook',
        body: `${actor} started following you`,
        url: input.actorHandle ? `/u/${encodeURIComponent(input.actorHandle)}` : '/notifications',
        tag: 'follow',
      };
  }
}
