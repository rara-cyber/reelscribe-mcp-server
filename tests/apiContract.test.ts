/**
 * End-to-end tool tests against a stubbed ReelScribe v1 API.
 *
 * These drive the real registered MCP tools over an in-memory transport rather
 * than calling the payload builders directly, so a tool description and the
 * string a model actually receives are both covered. The regression they exist
 * to pin is the 1.0.5 behaviour: `Found ${result.total} transcription(s)`, where
 * `total` became the PAGE length on 2026-07-31 — an agent asking "how many
 * transcriptions do I have?" was told 100 by a library of 2,000, confidently and
 * undetectably.
 */

import { describe, expect, test, afterEach } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { register as registerList } from "../src/tools/listTranscriptions.js";
import { register as registerCredits } from "../src/tools/getCredits.js";
import { register as registerSearch } from "../src/tools/searchTranscriptions.js";
import type { Transcription } from "../src/client.js";

const realFetch = globalThis.fetch;
process.env.REELSCRIBE_API_KEY ??= "rs_" + "0".repeat(32);

interface Call {
  url: string;
}

/** Stub the API with one canned JSON body; returns the requests that were made. */
function stubApi(body: unknown): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push({ url: String(input) });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

async function connect(
  register: (server: McpServer) => void
): Promise<Client> {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  register(server);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);
  return client;
}

async function callTool(
  register: (server: McpServer) => void,
  name: string,
  args: Record<string, unknown> = {}
): Promise<{ text: string; json: any }> {
  const client = await connect(register);
  const result: any = await client.callTool({ name, arguments: args });
  const text: string = result.content[0].text;
  return { text, json: JSON.parse(text) };
}

function row(i: number, transcriptChars = 4_000): Transcription {
  return {
    id: `t${i}`,
    requestId: `r${i}`,
    url: `https://www.instagram.com/reel/ABC${i}/`,
    platform: "instagram",
    status: "completed",
    transcription: "x".repeat(transcriptChars),
    createdAt: 1_760_000_000_000 + i,
    completedAt: 1_760_000_000_500 + i,
    caption: null,
    hashtags: null,
    mentions: null,
    comments: null,
    owner: "someone",
    duration: 30,
    stats: null,
    segments: null,
    thumbnailUrl: null,
    videoTimestamp: null,
    errorMessage: null,
    errorType: null,
  };
}

describe("list_transcriptions: topic filters", () => {
  test("sends topic, subTopic and owner to the API and shows the topic", async () => {
    const seen = stubApi({
      transcriptions: [{ ...row(0), topic: "money", subTopic: "Investing" }, row(1)],
      total: 2,
      nextCursor: null,
      hasMore: false,
    });
    const { json } = await callTool(registerList, "list_transcriptions", { topic: "money", subTopic: "Investing", owner: "Gary" });

    const sent = new URL(seen.at(-1)!.url).searchParams;
    expect([sent.get("topic"), sent.get("subTopic"), sent.get("owner")]).toEqual(["money", "Investing", "Gary"]);
    expect(json.transcriptions[0]).toMatchObject({ topic: "money", subTopic: "Investing" });
    expect(json.transcriptions[1]).toMatchObject({ topic: null, subTopic: null });
  });
});

// ---------------------------------------------------------------------------
// The page-vs-total regression
// ---------------------------------------------------------------------------

