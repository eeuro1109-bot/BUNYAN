# Drawing review deployment

The static site uses PDF.js and IndexedDB. The original file, versions and evidence stay in the current browser profile. Clearing site data removes them. Download JSON to retain evidence separately. IndexedDB and the existing local BOQ are separate stores, not a shared approval service.

## Separate vision service

Use Node 24.14+ (24.x) and the pinned pnpm version. Run `pnpm install --frozen-lockfile` from the workspace root. Deploy the workspace source and dependencies on a private host. The service imports the shared drawing schema, prompt and validation package. Publishing the frontend alone does not deploy this process.

| Variable | Where | Purpose |
| --- | --- | --- |
| DRAWING_ORIGIN | Server | Exact frontend origin, no trailing slash or path. For the current Pages site use https://eeuro1109-bot.github.io |
| DRAWING_SIGNING_KEY | Server only | 32 random bytes encoded in 64 hexadecimal characters. Store in a secret manager or protected service environment. Rotation invalidates all passes. |
| DRAWING_LOCAL_MODEL | Server | Installed vision model name in Ollama on 127.0.0.1 port 11434. An unset model returns unconfigured. |
| DRAWING_PORT | Server | Loopback port, default 8787 |
| BUNYAN_ENV | Server | Defaults to production. Only development allows an HTTP loopback frontend. |
| DRAWING_API_ORIGIN | Web build only | Exact public HTTPS origin of the reverse proxy. Leave empty for local text and manual review only. |

Never pass the signing key, model credentials or access passes into the web build. Never use public environment prefixes for secrets. Keep server configuration outside the checkout and restrict access to the service account.

## Local operation

Install and start Ollama with a locally approved vision model. In a private server shell, set DRAWING_LOCAL_MODEL to its installed name. The following creates an ephemeral development signing key in that shell. Keep this shell open to issue passes.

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

Run `pnpm drawings:serve` under a process supervisor with the server environment above. Terminate HTTPS at a reverse proxy on the same host. Forward POST and OPTIONS on /api/drawings and /api/drawings/health to the loopback listener. Preserve Origin, Authorization, Content-Type, Content-Length, X-Drawing-Project and X-Sheet-Page. Buffer requests with a 12,000,000 byte limit, set a response timeout above 90 seconds, rate limit by client address and disable logging of bodies and credentials. Let the service set CORS. Keep the listener and Ollama private. Use a dedicated frontend origin for sensitive work because browser origins cover all paths on the same host.

Set the public GitHub Actions repository variable DRAWING_API_ORIGIN to the HTTPS API origin and rerun Publish BUNYAN. A custom build can pass the same environment variable to pnpm build. No credentials go into Pages. The user confirms transmission to this origin before images are sent.

POST /api/drawings/health checks authorization and Ollama /api/show for the configured model and vision capability. This checks availability, not the quality of inference. The client rechecks before upload. Server limits per process are 180 requests per socket address per minute, 30 health checks and six page requests per user per minute, one active image, 10 MP per PNG and 90 seconds per inference. For multiple replicas enforce shared quotas at the gateway. Failed pages retain text fallback or manual review. Cloud adapters must implement AIProvider.health and extract, honor cancellation and load provider credentials only in the service environment.

The PDF text index stores normalized source positions and row candidates. Automatic local element extraction requires explicit labels, such as C1 length=4m width=30cm height=3m count=2. Scans require manual review or the optional vision service. No pixel measurements are inferred. Enter metric coordinates on a common projected datum. Supply a calibration record for manually measured values. A tag must identify a physical instance or a distinct group within a floor across all sheets. Resolve repeated views before approval. Drawing transfer records engineering quantities with zero payable pending contractual review.

Earthwork adapters handle independent zones. Use actual excavation bottom dimensions, not nominal foundation sizes. Supply approved H:V values for sloped cuts. Trench input describes a straight single-pipe reach. Use the dedicated calculators for connected solids, stepped cuts, multiple strata or other complex scenarios. Enter only disjoint quantities and reconcile existing BOQ sources before transfer.
