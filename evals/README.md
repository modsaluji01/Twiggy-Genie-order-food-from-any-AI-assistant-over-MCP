# Twiggy Genie — Automated Evaluation Suite (`evals/`)

Reproducible end-to-end evaluation and adversarial security harness executing all **40 official user intents** (`dataset/intents.json`) against real PostgreSQL (`PGlite`), Fastify Commerce API, remote Streamable HTTP MCP server (`/mcp`), and TrustShield policy enforcement.

## Run

```bash
npm run eval
```

To run a subset:

```powershell
$env:EVAL_LIMIT="25"; npm run eval
```

Structured JSON output (zero secrets, zero raw JWTs, zero `confirmationId`s) is written to:

`evals/results/latest-report.json`

## Honest metrics note

When no `LLM_API_KEY` is configured, `npm run eval` executes in **`deterministic-mcp-e2e`** mode and reports `measuredLlmTokens: null` and `measuredLlmCostUsd: null` rather than fabricating LLM token counts. Projected live cost estimates are stored separately under `estimatedLlmCostProjectionIfLive`.
