// Minimal Slack Web API client over fetch. Replaces @slack/web-api so the
// server does not ship axios. Covers only the methods PIM calls.

const SLACK_API_BASE = "https://slack.com/api/";
const DEFAULT_TIMEOUT_MS = 30_000;

type SlackArgs = Record<string, unknown>;

export interface SlackApiResponse {
  ok?: boolean;
  error?: string;
  response_metadata?: { next_cursor?: string; messages?: string[] };
  [key: string]: unknown;
}

export class SlackApiError extends Error {
  readonly code: string;
  readonly data: SlackApiResponse;
  /** Seconds to wait before retrying, when Slack rate-limited the call. */
  readonly retryAfter?: number;

  constructor(code: string, data: SlackApiResponse, retryAfter?: number) {
    super(`Slack API error: ${code}`);
    this.name = "SlackApiError";
    this.code = code;
    this.data = data;
    this.retryAfter = retryAfter;
  }
}

function encodeArgs(args: SlackArgs): URLSearchParams {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined) continue;
    form.append(key, typeof value === "object" && value !== null ? JSON.stringify(value) : String(value));
  }
  return form;
}

export interface SlackClientOptions {
  timeoutMs?: number;
}

export class SlackClient {
  constructor(
    private readonly token: string,
    private readonly options: SlackClientOptions = {},
  ) {}

  async call<T extends SlackApiResponse = SlackApiResponse>(method: string, args: SlackArgs = {}): Promise<T> {
    const res = await fetch(`${SLACK_API_BASE}${method}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: encodeArgs(args),
      signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    if (res.status === 429) {
      const header = res.headers.get("retry-after");
      const retryAfter = header === null ? Number.NaN : Number(header);
      throw new SlackApiError("ratelimited", { ok: false, error: "ratelimited" }, Number.isFinite(retryAfter) ? retryAfter : 1);
    }
    if (!res.ok) {
      throw new SlackApiError(`http_${res.status}`, { ok: false, error: `http_${res.status}` });
    }

    const data = (await res.json()) as T;
    if (!data.ok) throw new SlackApiError(data.error ?? "unknown_error", data);
    return data;
  }

  readonly auth = {
    test: (args: SlackArgs = {}) => this.call("auth.test", args),
  };

  readonly chat = {
    postMessage: (args: SlackArgs & { channel: string }) => this.call<SlackApiResponse & { ts?: string }>("chat.postMessage", args),
  };

  readonly conversations = {
    info: (args: SlackArgs & { channel: string }) => this.call("conversations.info", args),
    history: (args: SlackArgs & { channel: string }) => this.call("conversations.history", args),
    replies: (args: SlackArgs & { channel: string; ts: string }) => this.call("conversations.replies", args),
  };

  readonly search = {
    messages: (args: SlackArgs & { query: string }) =>
      this.call<SlackApiResponse & { messages?: { matches?: unknown[] } }>("search.messages", args),
  };

  readonly users = {
    info: (args: { user: string }) => this.call<SlackApiResponse & { user?: unknown }>("users.info", args),
    lookupByEmail: (args: { email: string }) => this.call<SlackApiResponse & { user?: unknown }>("users.lookupByEmail", args),
  };
}
