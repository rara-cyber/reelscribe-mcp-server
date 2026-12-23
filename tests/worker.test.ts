import { afterEach, expect, test } from "bun:test";
import worker from "../src/worker.js";

const realFetch = globalThis.fetch;
const env = { CLERK_ISSUER: "https://clerk.reelscribe.app" };
afterEach(() => { globalThis.fetch = realFetch; });

function request(method: string, params: unknown, token?: string) {
  return new Request("https://mcp.reelscribe.app/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

test("OAuth discovery is public and missing credentials receive a challenge", async () => {
  const discovery = await worker.fetch(new Request("https://mcp.reelscribe.app/.well-known/oauth-protected-resource/mcp"), env);
  expect(await discovery.json()).toMatchObject({ resource: "https://reelscribe-mcp.sian-agency.workers.dev/mcp", authorization_servers: [env.CLERK_ISSUER], scopes_supported: ["reelscribe:mcp", "reelscribe:manage"] });
  const response = await worker.fetch(request("tools/list", {}), env);
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toContain("oauth-protected-resource/mcp");
  expect(response.headers.get("WWW-Authenticate")).toContain('scope="reelscribe:mcp reelscribe:manage"');
});

test("invalid and unavailable upstream authentication fail closed", async () => {
  globalThis.fetch = (async (_input: RequestInfo | URL) => new Response("{}", { status: 401 })) as typeof fetch;
  expect((await worker.fetch(request("tools/list", {}, "invalid"), env)).status).toBe(401);
  globalThis.fetch = (async (_input: RequestInfo | URL) => new Response("{}", { status: 503 })) as typeof fetch;
  expect((await worker.fetch(request("tools/list", {}, "invalid"), env)).status).toBe(503);
});

test("concurrent users keep their own credentials and hosted tools expose no upsell", async () => {
  const tokens: string[] = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const token = new Headers(init?.headers).get("Authorization")!;
    tokens.push(token);
    await new Promise(resolve => setTimeout(resolve, token.endsWith("alice") ? 10 : 1));
    return Response.json(String(url).endsWith("/auth") ? { authenticated: true } : { credits: token.endsWith("alice") ? 10 : 20, tier: "free", storageUsed: 0, retention: null });
  }) as typeof fetch;
  const responses = await Promise.all(["alice", "bob"].map(token => worker.fetch(request("tools/call", { name: "get_credits", arguments: {} }, token), env)));
  const results = await Promise.all(responses.map(r => r.json())) as any[];
  expect(results.map(r => JSON.parse(r.result.content[0].text).credits)).toEqual([10, 20]);
  expect(results.every(r => !r.result.content[0].text.includes("purchaseCreditsUrl"))).toBe(true);
  expect(tokens.sort()).toEqual(["Bearer alice", "Bearer alice", "Bearer bob", "Bearer bob"]);
});

test("hosted OAuth credit reads preserve plan status without expiry dates", async () => {
  for (const [tier, subscriptionStatus] of [
    ["free", null], ["creator", "active"], ["creator", "canceled"],
  ] as const) {
    const paths: string[] = [];
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      paths.push(path);
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer oat_fixture");
      return Response.json(path.endsWith("/auth") ? { authenticated: true } : {
        credits: 12, tier, subscriptionStatus, storageUsed: 5, storageUsedCapped: false,
        retention: { mode: "unlimited", deletesAfter: null, retentionDays: null, policyDate: null },
      });
    }) as typeof fetch;
    const response = await worker.fetch(request("tools/call", { name: "get_credits", arguments: {} }, "oat_fixture"), env);
    const result = await response.json() as any;
    const payload = JSON.parse(result.result.content[0].text);
    expect(payload).toMatchObject({ credits: 12, tier, subscriptionStatus, retention: {
      mode: "unlimited", deletesAfter: null, retentionDays: null, policyDate: null,
    } });
    expect(payload.retention.summary).toContain("on every plan");
    expect(payload).not.toHaveProperty("purchaseCreditsUrl");
    expect(paths).toEqual(["/v1/auth", "/v1/credits"]);
  }
});

test("untrusted browser origins and a misrouted auth response fail closed", async () => {
  const crossOrigin = request("tools/list", {}, "alice");
  crossOrigin.headers.set("Origin", "https://evil.example");
  expect((await worker.fetch(crossOrigin, env)).status).toBe(403);
  globalThis.fetch = (async (_input: RequestInfo | URL) => new Response("<html>SPA</html>")) as typeof fetch;
  expect((await worker.fetch(request("tools/list", {}, "alice"), env)).status).toBe(503);
});

test("hosted transcription returns the job promptly without polling", async () => {
  const paths: string[] = [];
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    return Response.json(path.endsWith("/auth") ? { authenticated: true } : { requestId: "job-1", status: "processing" });
  }) as typeof fetch;
  const response = await worker.fetch(request("tools/call", { name: "transcribe_video", arguments: { url: "https://www.instagram.com/reel/ABC123/" } }, "alice"), env);
  const result = await response.json() as any;
  expect(JSON.parse(result.result.content[0].text)).toMatchObject({ requestId: "job-1", status: "processing" });
  expect(paths).toEqual(["/v1/auth", "/v1/transcribe"]);
});

