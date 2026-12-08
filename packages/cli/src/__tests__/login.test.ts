import { get } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerLoginCommand } from "../commands/login.js";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));

vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  spawn: mocks.spawn,
}));

interface CallbackResponse {
  status: number | undefined;
  contentType: string | undefined;
  body: string;
}

function requestCallback(url: URL): Promise<CallbackResponse> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { body += chunk; });
      response.on("error", reject);
      response.on("end", () => resolve({
        status: response.statusCode,
        contentType: response.headers["content-type"],
        body,
      }));
    }).on("error", reject);
  });
}

describe("login callback", () => {
  let home: string;

  beforeEach(() => {
    home = mkdtempSync(path.join(os.tmpdir(), "pim-cli-login-"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("PIM_CALLBACK_PORT", "0");
    vi.stubEnv("PIM_IMS_CLIENT_ID", "test-client");
    vi.stubEnv("PIM_IMS_CLIENT_SECRET", "");
    vi.stubEnv("PIM_IMS_ENV", "stg1");
    mocks.spawn.mockReset();
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`CLI exited with ${code}`);
    });
    vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
      if (input === "http://pim.test/api/cli-config") {
        return Response.json({ auth_mode: "ims" });
      }
      if (input === "https://ims-na1-stg1.adobelogin.com/ims/token/v3") {
        expect(new URLSearchParams(String(init?.body)).get("code")).toBe("test-code");
        return Response.json({ access_token: "test-token", expires_in: 3600 });
      }
      if (input === "https://ims-na1-stg1.adobelogin.com/ims/profile/v1?client_id=test-client") {
        return Response.json({ email: "test@example.com" });
      }
      throw new Error(`Unexpected fetch: ${input}`);
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  async function runLoginCallback(params: Record<string, string>) {
    let response: Promise<CallbackResponse> | undefined;
    mocks.spawn.mockImplementation((_command: string, args: string[]) => {
      const authUrl = new URL(args[0]);
      const callback = new URL(authUrl.searchParams.get("redirect_uri")!);
      callback.searchParams.set("state", authUrl.searchParams.get("state")!);
      for (const [key, value] of Object.entries(params)) {
        callback.searchParams.set(key, value);
      }
      response = requestCallback(callback);
      return { unref() {} };
    });

    const program = new Command().option("--server <url>", "Server URL", "http://pim.test");
    registerLoginCommand(program);
    const error: unknown = await program.parseAsync(["login"], { from: "user" })
      .then(() => undefined, (reason: unknown) => reason);
    expect(response).toBeDefined();
    return { response: await response!, error };
  }

  it.each([
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    "access_denied",
  ])("does not reflect OAuth error %s into HTML", async (error) => {
    const result = await runLoginCallback({ error });

    expect(result.error).toEqual(new Error("CLI exited with 1"));
    expect(result.response.status).toBe(400);
    expect(result.response.contentType).toBe("text/html");
    expect(result.response.body).toContain("Adobe IMS returned an error. You can close this tab.");
    expect(result.response.body).not.toContain(error);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`IMS authorization error: ${error}`));
  });

  it("still exchanges a valid callback code and saves credentials", async () => {
    const result = await runLoginCallback({ code: "test-code" });

    expect(result.error).toBeUndefined();
    expect(result.response.status).toBe(200);
    expect(result.response.body).toContain("You're signed in to PIM.");
    expect(JSON.parse(readFileSync(path.join(home, ".pim", "credentials.json"), "utf8")))
      .toMatchObject({ access_token: "test-token", email: "test@example.com" });
  });
});
