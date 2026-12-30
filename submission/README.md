# ReelScribe directory submission materials

`plugin/` is the OpenAI submission package source. Its logo is generated from the existing ReelScribe app icon. It contains no credentials. From that directory, create the upload with `zip -r /tmp/reelscribe-plugin.zip .`.

[SIÁN Agency](https://sian-agency.online/) maintains ReelScribe. The [plugin manifest](plugin/.codex-plugin/plugin.json) names SIÁN OÜ as the publisher.

Version 2.4.0 exposes nine transcription tools. Batch and channel submissions require the additional `reelscribe:manage` scope. Downloads, library management, analytics and settings stay in the web app. The hosted server uses OAuth with Client ID Metadata Documents (CIMD).

The October 14, 2026 live checks covered the original six tools. They tested transcript retrieval, listing, search, URL validation, credits, duplicate reuse and error handling. They created no transcription jobs. The five positive and three negative cases in the current review plan still need separate verification.

Keep credentials, account details and verification records out of the repository and upload archive. Supply any required review access privately through the directory’s submission form.

`server.json` is the official MCP Registry submission. Its description stays within the Registry’s 100-character limit. Version **2.3.0 was published on October 26, 2026** (2.2.1 on October 15) with the remote Streamable HTTP endpoint `https://reelscribe.app/api/mcp` and namespace `io.github.rara-cyber/reelscribe`. An independent Registry API read confirmed the record is active and latest. This Registry listing does not imply approval in the Claude or ChatGPT directories. Future Registry releases use its CLI:

```
mcp-publisher login github
mcp-publisher publish
```

Run those commands from this directory for an authorized version update. Registry guide: https://modelcontextprotocol.io/registry/quickstart.

## Other directories (status October 24, 2026)

| Directory | Status | How |
|---|---|---|
| Claude directory | Approved October 14 as community connector, **not yet published** | Publish at https://claude.ai/admin-settings/directory/submissions/reelscribe |
| Official MCP Registry | Live, 2.3.0 | `mcp-publisher` (above) |
| Glama | Auto-listed: server `rara-cyber/reelscribe-mcp-server` and connector `io.github.rara-cyber/reelscribe` | Commit the root `glama.json` to claim the server |
| PulseMCP | Not listed; submissions paused since September 3, 2026 | None needed: it ingests the Official Registry when it reopens |
| Smithery | Not listed, deliberately | Accounts and proxying shut down October 31, 2026 (https://smithery.ai/future); revisit its curated directory after that |
| mcp.so | Not listed; skipped for now (submission costs $39 one-time) | https://mcp.so/submit if reach there ever matters |
| awesome-mcp-servers | PR open: https://github.com/punkpeye/awesome-mcp-servers/pull/16715 | Section 🎥 Multimedia Process |
| Agensi | Live, free: https://www.agensi.io/skills/reelscribe-transcripts | Free skill, `agensi/` (below); edit via the listing's Update button, not a new submission |
| awesome-remote-mcp-servers | PR open: https://github.com/jaw9c/awesome-remote-mcp-servers/pull/1622 | Marked `OAuth2.1 🔐` (no DCR) |
| TensorBlock awesome-mcp-servers | PR open: https://github.com/TensorBlock/awesome-mcp-servers/pull/4467 | `docs/multimedia-processing.md` |
| mcpservers.org | Submitted October 24, free plan (review up to 2 weeks) | Contact hello@reelscribe.app |
| Gemini CLI extensions | Root `gemini-extension.json` (local stdio + API key setting) and repo topic `gemini-cli-extension` | Crawler indexes the default branch, so it goes live after this branch merges. Hosted OAuth is unusable there: Gemini CLI requires DCR |
| Docker MCP Catalog | Not submitted | Docker's gateway requires DCR (https://github.com/docker/mcp-gateway/issues/602); the hosted OAuth would fail. Revisit if DCR is enabled in Clerk or that issue ships |
| Cline MCP Marketplace | Not filed yet | Form requires confirming Cline installs from `llms-install.md`; test in Cline first, then file at https://github.com/cline/mcp-marketplace/issues/new?template=mcp-server-submission.yml with `submission/cline/logo.png` |
| ChatGPT / Codex plugin directory | [Plugin manifest](plugin/.codex-plugin/plugin.json) | Use the [OpenAI portal](https://platform.openai.com/plugins) to submit the `plugin/` ZIP and demo link. |

Listing copy:

- **Short (≤100):** Transcribe social videos, selected comments, URL batches and Instagram channels.
- **Long:** ReelScribe turns Instagram Reels, TikTok, YouTube and Facebook video URLs into transcripts from any MCP client. Nine tools: transcribe a video (optionally with top comments), batch URL lists, transcribe 1–50 reels from an Instagram channel, track jobs, and read, list and search saved transcripts. Hosted OAuth endpoint `https://reelscribe.app/api/mcp`, or local stdio via `npx -y reelscribe-mcp-server` with an API key. 25 free credits at sign-up, then 1 credit per video.
- **awesome-mcp-servers line:**
  `- [rara-cyber/reelscribe-mcp-server](https://github.com/rara-cyber/reelscribe-mcp-server) [![rara-cyber/reelscribe-mcp-server MCP server](https://glama.ai/mcp/servers/rara-cyber/reelscribe-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/rara-cyber/reelscribe-mcp-server) 📇 ☁️ 🏠 - Transcribe Instagram Reels, TikTok, YouTube and Facebook videos by URL, with optional top comments, URL batches and Instagram channel transcription.`

## Agensi

`agensi/reelscribe-transcripts/` is a free SKILL.md for https://www.agensi.io/sell. Unlike `plugin/skills/`, it carries its own setup steps, because Agensi buyers install it without the plugin's `.mcp.json`. Keep the tool guidance in both files in step. `gemini-extension.json` and `llms-install.md` at the repo root also carry setup steps, and the manifest's `version` must match `package.json`. Upload: `cd agensi && zip -r /tmp/reelscribe-transcripts.zip reelscribe-transcripts`.
