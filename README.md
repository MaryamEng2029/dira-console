# DIR'A — Project Feasibility Console (Working Prototype)

DIR'A is a multidisciplinary project-feasibility console. A project idea is submitted once,
analysed independently by six departmental AI agents (Strategy, Finance, Legal and Compliance,
Cybersecurity, Operations, Safety and Risk) — each a **different small open-weight model** —
consolidated by a seventh Orchestrator model that surfaces agreement and conflict without
averaging it away, and handed to a named human executive who makes the actual decision.

**DIR'A recommends. The executive decides.**

This build adds a real Node.js/Express backend that calls
[Hugging Face Inference Providers](https://huggingface.co/docs/inference-providers) on the six
agents' behalf, while preserving the original prototype's visual design and the walkthrough
video untouched. The original nine-screen layout has since been consolidated to **seven
screens** — Submit and Validation merged into one screen, Report and Decision merged into one
screen, and the Orchestrator moved ahead of the departmental detail (see **Screen flow**
below) — and the agent roster and JSON schema now mirror
`Aegis_AI_Seven_Open_Models_Colab.ipynb` — the Google Colab notebook this build's multi-model
architecture is based on — rather than the earlier single-model OpenRouter build; see
**Model roster** below for the full mapping and why three of the seven checkpoints were
substituted.

> ⚠️ **Do not submit real confidential company information to this prototype.** In Live AI
> Review mode, the text you enter on Screen 02 is sent from this server to six open-weight
> models hosted via Hugging Face Inference Providers. Use the illustrative demo project or
> your own non-sensitive test data.

## Architecture

```
C:\AegisAI\
├── aegisai-prototype.html          original static prototype — left untouched
├── aegisai-prototype.backup.html   safety backup made before this build
├── aegisai-walkthrough.mp4         original walkthrough video — untouched
├── package.json
├── package-lock.json
├── node_modules\                   installed dependencies (not committed)
├── server.js                       Express backend + Hugging Face client + document upload
├── uploads\                        temporary storage for uploaded files (gitignored, created at runtime)
├── .env.example                    copy to .env and fill in your token
├── .env                            (you create this — never committed)
├── .gitignore
├── README.md                       this file
└── public\                         served as the working app
    ├── index.html                  7-screen layout (see Screen flow below), wired to app.js
    ├── app.js                      all client logic (nav, validation, uploads, live/demo modes)
    ├── styles.css                  the original prototype's visual design, extracted
    ├── dossier.css                 shared component styles used by index.html and dossier.html
    ├── dossier.html                standalone viewer for a raw notebook dossier JSON file
    ├── dossier.js                  dossier.html's rendering logic
    └── sample-dossier.json         the notebook's recorded FalconInspect smoke-test transcript —
                                     also used as the "Illustrative Demo Review" data in the main app
```

This is intentionally a **single small Express server plus a static frontend** — no build
step, no framework, no database. The frontend never talks to Hugging Face directly; it only
ever calls this server, and this server alone holds the API token.

### Model roster

Six departmental agents, each a different open-weight model, plus a seventh model that
orchestrates. This matches `Aegis_AI_Seven_Open_Models_Colab.ipynb`, which runs the same
roster locally on a Colab GPU via `transformers`/`bitsandbytes`. This build calls the same
model IDs over HTTPS instead, via Hugging Face's hosted Inference Providers — three of the
seven notebook checkpoints currently have **no live serverless Inference Provider**, so this
build substitutes the closest available live model of similar size/family for those three:

| Agent | Notebook's model | This build actually calls |
|---|---|---|
| Strategy | Qwen3-4B-Instruct-2507 | Qwen3-4B-Instruct-2507 *(unchanged)* |
| Finance | Phi-4-mini-instruct | Phi-4-mini-instruct *(unchanged)* |
| Legal and Compliance | Granite-3.3-2B-Instruct | **Gemma-2-2b-it** *(substitute — no live IBM Granite checkpoint found)* |
| Cybersecurity | Mistral-7B-Instruct-v0.3 | **Mistral-7B-Instruct-v0.2** *(substitute — v0.3's only provider was erroring)* |
| Operations | SmolLM3-3B | **Qwen2.5-3B-Instruct** *(substitute — no live SmolLM3 checkpoint found)* |
| Safety and Risk | DeepSeek-R1-Distill-Qwen-7B | DeepSeek-R1-Distill-Qwen-7B *(unchanged)* |
| Orchestrator | Qwen3-8B-AWQ | **Qwen3-8B** *(substitute — the notebook's own designated `fallback_model_id` for exactly this situation; AWQ-quantized checkpoints generally need a dedicated Inference Endpoint, not serverless)* |

Provider availability changes over time — verify or refresh this table with a request like
`GET https://huggingface.co/api/models/<org>/<model>?expand[]=inferenceProviderMapping`.
`GET /api/health` on the running server always reports the roster it will actually use.

The agent roles, focus areas, and JSON output schema (`executive_summary`, `findings` with
citations, `risks` with mitigation, `assumptions`, `missing_information`, `recommendation`,
`confidence`) are copied from the notebook's `AGENT_JSON_SCHEMA` / `ORCHESTRATOR_SCHEMA`
almost verbatim — deliberately simple, because these are small (2B–8B) models. `confidence`
is a 0–1 fraction, matching the notebook, not a 0–100 percentage.

### Screen flow

| # | Screen | What it does |
|---|---|---|
| 01 | Dashboard | Portfolio view; only `PRJ-2026-0147` is live |
| 02 | Submit &amp; validate | Project intake form **and** the deterministic validation summary on one screen — validation recomputes live as you type, no navigation needed |
| 03 | Agent review | Trigger and watch the six-agent run (Live or Illustrative Demo) |
| 04 | Orchestrator analysis | Consolidated decision, agreement/conflicts, decision conditions, top risks — shown **before** the departmental detail, since it's the executive summary |
| 05 | Departmental analyses | The six individual agent reports behind the orchestrator's consolidation |
| 06 | Executive report &amp; decision | The printable report **and** the human decision-recording form on one screen |
| 07 | Audit trail | Timestamped local history of the run and the decision |

### Request flow (Live AI Review)

1. Browser fills out Screen 02, uploads any supporting documents (see **Supporting document
   upload** below); a **deterministic** validation summary (completeness %, confirmed facts,
   assumptions, missing info, document extracts) recomputes live on the same screen — no AI
   call.
2. Screen 03 → "Run Live AI Review" → `POST /api/analyze` with the project + validation
   summary (including each document's name, type, size, status and extracted text). The
   server checks `HF_TOKEN` is configured, creates an in-memory job, and responds immediately
   with a `jobId` (HTTP 202).
3. In the background, the server calls Hugging Face for all **six agents concurrently**
   (`Promise.allSettled`), each its own model (see **Model roster**) with its own system
   prompt and the *same* project brief — no agent ever sees another agent's output. The brief
   includes a "SUPPORTING DOCUMENT EXTRACTS" section built from the uploaded documents'
   extracted text and metadata only — **raw files are never sent to Hugging Face**. Each call
   is retried with exponential backoff on transient failures (timeout, rate limit, 5xx) and on
   invalid/non-schema-conforming JSON (the model is shown its own error and asked to correct
   it), up to `MAX_AGENT_RETRIES`.
4. Once all six settle, the **Executive Orchestrator** (Qwen3-8B) is called once with only the
   successful agent outputs (plus the names of any that failed). It compares and consolidates
   — it is instructed never to invent facts and never to average away a conflict.
5. The browser polls `GET /api/analyze/:jobId` roughly every second and updates each agent's
   status live: Waiting → Reviewing → (Retry in progress) → Completed / Failed.
6. Screens 04–06 render from the same live job data. A **LIVE AI ANALYSIS** badge is shown
   throughout.

### Decision Dossier Viewer (`dossier.html`)

A second, standalone page at `/dossier.html` renders a raw `aegis_complete_result.json` file
produced by the notebook itself (e.g. from a `heterogeneous` run you did in Colab) — drag it
in, or click "Load sample FalconInspect run" to see the bundled transcript. It runs entirely
client-side (no backend call, no file upload) and uses the exact same rendering as the
Orchestrator and Departmental analyses screens of the main console. Useful for inspecting a
notebook run without re-typing its project into Screen 02.

### Supporting document upload

Screen 02 has a real file upload area (drag-and-drop or click to browse) in place of the
original static checkbox list.

**Allowed file types:** PDF, DOCX, XLSX, CSV, TXT, PNG, JPG, JPEG, and DWG.

**Limits:** up to 10 files per submission, 10 MB per file. Empty files, duplicate files
(same name + size), and unsupported file types are rejected client-side before upload and
re-validated server-side as defense in depth.

**Text extraction** (`POST /api/upload`, multipart, field name `files`):

| Type | Handling |
|---|---|
| PDF | Text extracted with `pdf-parse` |
| DOCX | Text extracted with `mammoth` |
| XLSX / CSV | Parsed with `xlsx`; each sheet is converted to CSV text |
| TXT | Read directly |
| PNG / JPG / JPEG | Stored only — **no OCR** in this prototype |
| DWG | Stored only — shows *"DWG files are recorded as supplied but cannot be parsed in
this prototype."* |

Every file in the Screen 02 file list shows its **name, type, size, upload status** (parsed /
uploaded — not parsed / rejected, with a reason), and a **remove** button. The validation
section further down the same screen adds an "Extracted document summaries" section showing
exactly what text each departmental agent will see. Only extracted text and file metadata are
ever placed into an agent prompt — the raw files themselves stay on the server and are deleted
automatically after 30 minutes or immediately when removed from the file list.

> ⚠️ **Do not upload real confidential company documents to this prototype.** This warning
> is shown permanently above the upload area on Screen 02.

### Demo mode

"Load Illustrative Demo Review" never touches a live API. It fetches the bundled
`sample-dossier.json` — a **real recorded transcript** from a Hugging Face smoke-test run of
the notebook's FalconInspect example project, not hand-written fake data — and replays it with
a staged timing animation, showing an **ILLUSTRATIVE DEMO DATA** badge throughout. Demo and
Live results are never mixed — a failed live run shows its failure, not demo data standing in
for it. Note that the demo's FalconInspect content won't match Screen 02's pre-filled Robotic
Welding project text; that's expected, since the demo is a fixed recorded transcript
independent of whatever is currently in the form.

## Installation (Windows)

`npm.cmd` is used instead of `npm` because `npm.ps1` is blocked by this system's PowerShell
execution policy.

```powershell
cd C:\AegisAI
npm.cmd install
```

This installs the runtime dependencies (`express`, `dotenv`, `multer`, `pdf-parse`,
`mammoth`, `xlsx`) into `node_modules\`. If you are setting these up individually instead of
from `package.json`:

```powershell
npm.cmd install multer pdf-parse mammoth xlsx
```

> **Note:** `npm audit` reports one high-severity advisory in `xlsx` (prototype pollution /
> ReDoS in SheetJS) with no fix currently published to the npm registry. The parser is only
> ever run against files the operator uploads themselves in this prototype; it is not exposed
> to arbitrary untrusted internet input. Worth knowing about before using this build beyond a
> local prototype.

## Creating your private `.env` file

Copy the example file — it contains no secret and is safe to keep committed:

```powershell
Copy-Item .env.example .env
```

`.env.example` contains:

```
HF_TOKEN=
PORT=3000
REQUEST_TIMEOUT_MS=90000
MAX_AGENT_RETRIES=2
```

`.env` itself is listed in `.gitignore` and will never be committed.

## Adding the Hugging Face token

1. Create a Hugging Face account if you don't have one, then generate a **fine-grained** token
   with *"Make calls to Inference Providers"* permission at
   https://huggingface.co/settings/tokens/new?ownUserPermissions=inference.serverless.write&tokenType=fineGrained.
2. Open `.env` (e.g. `notepad .env`) and set:
   ```
   HF_TOKEN=hf_...your token...
   ```
3. Save the file and (re)start the server — see below. Leaving `HF_TOKEN` blank is also fine:
   the app still runs, `GET /api/health` reports it as unconfigured, and Live AI Review is
   cleanly disabled with an explanatory banner until you add one. Inference Providers has a
   free tier; no payment method is required to try this build.

## Starting the server

```powershell
node server.js
```

or, for auto-restart on file changes during development:

```powershell
npm.cmd run dev
```

Then open **http://localhost:3000** in a browser. The console prints whether a Hugging Face
token was detected at startup.

## Deploying to a permanent public URL (Render)

This app is a stateful, long-lived Node/Express process (in-memory job tracking, requests that
can take a minute or more) — a poor fit for serverless platforms like Vercel or Netlify, whose
functions are stateless and time out in seconds. [Render](https://render.com) runs it as an
ordinary persistent Node web service instead, with no code changes needed.

`render.yaml` in the repo root is a Render **Blueprint** — Render auto-detects it and fills in
the build command (`npm install`), start command (`node server.js`), and health check path
(`/api/health`). You still need to:

1. Push this repo to GitHub (Render deploys from a Git repo).
2. On [render.com](https://render.com), **New +** → **Blueprint** → connect the repo → Render
   reads `render.yaml` automatically.
3. When prompted, set the `HF_TOKEN` environment variable to your Hugging Face token (it's
   deliberately left out of `render.yaml` — `sync: false` means Render asks for it rather than
   expecting it committed to the repo).
4. Deploy. Render assigns a stable `https://<service-name>.onrender.com` URL that stays up
   independent of your own machine, and redeploys automatically on every push to the connected
   branch.

**Free-plan behavior to expect:** the free web service spins down after 15 minutes with no
traffic, and the next visit takes ~30–50 seconds to wake back up (this is normal, not a
failure). `uploads/` is ephemeral on Render's free tier — consistent with this app's existing
design, where uploaded files are already meant to be temporary (auto-deleted after 30 minutes
or on removal; see **Supporting document upload** above).

## Using demo mode

No token required.

1. Open the app and click through to Screen 02 — the demo project (`PRJ-2026-0147`, the
   robotic welding cell) is pre-filled, and validation numbers compute automatically as the
   form loads.
2. Screen 03 — click **"Load Illustrative Demo Review"**. Watch the six agents animate
   through Reviewing → Completed, then the Orchestrator, replaying the recorded
   `sample-dossier.json` transcript.
3. Screens 04–06 show that transcript with an **ILLUSTRATIVE DEMO DATA** badge. No network
   call is made at any point.

## Using live AI mode

Requires `HF_TOKEN` set in `.env` and the server restarted.

1. Reload the browser tab (or revisit Screen 03) so the configuration banner clears and
   **"Run Live AI Review"** becomes enabled. The banner lists all seven models it will call.
2. Edit the Screen 02 fields if you want (remembering not to enter real confidential data),
   or leave the demo scenario as-is, then proceed to Screen 03.
3. Click **"Run Live AI Review"**. Each agent row updates live as the backend calls its own
   Hugging Face model; a failed or retrying agent is shown distinctly from a completed one.
4. Once the Orchestrator completes, Screens 04–06 populate with real model output, badged
   **LIVE AI ANALYSIS**.
5. These are free-tier serverless Inference Providers, not a dedicated deployment — if one is
   temporarily overloaded you may see retries or a failed agent with a clear error message
   rather than a crash. Reset and try again. Provider availability can also change over time;
   see **Model roster** for how to re-check it.

## Known limitations of this prototype

- The job store is **in-memory only** — restarting the server loses any in-flight or recently
  finished live analysis (the audit trail in the browser survives; the job detail does not).
- The audit trail (Screen 07) lives in one browser's `localStorage`, not a shared database —
  it does not survive clearing site data and isn't visible across devices or users.
- No authentication/authorization layer — anyone who can reach the server can submit and run
  analyses. Fine for a local prototype, not for shared deployment as-is.
- Free-tier serverless Inference Providers are shared, best-effort routing targets with no
  uptime guarantee; expect occasional failures under load, which is why retries and clear
  failure states exist.
- Three of the seven models are substitutes for checkpoints in
  `Aegis_AI_Seven_Open_Models_Colab.ipynb` that currently have no live Hugging Face Inference
  Provider (see **Model roster**). If you need the *exact* original checkpoints, run the
  notebook itself in Colab, or set up a paid Hugging Face Inference Endpoint per model and
  point `AGENTS_CONFIG`/`ORCHESTRATOR` in `server.js` at those instead.
- These are small models (2B–8B parameters), not frontier-scale LLMs. Expect occasional
  malformed JSON, thin citations, or overconfident claims — the retry loop catches invalid
  JSON and schema violations, but not a confidently wrong answer. This is a teaching/prototype
  build, not a validated decision system.
- The deterministic validation (part of Screen 02) classifies structured form fields and
  user-typed bullet lists; it does not do NLP extraction of facts/assumptions from free text.
- This does not replace engineering validation, safety certification, legal/regulatory
  approval, or supplier quotation — DIR'A does not guarantee project success and does not
  make the decision.
- Uploaded files live under `uploads\` only temporarily: each is deleted automatically after
  30 minutes, or immediately when removed from the Screen 02 file list. Restarting the server
  does not delete files already on disk — `uploads\` is gitignored and safe to clear by hand
  (`Remove-Item uploads\* -Force`) if needed.
- Document text extraction is best-effort: scanned/image-only PDFs, password-protected files,
  and unusual DOCX/XLSX encodings may come back as "uploaded — not parsed" with a reason
  rather than a text extract. PNG/JPG/JPEG are always stored only — this prototype does not
  perform OCR. DWG parsing is out of scope for this build by design.
- Per-file size limit (10 MB) is enforced by Multer at the HTTP layer: a file that exceeds it
  aborts that upload request with a clear `400 file_too_large` response rather than a silent
  failure. The client checks file size before sending to avoid this in normal use.
- The 10-file cap is enforced in the browser (and defensively per-request on the server); it
  is a soft prototype limit chosen to keep agent prompts a reasonable size, not a hard
  architectural ceiling.