describe("list_transcriptions: a page is never reported as a total", () => {
  /** Exactly what the live API returns for a library larger than one page. */
  const PAGE_OF_A_LARGER_LIBRARY = {
    transcriptions: Array.from({ length: 100 }, (_, i) => row(i)),
    // `total` is the PAGE length. 1.0.5 rendered this as the library total.
    total: 100,
    nextCursor: "cursor-page-2",
    hasMore: true,
  };

  test("never states a total when more pages exist", async () => {
    stubApi(PAGE_OF_A_LARGER_LIBRARY);
    const { text, json } = await callTool(registerList, "list_transcriptions");

    // The exact 1.0.5 string, and any close relative of it.
    expect(text).not.toContain("Found 100 transcription");
    expect(text).not.toMatch(/Found \d+ transcription/);
    // `total` must not appear as a field name at all — it is the trap.
    expect(json).not.toHaveProperty("total");
    expect(Object.keys(json)).not.toContain("total");

    // The unknown must be surfaced as unknown, not omitted.
    expect(json.libraryTotal).toBeNull();
    expect(json.returned).toBe(100);
    expect(json.hasMore).toBe(true);
    expect(json.nextCursor).toBe("cursor-page-2");
    expect(json.summary).toContain("not the full library");
    expect(json.notes.join(" ")).toContain("does not report a library total");
  });

  test("no number in the payload can be read as a library size", async () => {
    stubApi(PAGE_OF_A_LARGER_LIBRARY);
    const { json } = await callTool(registerList, "list_transcriptions");

    // Every top-level number must be either the page size or explicitly page-scoped.
    const numericFields = Object.entries(json).filter(
      ([, v]) => typeof v === "number"
    );
    expect(numericFields.map(([k]) => k).sort()).toEqual(["returned"]);
  });

  test("states a total only when the response provably covers everything", async () => {
    stubApi({
      transcriptions: [row(1, 10), row(2, 10)],
      total: 2,
      nextCursor: null,
      hasMore: false,
    });
    const { json } = await callTool(registerList, "list_transcriptions");

    expect(json.libraryTotal).toBe(2);
    expect(json.returned).toBe(2);
    expect(json.hasMore).toBe(false);
    expect(json.summary).toContain("all 2 transcription(s)");
  });

  test("a last page reached by cursor is still not a total", async () => {
    stubApi({
      transcriptions: [row(1, 10)],
      total: 1,
      nextCursor: null,
      hasMore: false,
    });
    // `cursor` set means earlier pages exist that this response cannot see.
    const { json } = await callTool(registerList, "list_transcriptions", {
      cursor: "cursor-page-2",
    });

    expect(json.libraryTotal).toBeNull();
    expect(json.summary).toContain("not the full library");
  });

  test("the tool description warns against reading a page as a count", async () => {
    const client = await connect(registerList);
    const { tools } = await client.listTools();
    const description = tools.find(
      (t) => t.name === "list_transcriptions"
    )!.description!;

    expect(description).toContain("ONE PAGE");
    expect(description).toContain("does not report a library");
    expect(description.toLowerCase()).toContain("nextcursor");
  });

  test("sends cursor and a bounded limit to the API", async () => {
    const calls = stubApi({
      transcriptions: [],
      total: 0,
      nextCursor: null,
      hasMore: false,
    });
    await callTool(registerList, "list_transcriptions", {
      cursor: "abc",
      limit: 50,
      status: "completed",
    });

    const url = new URL(calls[0].url);
    expect(url.searchParams.get("cursor")).toBe("abc");
    expect(url.searchParams.get("limit")).toBe("50");
    expect(url.searchParams.get("status")).toBe("completed");
  });

  test("defaults to a page size rather than whatever the API defaults to", async () => {
    const calls = stubApi({
      transcriptions: [],
      total: 0,
      nextCursor: null,
      hasMore: false,
    });
    await callTool(registerList, "list_transcriptions");
    expect(new URL(calls[0].url).searchParams.get("limit")).toBe("20");
  });

  test("transcripts are previewed, with the full length reported", async () => {
    stubApi({
      transcriptions: [row(1, 4_000)],
      total: 1,
      nextCursor: null,
      hasMore: false,
    });
    const { json } = await callTool(registerList, "list_transcriptions");

    const item = json.transcriptions[0];
    expect(item.transcriptPreview).toHaveLength(500);
    expect(item.transcriptChars).toBe(4_000);
    expect(item.transcriptTruncated).toBe(true);
    expect(json.notes.join(" ")).toContain("get_transcription");
  });
});

// ---------------------------------------------------------------------------
// Credits: the post-2026-07-31 shape
// ---------------------------------------------------------------------------