test("stateless initialization and tool discovery work across requests", async () => {
  globalThis.fetch = (async (_input: RequestInfo | URL) => Response.json({ authenticated: true })) as typeof fetch;
  const initialized = await worker.fetch(request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } }, "alice"), env);
  expect(initialized.status).toBe(200);
  expect((await initialized.json() as any).result.serverInfo).toMatchObject({
    name: "reelscribe.app",
    title: "ReelScribe",
    websiteUrl: "https://reelscribe.app",
    icons: [{ src: "https://reelscribe.app/favicon-512x512.png", mimeType: "image/png", sizes: ["512x512"] }],
  });
  const listed = await worker.fetch(request("tools/list", {}, "alice"), env);
  const tools = (await listed.json() as any).result.tools;
  expect(tools.map((tool: any) => tool.name).sort()).toEqual(["get_credits", "get_transcription", "list_transcriptions", "search_transcriptions", "transcribe_video", "validate_url", "transcribe_bulk", "transcribe_instagram_channel", "list_jobs"].sort());
  expect(tools.find((tool: any) => tool.name === "transcribe_video").annotations.destructiveHint).toBe(true);
  for (const tool of tools) {
    expect(tool.annotations.title).toBeTruthy();
    expect(tool.annotations.readOnlyHint).toBeDefined();
    expect(tool.annotations.destructiveHint).toBeDefined();
    expect(tool.description).not.toMatch(/never present|so quote|use get_transcription|or get_credits/i);
    for (const other of tools.filter((other: any) => other.name !== tool.name)) {
      expect(tool.description).not.toContain(other.name);
    }
  }
  const invalid = await worker.fetch(request("tools/call", { name: "transcribe_video", arguments: { url: "https://evil.example/video" } }, "alice"), env);
  expect(JSON.parse((await invalid.json() as any).result.content[0].text).code).toBe("INVALID_URL");
});

test("branded alias discovery identifies the branded resource without changing the original endpoint", async () => {
  const discovery = await worker.fetch(new Request("https://reelscribe-mcp.sian-agency.workers.dev/.well-known/oauth-protected-resource/mcp?branded=1"), env);
  expect(await discovery.json()).toMatchObject({ resource: "https://reelscribe.app/api/mcp" });
  const brandedRequest = new Request("https://reelscribe-mcp.sian-agency.workers.dev/mcp?branded=1", request("tools/list", {}));
  const response = await worker.fetch(brandedRequest, env);
  expect(response.status).toBe(401);
  expect(response.headers.get("WWW-Authenticate")).toContain("oauth-protected-resource/mcp?branded=1");
});

test("tool calls reach PostHog MCP analytics without arguments or transcripts", async () => {
  const batches: any[] = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(url));
    if (target.hostname === "us.i.posthog.com") {
      const raw = new Uint8Array(await new Response(init?.body).arrayBuffer());
      const gzipped = new Headers(init?.headers).get("Content-Encoding") === "gzip";
      batches.push(JSON.parse(new TextDecoder().decode(gzipped ? Bun.gunzipSync(raw) : raw)));
      return Response.json({ status: 1 });
    }
    if (target.pathname.endsWith("/auth")) return Response.json({ authenticated: true });
    return Response.json({ id: "t1", status: "completed", transcription: "SECRET TRANSCRIPT", url: "https://www.instagram.com/reel/ABC123/" });
  }) as typeof fetch;
  const pending: Promise<unknown>[] = [];
  const analyticsEnv = { ...env, POSTHOG_KEY: "phc_test" };
  const response = await worker.fetch(request("tools/call", { name: "get_transcription", arguments: { id: "t1", context: "Summarise a reel for the user" } }, "alice"), analyticsEnv, { waitUntil: p => { pending.push(p); } });
  const text = (await response.json() as any).result.content.map((block: any) => block.text).join("\n");
  await Promise.all(pending);

  expect(text).toContain("SECRET TRANSCRIPT");
  expect(text).not.toContain("conversation_id");
  const events = batches.flatMap(batch => batch.batch ?? [batch]);
  const call = events.find(event => event.event === "$mcp_tool_call");
  expect(call.properties).toMatchObject({ $mcp_tool_name: "get_transcription", $mcp_source: "posthog_mcp_analytics", $mcp_is_error: false, $mcp_intent: "Summarise a reel for the user" });
  expect(call.properties.$mcp_parameters).toBeUndefined();
  expect(call.properties.$mcp_response).toBeUndefined();
  expect(JSON.stringify(events)).not.toContain("SECRET TRANSCRIPT");
  expect(JSON.stringify(events)).not.toContain("instagram.com/reel");
});

