# Unshell

Unshell helps an analyst trace UK company ownership, inspect the evidence behind relationships and follow changes over time. It accepts a UK company number or a PDF. React calls Express, which owns access control and persistence. FastAPI runs the LangGraph investigation pipeline.

## Working with a case

1. Sign in to open the dashboard or run a temporary guest investigation. Guest investigations are not archived.
2. Enter a company number or upload an unlocked PDF. The progress indicator follows the active pipeline stages.
3. Explore the map. Filter by entity, jurisdiction, risk or tag. Select a link to see the supporting source, highlight a path or collapse a branch. Companies House share bands are estimates. An incomplete saved case can accept additional PDF evidence as a new version.
4. Open **Ask / Review** to search the case, record a note, escalate, reject or approve. Analyst decisions stay separate from automated recommendations. Approval is disabled for unresolved ownership or incomplete screening.
5. **Export report** opens a printable report including the graph, evidence, warnings and review history. Use the browser’s **Save as PDF** option. **Save SVG** exports the map separately.
6. **Watch** a saved registry case to compare ownership, shares, risk and screening daily or on demand. While Express is running, a worker checks for due companies every minute. Changed results create a new case. The dashboard retains the last ten change summaries per watch. Removing a watch stops monitoring and removes its summaries.

The dashboard also lists recent activity, pending reviews, high scores and potential sanctions matches. Each investigator has a private archive.

## Local deployment with Docker Compose

Use Docker Compose v2. Copy the example, generate a random secret, then set the relevant provider credentials in the root .env file.

```sh
cp .env.example .env
openssl rand -hex 32
```

Set JWT_SECRET to the generated value. After configuration, start the stack.

```sh
docker compose up --build --wait
curl -fsS http://127.0.0.1:8080/api/ready
```

Open [Unshell](http://127.0.0.1:8080). Only the web container publishes a loopback port. MongoDB uses a persistent volume. Run `docker compose down` to stop the stack and keep the data. The Compose file is intended for a local machine. For hosting, use TLS, authenticated database access, backups, appropriate retention rules, and a private network for the API and worker. Keep a single FastAPI worker for process-local progress.

## Configuration and data handling

| Setting | Purpose |
| --- | --- |
| JWT_SECRET | At least 32 random characters in production. Development uses an ephemeral key if unset. Existing sessions must sign in again after this upgrade. |
| COMPANIES_HOUSE_API_KEY | Required for live UK investigations and watchlist refreshes. Obtain one from [Companies House](https://developer.company-information.service.gov.uk/). |
| GEMINI_API_KEY, NVIDIA_API_KEY, OPENROUTER_API_KEY | PDF analysis tries configured providers in that order. Set only providers approved to receive the documents. |
| ASSISTANT_API_KEY, ASSISTANT_MODEL | Optional Gemini evidence selection. The analyst must enable it in the case assistant. Local search works without it. |
| ai-service/data/sanctions.db | Optional read-only SQLite snapshot with table sdn_list and column name. The operator supplies and refreshes it. |
| ai-service/data/known_addresses.db | Optional local address list with table shell_addresses and column address_text. |

The PDF limit is 50 MB, 50 pages and 14 MiB of rendered images. Page images are sent to the configured extraction providers. Fallbacks can process fewer pages and return a warning. Raw PDFs are not stored in MongoDB. Extracted names, relationships, evidence excerpts and notes can contain sensitive information. The optional Gemini assistant sends the question and selected case fields including evidence excerpts. It can select existing facts only. The application validates the returned IDs and displays the associated sources.

### Interpreting results

The service follows direct controllers and one more layer of UK corporate controllers with usable registration numbers. Coverage varies by filing and registry. It screens linked individual owner names against the local OFAC snapshot. A name candidate requires analyst review. A missing, empty or unreadable database is unavailable. No automatic list refresh or other sanctions coverage is implied.

Scores use heuristic indicators with bands of 0–29, 30–64, 65–94 and 95–100. Unresolved chains, model-extracted evidence, warnings, fatal indicators and non-clear screening force human review. The score, ownership classification and recommendation are decision aids. Verify identities and primary sources before acting.

## Development

Use Node.js 22.13+ and Python 3.12. Start MongoDB, then configure the two services.

```sh
cp backend/.env.example backend/.env
cp ai-service/.env.example ai-service/.env
```

Set credentials or leave unused keys blank. Run each service in its own terminal from the project root.

```sh
cd ai-service
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-runtime.txt pytest httpx
python -m uvicorn main:app --port 8000
```

```sh
cd backend
npm ci
npm run dev
```

```sh
cd frontend
npm ci
npm run dev
```

The web app defaults to http://localhost:5173 and the API to http://localhost:5000/api. Override VITE_API_BASE_URL at build time. The API uses bearer sessions lasting up to eight hours. Sign-out invalidates the account’s existing sessions. The former shared demo login is removed. Retire any account created with the old shared demo credentials before deployment.

## Verification and monitoring

Run the following from the root with the Python virtual environment active. Use a disposable local MongoDB instance without a database name in TEST_MONGO_URI. The browser suite creates a separate test database. It uses synthetic registry responses and no external model calls.

```sh
export TEST_MONGO_URI=mongodb://127.0.0.1:27017
(cd ai-service && python -m pytest -q)
(cd backend && npm test)
(cd frontend && npm run lint && npm test && npm run build)
(cd frontend && npx playwright install chromium && npm run test:e2e)
```

GitHub Actions runs these checks and a separate Compose smoke test on pushes and pull requests. GET /api/health checks the Express process. GET /api/ready checks MongoDB and FastAPI connectivity. Neither verifies third-party credentials or list freshness. Express emits route, response status and duration as JSON. User activity is recorded separately in MongoDB. Audit writes are best effort and should be exported to durable monitoring infrastructure for operational use.

## License

MIT © 2026 futurater
