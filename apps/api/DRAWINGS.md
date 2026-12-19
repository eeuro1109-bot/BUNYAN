# Drawing review deployment

The static site uses PDF.js and IndexedDB. The original file, versions and evidence stay in the current browser profile. Clearing site data removes them. Download JSON to retain evidence separately. IndexedDB and the existing local BOQ are separate stores, not a shared approval service.

## Separate vision service

Use Node 24.14+ (24.x) and the pinned pnpm version. Run `pnpm install --frozen-lockfile` from the workspace root. Deploy the workspace source and dependencies on a private host. The service imports the shared drawing schema, prompt and validation package. Publishing the frontend alone does not deploy this process.

| Variable | Where | Purpose |
| --- | --- | --- |
| DRAWING_ORIGIN | Server | Exact frontend origin, no trailing slash or path. For the current Pages site use https://eeuro1109-bot.github.io |
| DRAWING_SIGNING_KEY | Server only | 32 random bytes encoded in 64 hexadecimal characters. Store in a secret manager or protected service environment. Rotation invalidates all passes. |
| DRAWING_LOCAL_MODEL | Server | Legacy Ollama model setting. DRAWING_MODEL takes precedence. |
| DRAWING_PORT | Server | Loopback port, default 8787 |
| BUNYAN_ENV | Server | Defaults to production. Only development allows an HTTP loopback frontend. |
| DRAWING_API_ORIGIN | Web build only | Exact public HTTPS origin of the reverse proxy. Leave empty for local text and manual review only. |

Never pass the signing key, model credentials or access passes into the web build. Never use public environment prefixes for secrets. Keep server configuration outside the checkout and restrict access to the service account.

## Local operation

For local inference install and start Ollama on loopback port 11434 with OLLAMA_NO_CLOUD=1 and a locally approved vision model. In a private server shell, set DRAWING_LOCAL_MODEL to its installed name. The following creates an ephemeral development signing key in that shell. Keep this shell open to issue passes.

```sh
export BUNYAN_ENV=development
export DRAWING_ORIGIN=http://localhost:5173
export DRAWING_SIGNING_KEY="$(openssl rand -hex 32)"
pnpm drawings:serve &
```

In a separate clean shell run `DRAWING_API_ORIGIN=http://127.0.0.1:8787 pnpm dev` and open http://localhost:5173. Loopback HTTP is for local development only.

## Authorization

An operator verifies user identity and project membership outside the app before issuing each pass. In the server environment set USER_ID and PROJECT_ID to the authorized identifiers. Use workspace for the current default BOQ project. The command prints a sensitive bearer pass valid for one hour. Run only on a trusted terminal and deliver it privately.

```sh
node apps/api/src/drawing-server.ts issue "$USER_ID" "$PROJECT_ID"
```

Enter the pass in Drawings and refresh provider status. The app keeps it in the current password field and does not write it to project storage. Reload to clear it. The server verifies the HMAC signature, expiration, frontend audience, drawing permission and project before accepting a health request or image. Identity headers are ignored. The pass grants inference only. The service cannot read stored projects. Treat any copied pass as usable until expiration or key rotation.

## Production

Run `pnpm drawings:serve` under a process supervisor with the server environment above. Terminate HTTPS at a reverse proxy on the same host. Forward POST and OPTIONS on /api/drawings and /api/drawings/health to the loopback listener. Preserve Origin, Authorization, Content-Type, Content-Length, X-Drawing-Project and X-Sheet-Page, X-Vision-Target, X-Vision-Consent and X-Request-Id. Buffer requests with a 12,000,000 byte limit, set a response timeout above the configured upstream timeout plus 35 seconds, rate limit by client address and disable logging of bodies and credentials. Let the service set CORS. Keep the listener and Ollama private. Use a dedicated frontend origin for sensitive work because browser origins cover all paths on the same host.

