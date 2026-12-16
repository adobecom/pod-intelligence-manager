const STORAGE_KEY = "pim.pendingInviteId";
const INVITE_ID_RE = /^inv_[A-Za-z0-9-]{1,64}$/;
const ACCEPT_PATH_RE = /^\/accept\/([^/]+)\/?$/;
const DAY_MS = 864e5;

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function sessionStore(): KeyValueStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function isInviteId(value: string | null | undefined): value is string {
  return typeof value === "string" && INVITE_ID_RE.test(value);
}

export function inviteIdFromPath(pathname: string): string | null {
  const match = ACCEPT_PATH_RE.exec(pathname);
  if (!match) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return isInviteId(id) ? id : null;
}

export function invitePath(inviteId: string): string {
  return `/accept/${encodeURIComponent(inviteId)}`;
}

/**
 * Keep the invite across the IMS sign-in round trip. IMS may return to a
 * different URL than the one the user opened, so the id is resumed from here.
 */
export function rememberPendingInvite(inviteId: string, storage = sessionStore()): void {
  if (!isInviteId(inviteId)) return;
  try {
    storage?.setItem(STORAGE_KEY, inviteId);
  } catch {
    // private mode or quota: the invite link still works when reopened
  }
}

export function peekPendingInvite(storage = sessionStore()): string | null {
  try {
    const value = storage?.getItem(STORAGE_KEY) ?? null;
    return isInviteId(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingInvite(storage = sessionStore()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function takePendingInvite(storage = sessionStore()): string | null {
  const value = peekPendingInvite(storage);
  clearPendingInvite(storage);
  return value;
}

export function inviteExpiryLabel(expiresAt: string | null | undefined, now: Date = new Date()): string | null {
  if (!expiresAt) return null;
  const expires = Date.parse(expiresAt);
  if (Number.isNaN(expires)) return null;
  const remaining = expires - now.getTime();
  if (remaining <= 0) return "Expired";
  const days = Math.ceil(remaining / DAY_MS);
  if (days <= 1) return "Expires within a day";
  return `Expires in ${days} days`;
}