describe("get_credits: retention replaces the retired storage quota", () => {
  const LIVE_SHAPE = {
    credits: 12,
    tier: "free",
    subscriptionStatus: null,
    storageUsed: 2_000,
    storageUsedCapped: true,
    storageLimit: -1,
    retention: {
      mode: "rolling",
      deletesAfter: null,
      retentionDays: 30,
      policyDate: Date.UTC(2026, 6, 31),
    },
  };

  test("reports a capped count as a floor, never as an exact total", async () => {
    stubApi(LIVE_SHAPE);
    const { json } = await callTool(registerCredits, "get_credits");

    expect(json.library.completedTranscriptions).toBe(2_000);
    expect(json.library.isCapped).toBe(true);
    expect(json.library.note).toContain("HIGHER than 2000");
    expect(json.library.note).toContain('"2000+"');
  });

  test("omits the caveat when the count is exact", async () => {
    stubApi({ ...LIVE_SHAPE, storageUsed: 7, storageUsedCapped: false });
    const { json } = await callTool(registerCredits, "get_credits");

    expect(json.library.completedTranscriptions).toBe(7);
    expect(json.library.isCapped).toBe(false);
    expect(json.library.note).toBeUndefined();
  });

  for (const [tier, subscriptionStatus] of [
    ["free", null], ["creator", "active"], ["creator", "canceled"],
  ] as const) {
    test(`current metadata: ${tier}/${subscriptionStatus}`, async () => {
      const calls = stubApi({ ...LIVE_SHAPE, tier, subscriptionStatus, retention: {
        mode: "unlimited", deletesAfter: null, retentionDays: null, policyDate: null,
      } });
      const { text, json } = await callTool(registerCredits, "get_credits");
      expect(json.retention).toEqual({
        mode: "unlimited",
        summary: "Saved transcriptions are kept until you delete them or close your account, on every plan.",
        retentionDays: null, deletesAfter: null, policyDate: null,
      });
      expect(json.subscriptionStatus).toBe(subscriptionStatus);
      expect(json.credits).toBe(12);
      expect(json).not.toHaveProperty("storage");
      expect(text).not.toContain("storageLimit");
      expect(calls.map(c => new URL(c.url).pathname)).toEqual(["/v1/credits"]);
    });
  }

  for (const mode of ["rolling", "lapsing"] as const) {
    test(`retired ${mode} metadata never implies deletion during rollout`, async () => {
      stubApi({ ...LIVE_SHAPE, retention: {
        ...LIVE_SHAPE.retention, mode, deletesAfter: Date.UTC(2026, 8, 1),
      } });
      const { json } = await callTool(registerCredits, "get_credits");
      expect(json.retention.mode).toBeNull();
      expect(json.retention.summary).toContain("retired retention metadata");
      expect(json.retention.summary).toContain("on every plan");
      expect(json.retention.deletesAfter).toBeNull();
      expect(json.retention.policyDate).toBeNull();
      expect(json.retention.retentionDays).toBeNull();
    });
  }

  test("missing metadata does not manufacture a verified mode", async () => {
    stubApi({ ...LIVE_SHAPE, retention: null });
    const { json } = await callTool(registerCredits, "get_credits");
    expect(json.retention.mode).toBeNull();
    expect(json.retention.summary).toContain("not returned");
  });

});

// ---------------------------------------------------------------------------
// Search: a bounded search is not proof about the library
// ---------------------------------------------------------------------------

describe("search_transcriptions: a miss is scoped, not absolute", () => {
  test("a miss says what was actually searched", async () => {
    stubApi({ transcriptions: [], total: 0 });
    const { json } = await callTool(registerSearch, "search_transcriptions", {
      url: "https://www.instagram.com/reel/ZZZ/",
    });

    expect(json.found).toBe(false);
    expect(json.message).toContain("bounded window");
    expect(json.message).toContain("older match may exist");
  });

  test("a hit reports how many matches came back, not a library count", async () => {
    stubApi({ transcriptions: [row(1, 10), row(2, 10)], total: 2 });
    const { json } = await callTool(registerSearch, "search_transcriptions", {
      url: "instagram.com/reel/ABC",
    });

    expect(json.found).toBe(true);
    expect(json.matchesReturned).toBe(2);
    expect(json.transcription.id).toBe("t1");
    expect(json.otherMatches).toHaveLength(1);
    expect(json).not.toHaveProperty("total");
    expect(json.note).toContain("not proof about the whole library");
  });
});

import { validateUrl as validateNewPlatform } from "../src/validators.js";
test("new platforms validate with the API's own normalisation", () => {
  expect(validateNewPlatform("https://twitter.com/a/status/42?s=20")).toMatchObject({ valid: true, platform: "x", normalizedUrl: "https://x.com/a/status/42" });
  expect(validateNewPlatform("https://www.threads.net/@nasa/post/DeMqtuYgkaL")).toMatchObject({ valid: true, platform: "threads" });
  expect(validateNewPlatform("https://www.linkedin.com/posts/a_b-activity-7439430699750674432-x")).toMatchObject({
    valid: true, platform: "linkedin", normalizedUrl: "https://www.linkedin.com/feed/update/urn:li:activity:7439430699750674432/",
  });
  expect(validateNewPlatform("https://bsky.app/profile/theonion.com/post/3myf")).toMatchObject({ valid: true, platform: "bluesky" });
  expect(validateNewPlatform("https://www.linkedin.com/in/someone").valid).toBe(false);
});
