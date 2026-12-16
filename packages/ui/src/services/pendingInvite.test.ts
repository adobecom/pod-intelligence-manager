import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inviteExpiryLabel,
  inviteIdFromPath,
  invitePath,
  peekPendingInvite,
  rememberPendingInvite,
  takePendingInvite,
} from "./pendingInvite";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

test("inviteIdFromPath accepts only invite ids on the accept route", () => {
  const id = "inv_14e55a36-49f7-4916-aec6-b1ff8c4e6c4f";
  assert.equal(inviteIdFromPath(`/accept/${id}`), id);
  assert.equal(inviteIdFromPath(`/accept/${id}/`), id);
  assert.equal(inviteIdFromPath("/accept/"), null);
  assert.equal(inviteIdFromPath("/accept/not-an-invite"), null);
  assert.equal(inviteIdFromPath("/accept/inv_x/extra"), null);
  assert.equal(inviteIdFromPath("/accept/%E0%A4%A"), null);
  assert.equal(inviteIdFromPath(`/project/${id}`), null);
});

test("invitePath round-trips through inviteIdFromPath", () => {
  assert.equal(inviteIdFromPath(invitePath("inv_abc-123")), "inv_abc-123");
});

test("a remembered invite is resumed once", () => {
  const storage = memoryStorage();
  rememberPendingInvite("inv_abc", storage);
  assert.equal(peekPendingInvite(storage), "inv_abc");
  assert.equal(takePendingInvite(storage), "inv_abc");
  assert.equal(takePendingInvite(storage), null);
});

test("invalid stored values are ignored", () => {
  const storage = memoryStorage();
  rememberPendingInvite("javascript:alert(1)", storage);
  assert.equal(peekPendingInvite(storage), null);
  storage.setItem("pim.pendingInviteId", "../../evil");
  assert.equal(peekPendingInvite(storage), null);
});

test("inviteExpiryLabel describes the remaining time", () => {
  const now = new Date("2026-01-10T12:00:00.000Z");
  assert.equal(inviteExpiryLabel(null, now), null);
  assert.equal(inviteExpiryLabel("not a date", now), null);
  assert.equal(inviteExpiryLabel("2026-01-10T11:00:00.000Z", now), "Expired");
  assert.equal(inviteExpiryLabel("2026-01-10T20:00:00.000Z", now), "Expires within a day");
  assert.equal(inviteExpiryLabel("2026-01-24T12:00:00.000Z", now), "Expires in 14 days");
});
