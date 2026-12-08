import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, get } from "node:http";
import os from "node:os";
import path from "node:path";
import test, { afterEach, beforeEach } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const reservation = createServer();
reservation.listen(0, "localhost");
await once(reservation, "listening");
const address = reservation.address();
assert.ok(address && typeof address !== "string");
process.env.PIM_CALLBACK_PORT = String(address.port);
await new Promise<void>((resolve, reject) => {
  reservation.close((error) => error ? reject(error) : resolve());
});
process.env.PIM_API_URL = "http://pim.test";
process.env.PIM_IMS_CLIENT_ID = "test-client";
process.env.PIM_IMS_CLIENT_SECRET = "";
process.env.PIM_IMS_ENV = "stg1";

const { registerAuthTools } = await import("../src/auth-tools.ts");
const api = await import("../src/api.ts");

function resultText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  assert.ok(Array.isArray(result.content));
  const text = result.content.find((item) => item.type === "text");
  assert.ok(text && typeof text.text === "string");
  return text.text;
}

function requestCallback(url: URL): Promise<{ status: number | undefined; body: string }> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { body += chunk; });
      response.on("error", reject);
      response.on("end", () => resolve({ status: response.statusCode, body }));
    }).on("error", reject);
  });
}

let home: string;
let originalHome: string | undefined;
let client: Client;
let server: McpServer;

beforeEach(async (t) => {
  originalHome = process.env.HOME;
  home = mkdtempSync(path.join(os.tmpdir(), "pim-mcp-login-"));
  process.env.HOME = home;
  api._resetOrgSelectionForTests();
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === "http://pim.test/api/cli-config" || url === "http://pim.test/api/health") {
      return Response.json({ auth_mode: "ims" });
    }
    if (url === "https://ims-na1-stg1.adobelogin.com/ims/token/v3") {
      assert.equal(new URLSearchParams(String(init?.body)).get("code"), "test-code");
      return Response.json({ access_token: "test-token", expires_in: 3600 });
    }
    if (url === "https://ims-na1-stg1.adobelogin.com/ims/profile/v1?client_id=test-client") {
      return Response.json({ email: "test@example.com" });
    }
    if (url === "http://pim.test/api/me") {
      return Response.json({ orgs: [] });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });

  server = new McpServer({ name: "auth-test", version: "1.0.0" });
  registerAuthTools(server);
  client = new Client({ name: "auth-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
});

afterEach(async () => {
  await client.close();
  await server.close();
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
  rmSync(home, { recursive: true, force: true });
});

async function runAuthCallback(params: Record<string, string>) {
  const authentication = await client.callTool({ name: "authenticate", arguments: {} });
  assert.ok(!authentication.isError, resultText(authentication));
  const body: { auth_url: string } = JSON.parse(resultText(authentication));
  const authUrl = new URL(body.auth_url);
  const callback = new URL(authUrl.searchParams.get("redirect_uri")!);
  callback.searchParams.set("state", authUrl.searchParams.get("state")!);
  for (const [key, value] of Object.entries(params)) {
    callback.searchParams.set(key, value);
  }
  const completion = client.callTool({
    name: "complete_authentication",
    arguments: { timeout_seconds: 5 },
  });
  const response = await requestCallback(callback);
  return { response, completion: await completion };
}

for (const error of [
  "<script>alert(1)</script>",
  '<img src=x onerror="alert(1)">',
  "access_denied",
]) {
  test(`does not reflect OAuth error ${error} into HTML`, async () => {
    const result = await runAuthCallback({ error });

    assert.equal(result.response.status, 400);
    assert.ok(result.response.body.includes("Adobe IMS returned an error. You can close this tab."));
    assert.ok(!result.response.body.includes(error));
    assert.equal(result.completion.isError, true);
    assert.ok(resultText(result.completion).includes(`IMS authorization error: ${error}`));
  });
}

test("still exchanges a valid callback code and saves credentials", async () => {
  const result = await runAuthCallback({ code: "test-code" });

  assert.equal(result.response.status, 200);
  assert.ok(result.response.body.includes("You're signed in to PIM."));
  assert.ok(!result.completion.isError, resultText(result.completion));
  const credentials = JSON.parse(readFileSync(path.join(home, ".pim", "credentials.json"), "utf8"));
  assert.equal(credentials.access_token, "test-token");
  assert.equal(credentials.email, "test@example.com");
});
