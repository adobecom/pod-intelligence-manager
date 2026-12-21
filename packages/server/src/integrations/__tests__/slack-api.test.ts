import { afterEach, describe, expect, it, vi } from "vitest";
import { SlackApiError, SlackClient } from "../slack-api.js";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

describe("SlackClient", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts form-encoded args with a bearer token, JSON-encoding objects and dropping undefined", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true, ts: "1.0" }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await new SlackClient("xoxb-test").chat.postMessage({
      channel: "C123",
      text: "hi",
      thread_ts: undefined,
      blocks: [{ type: "section" }],
    });

    expect(res.ts).toBe("1.0");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://slack.com/api/chat.postMessage");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer xoxb-test");
    const body = init.body as URLSearchParams;
    expect(body.get("channel")).toBe("C123");
    expect(body.has("thread_ts")).toBe(false);
    expect(JSON.parse(body.get("blocks")!)).toEqual([{ type: "section" }]);
  });

  it("throws the Slack error name as the code when ok is false", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ ok: false, error: "invalid_auth" })));

    const err = await new SlackClient("bad").auth.test().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(SlackApiError);
    expect((err as SlackApiError).code).toBe("invalid_auth");
    expect((err as SlackApiError).data.error).toBe("invalid_auth");
  });

  it("surfaces 429 responses with retryAfter seconds instead of retrying", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 429, headers: { "retry-after": "7" } }));
    vi.stubGlobal("fetch", fetchMock);

    const err = await new SlackClient("t").conversations.history({ channel: "C1" }).catch((e: unknown) => e);

    expect((err as SlackApiError).code).toBe("ratelimited");
    expect((err as SlackApiError).retryAfter).toBe(7);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("maps other HTTP failures to an http_<status> code", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("down", { status: 503 })));

    const err = await new SlackClient("t").users.info({ user: "U1" }).catch((e: unknown) => e);

    expect((err as SlackApiError).code).toBe("http_503");
  });
});