Set the public GitHub Actions repository variable DRAWING_API_ORIGIN to the HTTPS API origin and rerun Publish BUNYAN. A custom build can pass the same environment variable to pnpm build. No credentials go into Pages. The user confirms transmission to this origin before images are sent.

## Provider selection and consent

Set DRAWING_PROVIDER and DRAWING_MODEL on the server. Use an exact image-capable model ID with access to the listed endpoint and sufficient output capacity. No model is preselected in source. Restart the service after changing configuration.

| DRAWING_PROVIDER | Server credential | Model metadata and inference endpoints |
| --- | --- | --- |
| ollama (default) | None | Local /api/show and /api/chat |
| openai | OPENAI_API_KEY | OpenAI /v1/models and /v1/responses |
| gemini | GEMINI_API_KEY | Google /v1beta/models and generateContent. Omit the models/ prefix from the ID |
| anthropic | ANTHROPIC_API_KEY | Anthropic /v1/models and /v1/messages |

Use the server secret manager for credentials. Disable HTTP body/header logging and provider SDK debug logging. Cloud providers receive the selected PNG and extraction instructions. Check project permission, data residency, provider retention and charges before consenting. Local mode requires Ollama cloud access disabled.

DRAWING_MODELS is an optional comma-separated allowlist of provider/model pairs. Issue a project pass with an additional --admin argument only to authorized administrators. This enables choosing among allowlisted pairs for the current browser view. Changing the deployment default requires changing the server environment. Regular passes allow the default and optional DRAWING_FALLBACK pair only. Leave this variable empty to disable fallback. Each run pins the confirmed target. Switching to the alternate after an upstream error requires another confirmation and may incur additional charges. If declined, the app continues locally.

POST /api/drawings/health checks the authorized target without sending a drawing. When metadata cannot establish vision support, the UI labels it unverified until an explicitly authorized image request returns a valid result. That positive signal lasts five minutes per model and process. The shared JSON Schema is supplied to the connectors and responses are strictly parsed against its generating Zod schema. Invalid output never enters the register. Extend AIProvider and register a new factory in src/ai/registry.ts to add a provider.

## Limits and usage

| Server variable | Default | Range |
| --- | --- | --- |
| DRAWING_TIMEOUT_MS | 90000 | 1000–180000 |
| DRAWING_HEALTH_MS | 4500 | 500–15000 |
| DRAWING_MAX_OUTPUT_TOKENS | 8192 | 1–128000 |
| DRAWING_PAGES_PER_MINUTE | 6 | 1–120 |
| DRAWING_MAX_BYTES | 12000000 | 1024–12000000 |
| DRAWING_RETRIES | 1 | 0–2 |
| DRAWING_CONCURRENCY | 1 | 1–8 |

The provider client only retries explicit throttling within the deadline. A lost inference response is never automatically replayed. Browser backoff for local queue limits reuses the request ID. Accepted IDs are reserved for ten minutes per user and project. Share idempotency and rate limits at the gateway before running multiple replicas. The process also limits inbound connections to 180 requests per socket address per minute, health to 30 checks per user per minute and images to 10 MP.

Usage is shown for the last run, per page and provider. Request counts cover inference attempts, excluding health checks. Times include upload processing and provider delays. Missing responses have unknown usage. Gemini output reports candidate tokens. Cached or separately billed thinking usage suppresses estimates. DRAWING_PRICES is optional JSON keyed by exact provider/model. Each value requires numeric input and output USD per million tokens, a public HTTPS source URL and an ISO until expiration. Only enter operator-verified flat tariffs that cover image and text tokens at the same rate for the actual account and request size. Leave tiered or unverified pricing unset. Estimates are not invoices.

The PDF text index stores normalized source positions and row candidates. Automatic local element extraction requires explicit labels, such as C1 length=4m width=30cm height=3m count=2. Scans require manual review or the optional vision service. No pixel measurements are inferred. Enter metric coordinates on a common projected datum. Supply a calibration record for manually measured values. A tag must identify a physical instance or a distinct group within a floor across all sheets. Resolve repeated views before approval. Drawing transfer records engineering quantities with zero payable pending contractual review.

