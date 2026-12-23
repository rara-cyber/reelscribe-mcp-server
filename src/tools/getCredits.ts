import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as defaultApi from "../client.js";
import type { ApiClient } from "../client.js";
import { toolApiError } from "../toolError.js";
import type { Credits, Retention } from "../client.js";

const tierNames: Record<string, string> = {
  free: "Free",
  creator: "Creator ($9.99/mo)",
  agency: "Agency ($24.99/mo)",
  enterprise: "Enterprise ($59.99/mo)",
};

/**
 * The 30-day retention policy was retracted before enforcement. Do not
 * surface its stale deletion timestamps while the backend rollout catches up.
 * Unknown or missing metadata must not be represented as a verified mode.
 */
function summarizeRetention(r: Retention | null | undefined) {
  const current = r?.mode === "unlimited";
  const retired = r?.mode === "rolling" || r?.mode === "lapsing";
  const policy = "Saved transcriptions are kept until you delete them or close your account, on every plan.";
  return {
    mode: current ? "unlimited" : null,
    summary: current ? policy : retired
      ? "The API returned retired retention metadata. " + policy
      : "Retention information was not returned by the API.",
    retentionDays: null,
    deletesAfter: null,
    policyDate: null,
  };
}

export function buildCreditsPayload(result: Credits) {
  const capped = result.storageUsedCapped;
  const retention = result.retention;

  return {
    credits: result.credits,
    tier: tierNames[result.tier] || result.tier,
    subscriptionStatus: result.subscriptionStatus,
    library: {
      completedTranscriptions: result.storageUsed,
      // The API answers this with a bounded probe rather than a full count, so
      // the number is a floor once the probe fills up.
      isCapped: capped,
      ...(capped
        ? {
            note:
              `The real number of completed transcriptions is HIGHER than ` +
              `${result.storageUsed} — the API stops counting at that point. ` +
              `Report it as "${result.storageUsed}+", never as an exact total.`,
          }
        : {}),
    },
    // Keep the published response keys, but do not echo withdrawn expiry dates.
    retention: summarizeRetention(retention),
    purchaseCreditsUrl: "https://reelscribe.app/pricing",
  };
}

export function register(server: McpServer, api: ApiClient = defaultApi, showPurchaseLink = true) {
  server.tool(
    "get_credits",
    "Check your ReelScribe credit balance, subscription tier, how many completed " +
      "transcriptions are stored, and how long they are kept. Each transcription " +
      "costs 1 credit. There is no storage quota or routine transcript expiry. " +
      "See `retention` for details. `library.completedTranscriptions` " +
      "is a bounded count: when `library.isCapped` is true the real number is " +
      "higher than the returned count.",
    {},
    { title: "Check credits and retention", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async () => {
      try {
        const result = await api.getCredits();

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ ...buildCreditsPayload(result), ...(!showPurchaseLink ? { tier: result.tier, purchaseCreditsUrl: undefined } : {}) }, null, 2),
            },
          ],
        };
      } catch (err) {
        throw toolApiError(err, "API_ERROR");
      }
    }
  );
}
