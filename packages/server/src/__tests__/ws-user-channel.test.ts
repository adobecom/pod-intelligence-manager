import { EventEmitter } from "node:events";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  sent: string[] = [];
  terminated = false;
  send(message: string) {
    this.sent.push(message);
  }
  ping() {}
  terminate() {
    this.terminated = true;
    this.readyState = 3;
  }
}

const asWs = (s: FakeSocket) => s as unknown as WebSocket;

let ws: typeof import("../ws/index.js");

beforeAll(async () => {
  vi.useFakeTimers();
  ws = await import("../ws/index.js");
});

afterAll(() => {
  vi.useRealTimers();
});

describe("user WebSocket channel", () => {
  it("delivers events only to the user's open sockets and drops closed ones", () => {
    const mine = new FakeSocket();
    const other = new FakeSocket();
    ws.addUserClient("u1", asWs(mine));
    ws.addUserClient("u2", asWs(other));

    ws.sendToUser("u1", { type: "invites_changed" });
    expect(mine.sent).toEqual([JSON.stringify({ type: "invites_changed" })]);
    expect(other.sent).toEqual([]);

    mine.emit("close");
    ws.sendToUser("u1", { type: "invites_changed" });
    expect(mine.sent).toHaveLength(1);
  });

  it("ignores sockets that closed before registration", () => {
    const closed = new FakeSocket();
    closed.readyState = 3;
    ws.addUserClient("u3", asWs(closed));
    expect(closed.listenerCount("close")).toBe(0);
  });

  it("terminates user sockets that stop answering heartbeats", () => {
    const silent = new FakeSocket();
    const healthy = new FakeSocket();
    ws.addUserClient("u4", asWs(silent));
    ws.addUserClient("u4", asWs(healthy));

    vi.advanceTimersByTime(60_000);
    healthy.emit("pong");
    vi.advanceTimersByTime(60_000);

    expect(silent.terminated).toBe(true);
    expect(healthy.terminated).toBe(false);
  });
});