Earthwork adapters handle independent zones. Use actual excavation bottom dimensions, not nominal foundation sizes. Supply approved H:V values for sloped cuts. Trench input describes a straight single-pipe reach. Use the dedicated calculators for connected solids, stepped cuts, multiple strata or other complex scenarios. Enter only disjoint quantities and reconcile existing BOQ sources before transfer.

## Multi-resolution review

Deploy the matching web and API versions together. Forward the X-Vision-Region header unchanged. It carries normalized crop bounds and layout roles only. The health response advertises the processing version and output limits. Change the version when deploying an incompatible model revision or analysis prompt.

A normal run reads an overview first, then requests overlapping crops at the selected PDF resolution. Native images are cropped from the original bitmap. Higher resolutions can increase request count and provider charges. The client runs one request at a time and limits extra detail passes to eight per sheet. Every provider switch still requires separate consent.

Successful responses are cached locally in IndexedDB, scoped to project, session, file identity and hash, edition, provider, model, processing settings, page and region. Resume a cancelled run using the same settings and archive entry. Explicit page or region reanalysis bypasses that cache and can incur new charges. Clearing or replacing drawings removes their cached regions. Missing storage capacity can prevent reuse. All source locations are normalized to the original displayed sheet. They are not calibrated metric coordinates. Layout and confidence are model estimates, and require manual review.

## Engineering knowledge explorer

Open the explorer inside Drawings for a session. It builds an in-memory projection from the browser archive, the current spatial snapshot, the library and linked BOQ records. No drawing, graph, quantity or search term is sent to the permission endpoint. Drawing revisions are read on demand. Rebuild spatial links after changes to a sheet.

When DRAWING_API_ORIGIN is configured, POST /api/drawings/knowledge/access requires a valid signed drawing pass, the configured origin, the matching project and a session grant. Set DRAWING_KNOWLEDGE_ACL on the server to a JSON array of objects with string fields user and project and a sessions array of exact session IDs displayed in the explorer. Restart after permission changes. An empty or absent list denies access even for provider administrators. A grant expires within five minutes or with the pass, whichever comes first.

Without the API origin the explorer runs in local single-user mode. Use a separate protected browser profile per user. The server controls access to its endpoint and enables the configured explorer. It cannot protect pre-existing local IndexedDB or BOQ storage against someone with access to the same browser profile. Shared-device enforcement requires moving authoritative data behind authenticated server storage.

## Engineering validation and posting

Use the same Node 24 service, signed drawing pass, HTTPS proxy and DRAWING_API_ORIGIN build setting described above. Set DRAWING_VALIDATION_DB to an absolute SQLite file path in a private writable directory outside the checkout and public web root. Use a single persistent host and protect and back up its ledger. Add the boolean validate set to true only on the specific DRAWING_KNOWLEDGE_ACL user, project and session grants authorised to approve and post. Restart the service.

POST /api/drawings/validation requires consent in the web client. It sends session metadata, elements, evidence (including text excerpts) and spatial links to this server, without original files. Limits are 8 MiB, 300 drawings, 5,000 elements and 100 approvals or one posting per request. Approval and posting both run the shared rules and calculators. Reapprove after changing evidence, inputs or rules and after switching from local review. Without a configured endpoint, review is local and posting stays pending. Resubmit manually after configuration. A configured server that denies access or fails cannot be bypassed by the posting button.

The ledger records actor, timestamp, rule outcomes, fingerprints and duplicate claims. Deleting a local BOQ row does not release its claim. This service validates submitted records, not the completeness of a client-supplied session or the authenticity of source drawings. The BOQ itself remains browser-local. Engineering review remains necessary. Register specification rules on both builds only with a verified reference, edition, clause, scope, source and an applicability predicate. No code compliance or structural safety certificate is produced.