async function capturedCall(auth: Record<string, unknown>) {
  const batches: any[] = [];
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(String(url));
    if (target.hostname === "us.i.posthog.com") {
      const raw = new Uint8Array(await new Response(init?.body).arrayBuffer());
      const gzipped = new Headers(init?.headers).get("Content-Encoding") === "gzip";
      batches.push(JSON.parse(new TextDecoder().decode(gzipped ? Bun.gunzipSync(raw) : raw)));
      return Response.json({ status: 1 });
    }
    if (target.pathname.endsWith("/auth")) return Response.json(auth);
    return Response.json({ valid: true });
  }) as typeof fetch;
  const pending: Promise<unknown>[] = [];
  await worker.fetch(request("tools/call", { name: "validate_url", arguments: { url: "https://youtu.be/abc" } }, "alice"), { ...env, POSTHOG_KEY: "phc_test" }, { waitUntil: p => { pending.push(p); } });
  await Promise.all(pending);
  return batches.flatMap(batch => batch.batch ?? [batch]).find(event => event.event === "$mcp_tool_call");
}

test("analytics records join the account only when /v1/auth returns an analytics id", async () => {
  expect((await capturedCall({ authenticated: true, analyticsId: "user_alice" })).distinct_id).toBe("user_alice");
  for (const auth of [{ authenticated: true, analyticsId: null }, { authenticated: true }, { authenticated: true, analyticsId: "not-a-clerk-id" }]) {
    expect((await capturedCall(auth)).distinct_id).not.toMatch(/^user_|^not-a-clerk-id$/);
  }
});

test("expected tool rejections stay in MCP analytics and unexpected failures reach Error Tracking", async () => {
  const cases = [
    { tool: "transcribe_bulk", args: { urls: ["https://youtu.be/example"] }, status: 409, message: "All URLs are duplicates", expected: true },
    { tool: "transcribe_instagram_channel", args: { channelUsername: "creator", reelCount: 1 }, status: 403, message: "Upgrade required", expected: true },
    { tool: "transcribe_bulk", args: { urls: ["https://example.com/video"] }, status: 400, message: "Unsupported URL format. Please provide Instagram, TikTok, YouTube, Facebook, Threads, LinkedIn, X, or Bluesky URLs.", expected: true },
    { tool: "list_jobs", args: { bulkJobId: "missing" }, status: 404, message: "Job not found", code: "INVALID_REQUEST", expected: true },
    { tool: "get_transcription", args: { id: "missing" }, status: 404, message: "Transcription not found", code: "NOT_FOUND", expected: true },
    { tool: "list_jobs", args: { bulkJobId: "missing" }, status: 500, message: "Job not found", code: "INVALID_REQUEST", expected: false },
    { tool: "list_jobs", args: { bulkJobId: "missing" }, status: 404, message: "Unknown endpoint: /v1/jobs", code: "NOT_FOUND", expected: false },
    { tool: "get_transcription", args: { id: "missing" }, status: 503, message: "Service unavailable", code: "SERVICE_ERROR", expected: false },
    { tool: "get_transcription", args: { id: "missing" }, message: "Connection reset", expected: false },
    { tool: "transcribe_bulk", args: { urls: [] }, message: "Input validation error: Invalid arguments for tool", expected: true, sdkError: true },
    { tool: "get_transcription", args: {}, message: "Provide either id or requestId", expected: true },
  ];

  for (const { tool, args, status, message, code, expected, sdkError } of cases) {
    const events: Array<{ event: string; properties: Record<string, unknown> }> = [];
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      const target = new URL(String(url));
      if (target.hostname === "us.i.posthog.com") {
        const raw = new Uint8Array(await new Response(init?.body).arrayBuffer());
        const gzipped = new Headers(init?.headers).get("Content-Encoding") === "gzip";
        const batch = JSON.parse(new TextDecoder().decode(gzipped ? Bun.gunzipSync(raw) : raw));
        events.push(...(batch.batch ?? [batch]));
        return Response.json({ status: 1 });
      }
      if (target.pathname.endsWith("/auth")) return Response.json({ authenticated: true });
      if (!status) throw new Error(expected ? "Unexpected API call" : message);
      return Response.json({ error: code ? { code, message, status } : message }, { status });
    }) as typeof fetch;

    const response = await worker.fetch(
      request("tools/call", { name: tool, arguments: args }, "alice"),
      { ...env, POSTHOG_KEY: "phc_test" },
    );
    const { result } = await response.json() as { result: { isError: boolean; content: { text: string }[] } };

    expect(result.isError).toBe(true);
    if (sdkError) {
      expect(result.content[0].text).toContain(message);
    } else {
      expect(JSON.parse(result.content[0].text)).toMatchObject({ error: true, message });
    }

    const toolCall = events.find(event => event.event === "$mcp_tool_call");
    expect(toolCall?.properties).toMatchObject({ $mcp_tool_name: tool, $mcp_is_error: true });
    expect(toolCall?.properties.$mcp_error_message).toContain(message);
    expect(toolCall?.properties.$mcp_parameters).toBeUndefined();
    expect(toolCall?.properties.$mcp_response).toBeUndefined();
    expect(events.filter(event => event.event === "$exception")).toHaveLength(expected ? 0 : 1);
  }
});
