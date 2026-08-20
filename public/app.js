/* ================================================================
   DIR'A prototype — client application
   ================================================================ */

/* ---------------- utilities ---------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function li(arr) { return (arr || []).map((x) => `<li>${esc(x)}</li>`).join('') || '<li style="color:var(--dim)">None recorded.</li>'; }
function parseLines(text) { return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean); }
function sevTone(s) { return { critical: 't-crit', high: 't-high', medium: 't-warn', low: 't-info' }[String(s || '').toLowerCase()] || 't-mute'; }
function recTone(r) {
  return {
    approve: 't-ok',
    approve_with_conditions: 't-warn',
    revise_and_resubmit: 't-high',
    reject: 't-crit',
    analysis_incomplete: 't-mute'
  }[r] || 't-mute';
}
function recLabel(r) { return r ? String(r).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unknown'; }
function pct(x) { return Math.round((Number(x) || 0) * 100); }
function formatTs(iso) {
  try { return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return iso; }
}

/* ---------------- navigation ---------------- */
const SCREENS = [
  [1, 'Dashboard'], [2, 'Submit & validate'], [3, 'Agent review'],
  [4, 'Orchestrator analysis'], [5, 'Departmental analyses'],
  [6, 'Report & decision'], [7, 'Audit trail']
];
const nav = document.getElementById('nav');
SCREENS.forEach(([n, label]) => {
  const b = document.createElement('button');
  b.className = 'navbtn'; b.dataset.s = n;
  b.innerHTML = `<span class="n">${String(n).padStart(2, '0')}</span><span>${label}</span>`;
  b.onclick = () => go(n);
  nav.appendChild(b);
});
function go(n) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('on'));
  document.getElementById('s' + n).classList.add('on');
  document.querySelectorAll('.navbtn').forEach((b) => b.setAttribute('aria-current', b.dataset.s == n));
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (n === 2) renderValidationScreen();
  if (n === 3) { renderModeBadge('badge3', currentMode); updateConfigBanner(); }
  if (n === 4) { renderModeBadge('badge4', currentMode); renderOrchestratorScreen(); }
  if (n === 5) { renderModeBadge('badge5', currentMode); renderPanes(); }
  if (n === 6) { renderModeBadge('badge6', currentMode); renderReportScreen(); renderDecisionScreen(); }
  if (n === 7) renderTrail();
}

/* ---------------- config / health ---------------- */
let apiHealth = { ok: false, hfTokenConfigured: false, roster: [] };
async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    apiHealth = await res.json();
  } catch {
    apiHealth = { ok: false, hfTokenConfigured: false, roster: [], unreachable: true };
  }
  updateConfigBanner();
}
function updateConfigBanner() {
  const el = document.getElementById('configBanner3');
  const liveBtn = document.getElementById('runLiveBtn');
  if (!el || !liveBtn) return;
  if (apiHealth.unreachable) {
    el.innerHTML = `<div class="error-banner"><b>Cannot reach the DIR'A backend.</b> Make sure the server is running (<span class="mono">npm start</span>) and reload this page.</div>`;
    liveBtn.disabled = true;
  } else if (!apiHealth.hfTokenConfigured) {
    el.innerHTML = `<div class="config-banner"><b>HF_TOKEN is not configured.</b> Live AI Review is unavailable until a Hugging Face token is added to <span class="mono">.env</span> and the server is restarted. See README.md. The Illustrative Demo Review works without any configuration.</div>`;
    liveBtn.disabled = true;
  } else {
    const rosterLine = (apiHealth.roster || []).map((r) => `${esc(r.name)} <span class="mono" style="color:var(--dim)">${esc(r.model)}</span>`).join(' · ');
    el.innerHTML = `<div class="note">Live AI Review is configured — ${(apiHealth.roster || []).length} models via Hugging Face:<br>${rosterLine}</div>`;
    liveBtn.disabled = running;
  }
}

/* ---------------- intake fields ---------------- */
const REQUIRED_FIELDS = [
  { key: 'title', label: 'Project title' },
  { key: 'owner', label: 'Owner / department' },
  { key: 'site', label: 'Site' },
  { key: 'submittedDate', label: 'Submitted date' },
  { key: 'projectType', label: 'Project type' },
  { key: 'budget', label: 'Available budget' },
  { key: 'requiredGoLive', label: 'Required go-live' },
  { key: 'availableSpace', label: 'Available space' },
  { key: 'shutdownWindow', label: 'Shutdown window' },
  { key: 'existingSystems', label: 'Existing systems' },
  { key: 'currentSituation', label: 'Current situation' },
  { key: 'proposedSolution', label: 'Proposed solution' },
  { key: 'expectedBenefits', label: 'Expected benefits' }
];
/* ---------------- supporting document upload (Screen 02) ---------------- */
const DOC_PARSEABLE_EXT = ['pdf', 'docx', 'xlsx', 'csv', 'txt', 'png', 'jpg', 'jpeg'];
const DOC_ALLOWED_EXT = DOC_PARSEABLE_EXT.concat(['dwg']);
const MAX_DOC_FILES = 10;
const MAX_DOC_SIZE_BYTES = 10 * 1024 * 1024;
const DOC_WEIGHT = 7; // keeps the completeness score on the same 0-100 scale as the original 7-item checklist
const DOC_STATUS_LABEL = { uploading: 'Uploading…', parsed: 'Parsed', uploaded_not_parsed: 'Uploaded — not parsed', rejected: 'Rejected' };

let uploadedDocs = []; // { clientId, originalName, ext, size, sizeLabel, status, reason, extractedText, extractedChars, storedName, _file }

function fmtBytes(n) {
  if (n == null) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
function docExt(name) {
  const m = /\.([a-zA-Z0-9]+)$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}
function newClientId() {
  return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : `c${Date.now()}${Math.random().toString(16).slice(2)}`;
}

function renderDocFileList() {
  const list = document.getElementById('docFileList');
  const note = document.getElementById('docUploadNote');
  if (!list || !note) return;
  if (!uploadedDocs.length) {
    list.innerHTML = '';
    note.textContent = 'No files added yet. Each file’s name, type, size, upload status and extraction outcome will be listed here.';
    return;
  }
  list.innerHTML = uploadedDocs.map((d) => `
    <div class="doc-file-row ${d.status === 'rejected' ? 'rejected' : ''}">
      <div>
        <div class="dfn">${esc(d.originalName)}</div>
        <div class="dfm">${esc((d.ext || '?').toUpperCase())}${d.size != null ? ' · ' + esc(fmtBytes(d.size)) : ''}</div>
        ${d.reason ? `<div class="dfr">${esc(d.reason)}</div>` : ''}
      </div>
      <div class="doc-status ${d.status}">${esc(DOC_STATUS_LABEL[d.status] || d.status)}</div>
      <div class="dfsize">${d.status === 'parsed' ? esc(String(d.extractedChars || 0)) + ' chars extracted' : ''}</div>
      <button class="dfremove" ${d.status === 'uploading' ? 'disabled' : ''} onclick="removeDoc('${d.clientId}')">Remove</button>
    </div>`).join('');
  const okCount = uploadedDocs.filter((d) => d.status === 'parsed' || d.status === 'uploaded_not_parsed').length;
  const rejCount = uploadedDocs.filter((d) => d.status === 'rejected').length;
  note.textContent = `${uploadedDocs.length} file(s) added — ${okCount} accepted, ${rejCount} rejected.`;
}

async function uploadOneFile(entry) {
  const fd = new FormData();
  fd.append('files', entry._file, entry.originalName);
  try {
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      entry.status = 'rejected';
      entry.reason = (data && data.message) || `Upload failed (HTTP ${res.status}).`;
    } else {
      const result = data && data.files && data.files[0];
      if (!result) {
        entry.status = 'rejected';
        entry.reason = 'Upload failed: no response from server.';
      } else {
        entry.status = result.status;
        entry.reason = result.reason;
        if (result.size != null) { entry.size = result.size; entry.sizeLabel = result.sizeLabel; }
        entry.storedName = result.storedName || null;
        entry.extractedText = result.extractedText || null;
        entry.extractedChars = result.extractedChars || 0;
      }
    }
  } catch {
    entry.status = 'rejected';
    entry.reason = 'Upload failed: cannot reach the server.';
  }
  delete entry._file;
  renderDocFileList();
  renderValidationScreen();
}

function addFiles(fileList) {
  Array.from(fileList || []).forEach((file) => {
    const ext = docExt(file.name);
    const entry = {
      clientId: newClientId(),
      originalName: file.name,
      ext,
      size: file.size,
      sizeLabel: fmtBytes(file.size),
      status: 'uploading',
      reason: null,
      extractedText: null,
      extractedChars: 0,
      storedName: null,
      _file: file
    };

    const acceptedCount = uploadedDocs.filter((d) => d.status !== 'rejected').length;
    const reject = (msg) => { entry.status = 'rejected'; entry.reason = msg; delete entry._file; };

    if (acceptedCount >= MAX_DOC_FILES) reject(`Maximum of ${MAX_DOC_FILES} files reached — remove a file before adding another.`);
    else if (!DOC_ALLOWED_EXT.includes(ext)) reject(`Unsupported file type "${ext ? '.' + ext : 'unknown'}". Allowed: ${DOC_ALLOWED_EXT.map((e) => e.toUpperCase()).join(', ')}.`);
    else if (file.size === 0) reject('The file is empty (0 bytes).');
    else if (file.size > MAX_DOC_SIZE_BYTES) reject(`File exceeds the ${MAX_DOC_SIZE_BYTES / (1024 * 1024)} MB limit.`);
    else if (uploadedDocs.some((d) => d.status !== 'rejected' && d.originalName.toLowerCase() === file.name.toLowerCase() && d.size === file.size)) reject('A file with this name and size has already been added.');

    uploadedDocs.push(entry);
    if (entry.status === 'uploading') uploadOneFile(entry);
  });
  renderDocFileList();
  renderValidationScreen();
}

async function removeDoc(clientId) {
  const idx = uploadedDocs.findIndex((d) => d.clientId === clientId);
  if (idx === -1) return;
  const [doc] = uploadedDocs.splice(idx, 1);
  renderDocFileList();
  renderValidationScreen();
  if (doc.storedName) {
    try { await fetch('/api/upload/' + encodeURIComponent(doc.storedName), { method: 'DELETE' }); } catch { /* best-effort cleanup */ }
  }
}

const dropzoneEl = document.getElementById('dropzone');
const docFileInputEl = document.getElementById('docFileInput');
if (dropzoneEl && docFileInputEl) {
  dropzoneEl.addEventListener('click', () => docFileInputEl.click());
  dropzoneEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); docFileInputEl.click(); } });
  docFileInputEl.addEventListener('change', () => { addFiles(docFileInputEl.files); docFileInputEl.value = ''; });
  ['dragenter', 'dragover'].forEach((evt) => dropzoneEl.addEventListener(evt, (e) => { e.preventDefault(); dropzoneEl.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((evt) => dropzoneEl.addEventListener(evt, (e) => { e.preventDefault(); dropzoneEl.classList.remove('drag'); }));
  dropzoneEl.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files); });
}
renderDocFileList();

/* ---------------- validation (part of Screen 02) ---------------- */
/* Recomputed live on every keystroke in Screen 02's form fields, in addition
   to whenever documents change (see renderDocFileList() call sites above). */
function collectProject() {
  const p = {};
  REQUIRED_FIELDS.forEach((f) => { p[f.key] = (document.getElementById('f-' + f.key).value || '').trim(); });
  return p;
}
function collectDocuments() {
  const supplied = [], rejected = [];
  uploadedDocs.forEach((d) => {
    if (d.status === 'parsed' || d.status === 'uploaded_not_parsed') supplied.push(d.originalName);
    else if (d.status === 'rejected') rejected.push(`${d.originalName}${d.reason ? ' — ' + d.reason : ''}`);
  });
  return { supplied, missing: rejected };
}
function computeValidation() {
  const project = collectProject();
  const docs = collectDocuments();
  const missingFields = REQUIRED_FIELDS.filter((f) => !project[f.key]);
  const confirmedFacts = REQUIRED_FIELDS.filter((f) => project[f.key]).map((f) => `${f.label}: ${project[f.key]}`);
  const assumptions = parseLines(document.getElementById('f-assumptions').value);
  const preliminaryEstimates = parseLines(document.getElementById('f-estimates').value);
  const missingInformation = missingFields.map((f) => `${f.label} not provided`).concat(parseLines(document.getElementById('f-missingInfo').value));
  const clarificationQuestions = parseLines(document.getElementById('f-questions').value);

  const totalRequired = REQUIRED_FIELDS.length + DOC_WEIGHT;
  const completed = (REQUIRED_FIELDS.length - missingFields.length) + Math.min(docs.supplied.length, DOC_WEIGHT);
  const completenessPct = Math.round((completed / totalRequired) * 100);

  let verdictText;
  if (completenessPct >= 90) verdictText = 'Validation verdict: sufficient for a confident preliminary review.';
  else if (completenessPct >= 50) verdictText = 'Validation verdict: sufficient for preliminary review, insufficient for approval. Agents will proceed and report explicitly on what they could not assess.';
  else verdictText = 'Validation verdict: too incomplete for a reliable preliminary review. Agents will proceed but confidence will be low and gaps extensive.';

  const documents = uploadedDocs
    .filter((d) => d.status !== 'uploading')
    .map((d) => ({ name: d.originalName, ext: d.ext, size: d.size, sizeLabel: d.sizeLabel, status: d.status, reason: d.reason, extractedText: d.extractedText, extractedChars: d.extractedChars }));

  return { project, docs, completenessPct, confirmedFacts, assumptions, preliminaryEstimates, missingInformation, clarificationQuestions, suppliedDocuments: docs.supplied, missingDocuments: docs.missing, documents, verdictText };
}
function truncateForDisplay(text, max) {
  if (!text) return '';
  return text.length > max ? text.slice(0, max) + ' …' : text;
}
function renderDocSummaries(v) {
  const el = document.getElementById('docSummaries');
  if (!el) return;
  if (!v.documents.length) {
    el.innerHTML = '<div class="note">No supporting documents were uploaded on Screen 02.</div>';
    return;
  }
  el.innerHTML = v.documents.map((d) => `
    <div class="doc-summary ${d.status}">
      <div class="dsn">${esc(d.name)} <span style="color:var(--dim);font-weight:400">(${esc((d.ext || '').toUpperCase())}, ${esc(d.sizeLabel || '')}) — ${esc(DOC_STATUS_LABEL[d.status] || d.status)}</span></div>
      <div class="dst">${d.status === 'parsed' ? esc(truncateForDisplay(d.extractedText, 600)) : esc(d.reason || '')}</div>
    </div>`).join('');
}
function renderValidationScreen() {
  const v = computeValidation();
  currentValidation = v; currentProject = v.project;
  document.getElementById('kpiCompleteness').textContent = v.completenessPct;
  document.getElementById('kpiCompletenessBar').style.width = v.completenessPct + '%';
  document.getElementById('kpiFacts').textContent = v.confirmedFacts.length;
  document.getElementById('kpiAssumptions').textContent = v.assumptions.length;
  document.getElementById('kpiMissing').textContent = v.missingInformation.length;
  document.getElementById('kpiMissingNote').textContent = v.missingDocuments.length + ' document(s) not accepted';
  document.getElementById('listFacts').innerHTML = li(v.confirmedFacts);
  document.getElementById('listAssumptions').innerHTML = li(v.assumptions);
  document.getElementById('listMissing').innerHTML = li(v.missingInformation);
  document.getElementById('listQuestions').innerHTML = li(v.clarificationQuestions);
  document.getElementById('listEstimates').innerHTML = li(v.preliminaryEstimates);
  document.getElementById('chipsSupplied').innerHTML = v.suppliedDocuments.map((d) => `<span class="chip">✓ ${esc(d)}</span>`).join('');
  document.getElementById('chipsMissing').innerHTML = v.missingDocuments.map((d) => `<span class="chip miss">✗ ${esc(d)}</span>`).join('');
  document.getElementById('validationVerdict').innerHTML = esc(v.verdictText);
  renderDocSummaries(v);
}
const s2El = document.getElementById('s2');
if (s2El) {
  let validationDebounce = null;
  s2El.addEventListener('input', (e) => {
    if (!(e.target && (e.target.id || '').startsWith('f-'))) return;
    clearTimeout(validationDebounce);
    validationDebounce = setTimeout(renderValidationScreen, 150);
  });
}

/* ---------------- screen 3: agent run ---------------- */
const AGENTS_META = [
  { key: 'strategy', name: 'Strategy Agent', department: 'Business value and strategic alignment', model: 'Qwen/Qwen3-4B-Instruct-2507' },
  { key: 'finance', name: 'Finance Agent', department: 'Costs, ROI, and financial risk', model: 'microsoft/Phi-4-mini-instruct' },
  { key: 'legal', name: 'Legal and Compliance Agent', department: 'Privacy, contracts, and regulatory obligations', model: 'google/gemma-2-2b-it' },
  { key: 'cybersecurity', name: 'Cybersecurity Agent', department: 'Threats, access, and incident response', model: 'mistralai/Mistral-7B-Instruct-v0.2' },
  { key: 'operations', name: 'Operations Agent', department: 'Implementation, staffing, and delivery', model: 'Qwen/Qwen2.5-3B-Instruct' },
  { key: 'safety', name: 'Safety and Risk Agent', department: 'Hazards, oversight, and continuity', model: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B' }
];
const STATUS_LABEL = { waiting: 'Waiting', reviewing: 'Reviewing', retry_in_progress: 'Retry in progress', completed: 'Completed', failed: 'Failed' };

let currentMode = null;      // 'live' | 'demo'
let currentProject = null;
let currentValidation = null;
let currentAgents = null;    // array of {key,name,department,status,result,error}
let currentOrchestrator = null; // {status, result, error}
let running = false;
let liveJobId = null;
let livePollTimer = null;
let prevAgentStatus = {};

const runEl = document.getElementById('agentRun');
function paintAgentRows() {
  runEl.innerHTML = AGENTS_META.map((a) => `
    <div class="arow" id="row-${a.key}">
      <div><div class="an">${esc(a.name)}</div><div class="ad">${esc(a.department)} <span class="mono" style="color:var(--dim)">${esc(a.model)}</span></div></div>
      <div><div class="bar"><i id="bar-${a.key}"></i></div><div class="tick" id="tick-${a.key}">Queued</div></div>
      <div class="status" id="st-${a.key}">Waiting</div>
    </div>`).join('') + `
    <div class="arow" id="row-orch"><div><div class="an" style="color:var(--signal)">Executive Orchestrator</div><div class="ad">Consolidation — not a department <span class="mono" style="color:var(--dim)">Qwen/Qwen3-8B</span></div></div>
    <div><div class="bar"><i id="bar-orch"></i></div><div class="tick" id="tick-orch">Waiting for all six analyses</div></div>
    <div class="status" id="st-orch">Waiting</div></div>`;
}
paintAgentRows();

function setRowStatus(key, status, tickHtml) {
  const row = document.getElementById('row-' + key);
  const bar = document.getElementById('bar-' + key);
  const st = document.getElementById('st-' + key);
  const tick = document.getElementById('tick-' + key);
  row.classList.remove('active', 'done', 'failed');
  bar.classList.remove('indeterminate');
  if (status === 'reviewing' || status === 'retry_in_progress') { row.classList.add('active'); bar.classList.add('indeterminate'); bar.style.width = ''; }
  else if (status === 'completed') { row.classList.add('done'); bar.style.transition = ''; bar.style.width = '100%'; }
  else if (status === 'failed') { row.classList.add('failed'); bar.style.transition = ''; bar.style.width = '100%'; }
  st.textContent = STATUS_LABEL[status] || status;
  if (tickHtml != null) tick.innerHTML = tickHtml;
}

function resetRun() {
  if (livePollTimer) clearTimeout(livePollTimer);
  livePollTimer = null; liveJobId = null; running = false;
  currentMode = null; currentAgents = null; currentOrchestrator = null; prevAgentStatus = {};
  paintAgentRows();
  document.getElementById('toAnalyses').disabled = true;
  document.getElementById('runLiveBtn').disabled = !apiHealth.hfTokenConfigured;
  document.getElementById('runDemoBtn').disabled = false;
  document.getElementById('agentRunNote').textContent = 'Choose Live AI Review to call Hugging Face through the backend, or load the illustrative demo to see a real recorded smoke-test transcript without any live API call.';
  renderModeBadge('badge3', null);
}

function setRunningUI(isRunning) {
  running = isRunning;
  document.getElementById('runLiveBtn').disabled = isRunning || !apiHealth.hfTokenConfigured;
  document.getElementById('runDemoBtn').disabled = isRunning;
}

/* ---- demo mode: staged animation over a real recorded smoke-test transcript ---- */
const DEMO_KEY_MAP = { Strategy: 'strategy', Finance: 'finance', 'Legal and Compliance': 'legal', Cybersecurity: 'cybersecurity', Operations: 'operations', 'Safety and Risk': 'safety' };
async function loadDemoRun() {
  if (running) return;
  currentMode = 'demo';
  renderModeBadge('badge3', 'demo');
  paintAgentRows();
  setRunningUI(true);
  document.getElementById('toAnalyses').disabled = true;
  document.getElementById('agentRunNote').innerHTML = '<span class="spin"></span>Loading the recorded FalconInspect smoke-test transcript…';
  appendAudit('Illustrative demo review loaded (a real recorded Hugging Face smoke-test transcript, not a live call).', 'System', false);

  let sample;
  try {
    const res = await fetch('sample-dossier.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    sample = await res.json();
  } catch (e) {
    document.getElementById('agentRunNote').innerHTML = `<div class="error-banner">Could not load the sample dossier: ${esc(e.message)}</div>`;
    setRunningUI(false);
    return;
  }
  document.getElementById('agentRunNote').textContent = 'This is a scripted animation over a real recorded transcript (Hugging Face smoke-test run), not a live model call.';

  const reports = Array.isArray(sample.specialist_reports) ? sample.specialist_reports : [];
  let delay = 0;
  reports.forEach((item) => {
    const key = DEMO_KEY_MAP[item.agent];
    if (!key) return;
    setTimeout(() => { setRowStatus(key, 'reviewing', `Analysing via ${esc(item.model_id)}…`); }, delay);
    setTimeout(() => {
      const r = item.report || {};
      setRowStatus(key, 'completed', `<span class="tag ${recTone(r.recommendation)}">${esc(recLabel(r.recommendation))}</span> <span class="mono" style="color:var(--dim)">confidence ${pct(r.confidence)}%</span>`);
    }, delay + 2200);
    delay += 700;
  });
  const total = delay + 2600;
  setTimeout(() => { setRowStatus('orch', 'reviewing', 'Comparing six analyses · detecting conflicts · ranking risks'); }, total);
  setTimeout(() => {
    const d = sample.dossier || {};
    setRowStatus('orch', 'completed', `<span class="tag ${recTone(d.decision)}">${esc(recLabel(d.decision))}</span> <span class="mono" style="color:var(--dim)">${(d.conflicts || []).length} conflicts · ${(d.decision_conditions || []).length} conditions</span>`);
    currentAgents = AGENTS_META.map((a) => {
      const item = reports.find((r) => DEMO_KEY_MAP[r.agent] === a.key);
      return item
        ? { key: a.key, name: a.name, department: a.department, model: item.model_id, status: 'completed', result: item.report }
        : { key: a.key, name: a.name, department: a.department, model: a.model, status: 'failed', error: 'Not present in the recorded transcript.' };
    });
    currentOrchestrator = { status: 'completed', model: sample.orchestrator_model_id, result: d };
    setRunningUI(false);
    document.getElementById('toAnalyses').disabled = false;
    document.getElementById('agentRunNote').textContent = 'Illustrative demo review complete — a real recorded transcript, shown to demonstrate the workflow without a live call.';
    appendAudit('Illustrative demo review complete — 6/6 departmental analyses, orchestrator consolidated.', 'System', false);
  }, total + 2200);
}

/* ---- live mode: real backend + Hugging Face calls ---- */
async function startLiveRun() {
  if (running) return;
  if (!apiHealth.hfTokenConfigured) { updateConfigBanner(); return; }

  currentMode = 'live';
  renderModeBadge('badge3', 'live');
  const v = computeValidation();
  currentValidation = v; currentProject = v.project;
  prevAgentStatus = {};
  paintAgentRows();
  setRunningUI(true);
  document.getElementById('toAnalyses').disabled = true;
  document.getElementById('agentRunNote').innerHTML = '<span class="spin"></span>Contacting Hugging Face via the backend. This can take up to a minute per agent.';
  appendAudit(`Live AI Review started — project "${currentProject.title || '(untitled)'}". Completeness at dispatch: ${v.completenessPct}%.`, 'System', false);

  let res;
  try {
    res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ project: currentProject, validation: currentValidation })
    });
  } catch {
    liveRunFatalError("Cannot reach the DIR'A backend at /api/analyze. Confirm the server is running.");
    return;
  }

  if (res.status === 202) {
    const data = await res.json();
    liveJobId = data.jobId;
    pollJob();
    return;
  }

  let body = {};
  try { body = await res.json(); } catch { /* ignore */ }
  if (res.status === 503) liveRunFatalError(body.message || 'Hugging Face is not configured on the server.');
  else if (res.status === 400) liveRunFatalError('The project submission is incomplete: ' + ((body.details || []).join('; ') || body.message));
  else liveRunFatalError(body.message || `Unexpected error (status ${res.status}).`);
}

function liveRunFatalError(message) {
  document.getElementById('agentRunNote').innerHTML = `<div class="error-banner"><b>Live AI Review could not start.</b> ${esc(message)}</div>`;
  setRunningUI(false);
  appendAudit(`Live AI Review failed to start: ${message}`, 'System', false);
}

async function pollJob() {
  let res;
  try {
    res = await fetch('/api/analyze/' + liveJobId);
  } catch {
    document.getElementById('agentRunNote').innerHTML = `<div class="error-banner">Lost connection to the backend while polling for results. It may still be running — reload and check back, or reset and try again.</div>`;
    setRunningUI(false);
    return;
  }
  if (!res.ok) {
    document.getElementById('agentRunNote').innerHTML = `<div class="error-banner">The analysis job could not be found (it may have expired). Please run again.</div>`;
    setRunningUI(false);
    return;
  }
  const job = await res.json();
  updateFromJob(job);
  if (job.status === 'running') {
    livePollTimer = setTimeout(pollJob, 1200);
  } else {
    finalizeLiveRun(job);
  }
}

function updateFromJob(job) {
  AGENTS_META.forEach((a) => {
    const s = job.agents[a.key];
    if (!s) return;
    if (prevAgentStatus[a.key] !== s.status) {
      if (s.status === 'completed') appendAudit(`${a.name} completed — ${recLabel(s.result.recommendation)} (confidence ${pct(s.result.confidence)}%).`, 'Agent layer', false);
      if (s.status === 'failed') appendAudit(`${a.name} failed after ${s.attempts || '?'} attempt(s): ${s.error}`, 'Agent layer', false);
      prevAgentStatus[a.key] = s.status;
    }
    let tickHtml;
    if (s.status === 'reviewing') tickHtml = `Analysing via ${esc(s.model || a.model)}${s.attempts > 1 ? ` (attempt ${s.attempts})` : ''}…`;
    else if (s.status === 'retry_in_progress') tickHtml = `<span class="status retry">Retrying after a transient error (attempt ${s.attempts})…</span>`;
    else if (s.status === 'completed') tickHtml = `<span class="tag ${recTone(s.result.recommendation)}">${esc(recLabel(s.result.recommendation))}</span> <span class="mono" style="color:var(--dim)">confidence ${pct(s.result.confidence)}%</span>`;
    else if (s.status === 'failed') tickHtml = `<span style="color:var(--critical)">Failed: ${esc(s.error)}</span>`;
    else tickHtml = 'Waiting';
    setRowStatus(a.key, s.status, tickHtml);
  });

  const o = job.orchestrator;
  if (prevAgentStatus.orch !== o.status) {
    if (o.status === 'completed') appendAudit(`Orchestrator consolidation complete — ${recLabel(o.result.decision)}, ${(o.result.conflicts || []).length} conflict(s).`, 'Orchestrator', false);
    if (o.status === 'failed') appendAudit(`Orchestrator consolidation failed: ${o.error}`, 'Orchestrator', false);
    prevAgentStatus.orch = o.status;
  }
  let oTick;
  if (o.status === 'reviewing') oTick = `Comparing six analyses · detecting conflicts · ranking risks${o.attempts > 1 ? ` (attempt ${o.attempts})` : ''}…`;
  else if (o.status === 'retry_in_progress') oTick = `<span class="status retry">Retrying after a transient error (attempt ${o.attempts})…</span>`;
  else if (o.status === 'completed') oTick = `<span class="tag ${recTone(o.result.decision)}">${esc(recLabel(o.result.decision))}</span> <span class="mono" style="color:var(--dim)">${(o.result.conflicts || []).length} conflicts · ${(o.result.decision_conditions || []).length} conditions</span>`;
  else if (o.status === 'failed') oTick = `<span style="color:var(--critical)">Failed: ${esc(o.error)}</span>`;
  else oTick = 'Waiting for all six analyses';
  setRowStatus('orch', o.status, oTick);
}

function finalizeLiveRun(job) {
  setRunningUI(false);
  currentAgents = AGENTS_META.map((a) => ({ key: a.key, name: job.agents[a.key].name, department: job.agents[a.key].department, model: job.agents[a.key].model, status: job.agents[a.key].status, result: job.agents[a.key].result, error: job.agents[a.key].error }));
  currentOrchestrator = job.orchestrator;

  const okCount = currentAgents.filter((a) => a.status === 'completed').length;
  const noteEl = document.getElementById('agentRunNote');
  if (job.status === 'failed') {
    noteEl.innerHTML = `<div class="error-banner"><b>Live analysis failed.</b> ${esc(job.error || 'All six departmental agents failed to return a valid analysis.')} Try Reset and run again — Hugging Face's free-tier Inference Providers can be temporarily overloaded.</div>`;
    document.getElementById('toAnalyses').disabled = true;
  } else {
    const parts = [`Live analysis complete: ${okCount}/6 agents succeeded.`];
    if (job.orchestrator.status === 'completed') parts.push('Orchestrator consolidation complete.');
    else parts.push(`Orchestrator consolidation ${job.orchestrator.status}${job.orchestrator.error ? ': ' + job.orchestrator.error : '.'}`);
    noteEl.textContent = parts.join(' ');
    document.getElementById('toAnalyses').disabled = false;
  }
}

/* ---------------- mode badge ---------------- */
function renderModeBadge(containerId, mode) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!mode) { el.innerHTML = ''; return; }
  if (mode === 'live') el.innerHTML = `<div class="mode-badge live"><span class="dot"></span>LIVE AI ANALYSIS — 6 models via Hugging Face</div>`;
  else el.innerHTML = `<div class="mode-badge demo"><span class="dot"></span>ILLUSTRATIVE DEMO DATA — recorded transcript, not a live call</div>`;
}

/* ---------------- screen 5: departmental analyses ---------------- */
function renderPanes() {
  const tabs = document.getElementById('tabs');
  const panes = document.getElementById('panes');
  tabs.innerHTML = ''; panes.innerHTML = '';
  if (!currentAgents || !currentAgents.length) {
    panes.innerHTML = '<div class="note">No analysis has been run yet. Go back to Screen 03 and run a live or demo review.</div>';
    return;
  }
  currentAgents.forEach((a, i) => {
    const t = document.createElement('button');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', i === 0);
    t.textContent = a.name + (a.status === 'failed' ? ' ⚠' : '');
    t.onclick = () => selTab(i);
    tabs.appendChild(t);

    const p = document.createElement('div');
    p.className = 'pane' + (i === 0 ? ' on' : '');
    if (a.status !== 'completed' || !a.result) {
      p.innerHTML = `<div class="error-banner"><b>${esc(a.name)} did not return a usable analysis.</b> ${esc(a.error || 'Unknown error.')}</div>`;
    } else {
      const r = a.result;
      p.innerHTML = `
        <div class="pane-head">
          <div><h4>${esc(a.name)}</h4><div class="mono" style="font-size:11px;color:var(--dim)">${esc(a.department)} · ${esc(a.model || '')}</div></div>
          <div style="text-align:right">
            <span class="tag ${recTone(r.recommendation)}">${esc(recLabel(r.recommendation))}</span>
            <div class="conf" style="justify-content:flex-end;margin-top:8px">Confidence
              <span class="track"><i style="width:${pct(r.confidence)}%"></i></span>${pct(r.confidence)}%</div>
          </div>
        </div>
        <div class="card" style="margin-bottom:16px"><p style="margin:0;font-size:14px">${esc(r.executive_summary)}</p></div>
        <div class="card blk" style="margin-bottom:14px"><h5>Findings</h5>
          <ul>${(r.findings || []).map((f) => `<li>${esc(f.finding)}${(f.evidence || []).length ? ' ' + f.evidence.map(citeChip).join(' ') : ''}</li>`).join('') || '<li style="color:var(--dim)">None recorded.</li>'}</ul>
        </div>
        <div class="card blk" style="margin-bottom:14px"><h5>Risks</h5>
          <table><tbody>${(r.risks || []).map((rk) => `<tr><td style="width:78px"><span class="tag ${sevTone(rk.severity)}">${esc(rk.severity)}</span></td><td>${esc(rk.risk)}<div style="color:var(--muted);font-size:12px;margin-top:3px">${esc(rk.mitigation)}</div>${(rk.evidence || []).length ? `<div style="margin-top:5px">${rk.evidence.map(citeChip).join(' ')}</div>` : ''}</td></tr>`).join('') || '<tr><td style="color:var(--dim)">None recorded.</td></tr>'}</tbody></table>
        </div>
        <div class="grid g2">
          <div class="card blk"><h5>Assumptions</h5><ul>${li(r.assumptions)}</ul></div>
          <div class="card blk"><h5>Missing information</h5><ul>${li(r.missing_information)}</ul></div>
        </div>`;
    }
    panes.appendChild(p);
  });
}
function citeChip(label) { return `<span class="chip cite" title="${esc(label)}">${esc(label)}</span>`; }
function selTab(i) {
  const tabs = document.getElementById('tabs'), panes = document.getElementById('panes');
  [...tabs.children].forEach((t, j) => t.setAttribute('aria-selected', i === j));
  [...panes.children].forEach((p, j) => p.classList.toggle('on', i === j));
}

/* ---------------- screen 4: orchestrator ---------------- */
function renderOrchestratorScreen() {
  const el = document.getElementById('orchestratorContent');
  if (!currentOrchestrator) { el.innerHTML = '<div class="note">No analysis has been run yet. Go back to Screen 03.</div>'; return; }
  if (currentOrchestrator.status === 'failed') {
    el.innerHTML = `<div class="error-banner"><b>Orchestrator consolidation failed.</b> ${esc(currentOrchestrator.error)}<br><br>The six departmental analyses on Screen 05 are still valid and can be reviewed individually. Reset and run again to retry consolidation.</div>`;
    return;
  }
  if (currentOrchestrator.status !== 'completed' || !currentOrchestrator.result) {
    el.innerHTML = '<div class="note">Orchestrator consolidation has not completed yet.</div>';
    return;
  }
  const o = currentOrchestrator.result;

  el.innerHTML = `
    <div class="verdict" style="margin-bottom:24px">
      <div>
        <div class="vl">Orchestrator decision</div>
        <div class="vv"><span class="tag ${recTone(o.decision)}" style="font-size:15px;padding:6px 12px">${esc(recLabel(o.decision))}</span></div>
        <div class="vn">${esc(o.executive_rationale || '')}</div>
      </div>
      <div style="text-align:right">
        <div class="conf" style="justify-content:flex-end">Confidence <span class="track"><i style="width:${pct(o.confidence)}%"></i></span>${pct(o.confidence)}%</div>
        <div style="margin-top:8px">${o.human_decision_required ? '<span class="tag t-crit">Human decision required</span>' : '<span class="tag t-ok">No human gate flagged</span>'}</div>
      </div>
    </div>

    <div class="grid g2">
      <div class="bucket fact"><h4>Where the agents agree</h4><ul>${li(o.agreement)}</ul></div>
      <div class="bucket ask"><h4>Unresolved questions</h4><ul>${li(o.unresolved_questions)}</ul></div>
    </div>

    <h3 class="sec">Where the agents conflict</h3>
    ${(o.conflicts || []).map((c) => `
      <div class="card conflict-card" style="margin-bottom:12px">
        <div class="ch">
          <div style="font-family:var(--display);font-size:19px;font-weight:600;color:var(--navy)">${esc(c.issue)}</div>
          <span class="tag ${/escalat/i.test(c.resolution || '') ? 't-crit' : 't-ok'}">${esc(c.resolution || 'Unresolved')}</span>
        </div>
        <ul>${(c.positions || []).map((p) => `<li>${esc(p)}</li>`).join('') || '<li style="color:var(--dim)">No positions recorded.</li>'}</ul>
      </div>`).join('') || '<div class="note">No conflicts recorded.</div>'}

    <h3 class="sec">Decision conditions</h3>
    <div class="card" style="padding:0">
      <table><thead><tr><th>Condition</th><th style="width:110px">Owner</th><th>Verification</th></tr></thead><tbody>
        ${(o.decision_conditions || []).map((c) => `<tr><td>${esc(c.condition)}</td><td class="mono" style="font-size:11.5px">${esc(c.owner)}</td><td style="color:var(--muted);font-size:12.5px">${esc(c.verification)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--dim)">None recorded.</td></tr>'}
      </tbody></table>
    </div>

    <h3 class="sec">Top risks</h3>
    <div class="card" style="padding:0">
      <table><thead><tr><th style="width:90px">Severity</th><th>Risk</th><th>Control</th></tr></thead><tbody>
        ${(o.top_risks || []).map((r) => `<tr><td><span class="tag ${sevTone(r.severity)}">${esc(r.severity)}</span></td><td>${esc(r.risk)}</td><td style="color:var(--muted);font-size:12.5px">${esc(r.control)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--dim)">None recorded.</td></tr>'}
      </tbody></table>
    </div>`;
}

/* ---------------- screen 6: report (part 1) ---------------- */
function renderReportScreen() {
  const el = document.getElementById('reportContent');
  if (!currentOrchestrator || currentOrchestrator.status !== 'completed') {
    el.innerHTML = '<div class="note">The executive report requires a completed Orchestrator consolidation. Go back to Screen 03 / 04.</div>';
    return;
  }
  const o = currentOrchestrator.result;
  const p = currentProject || {};
  const successfulAgents = (currentAgents || []).filter((a) => a.status === 'completed');

  el.innerHTML = `
    <div class="report">
      <div class="rep-head">
        <div>
          <h4>${esc(p.title || 'Untitled project')}</h4>
          <div class="mono" style="color:var(--dim)">${esc(p.site || '')} · Issued ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
        </div>
        <div style="text-align:right">
          <div class="mono" style="font-size:10px;letter-spacing:.15em;color:var(--dim);text-transform:uppercase">Decision</div>
          <div style="font-family:var(--display);font-size:26px;font-weight:700;color:var(--signal)">${esc(recLabel(o.decision))}</div>
        </div>
      </div>

      <div class="rep-sec"><h5>Executive rationale</h5><p>${esc(o.executive_rationale)}</p></div>

      <div class="rep-sec">
        <div class="grid g3" style="margin-bottom:6px">
          <div class="card kpi" style="background:var(--panel-2)"><div class="k-label">Confidence</div><div class="k-val" style="font-size:22px">${pct(o.confidence)}%</div><div class="k-note">Orchestrator consolidation</div></div>
          <div class="card kpi" style="background:var(--panel-2)"><div class="k-label">Conflicts</div><div class="k-val" style="font-size:22px">${(o.conflicts || []).length}</div><div class="k-note">Require human resolution</div></div>
          <div class="card kpi" style="background:var(--panel-2)"><div class="k-label">Human decision</div><div class="k-val" style="font-size:22px;color:${o.human_decision_required ? 'var(--critical)' : 'var(--ok)'}">${o.human_decision_required ? 'Required' : 'Optional'}</div><div class="k-note">${(o.decision_conditions || []).length} condition(s)</div></div>
        </div>
      </div>

      <div class="rep-sec">
        <h5>Departmental positions</h5>
        <table>
          <thead><tr><th>Agent</th><th>Model</th><th>Recommendation</th><th>Confidence</th><th>Key finding</th></tr></thead>
          <tbody>${successfulAgents.map((a) => `<tr><td>${esc(a.name)}</td><td class="mono" style="font-size:10.5px">${esc(a.model || '')}</td><td><span class="tag ${recTone(a.result.recommendation)}">${esc(recLabel(a.result.recommendation))}</span></td><td class="mono">${pct(a.result.confidence)}%</td><td>${esc((a.result.findings || [])[0]?.finding || '')}</td></tr>`).join('')}
          ${(currentAgents || []).filter((a) => a.status !== 'completed').map((a) => `<tr><td>${esc(a.name)}</td><td class="mono" style="font-size:10.5px">${esc(a.model || '')}</td><td><span class="tag t-mute">No result</span></td><td class="mono">—</td><td style="color:var(--critical)">${esc(a.error || 'Failed to respond')}</td></tr>`).join('')}</tbody>
        </table>
      </div>

      <div class="rep-sec">
        <h5>Decision conditions</h5>
        <ul>${(o.decision_conditions || []).map((c) => `<li><b>${esc(c.owner || 'owner tbd')}:</b> ${esc(c.condition)}${c.verification ? ` <span style="color:var(--muted)">— verify via ${esc(c.verification)}</span>` : ''}</li>`).join('') || '<li style="color:var(--dim)">None recorded.</li>'}</ul>
      </div>

      <div class="rep-sec">
        <h5>Top risks</h5>
        <table><tbody>${(o.top_risks || []).map((r) => `<tr><td style="width:78px"><span class="tag ${sevTone(r.severity)}">${esc(r.severity)}</span></td><td>${esc(r.risk)}<div style="color:var(--muted);font-size:12px;margin-top:3px">${esc(r.control)}</div></td></tr>`).join('') || '<tr><td style="color:var(--dim)">None recorded.</td></tr>'}</tbody></table>
      </div>

      <div class="rep-sec"><h5>Unresolved questions</h5><ul>${li(o.unresolved_questions)}</ul></div>

      <div class="rep-sec">
        <h5>Limitations of this assessment</h5>
        <p style="color:var(--muted);font-size:12.5px">This is a preliminary multidisciplinary assessment produced by six small open-weight language models with human-editable prompts and no autonomous authority. It does not replace engineering validation, formal safety certification, legal or regulatory approval, or supplier quotation. DIR'A does not guarantee project success and does not make the decision.</p>
      </div>
    </div>`;
}

/* ---------------- screen 6: decision (part 2) ---------------- */
const OPT_LIST = ['Proceed', 'Proceed with conditions', 'Request more information', 'Request redesign', 'Do not proceed at this stage'];
const OPT_DESC = {
  'Proceed': 'Approve as submitted. No conditions attached.',
  'Proceed with conditions': 'Approve subject to the required conditions being closed before commissioning.',
  'Request more information': 'Return to the submitter for the missing documents before any decision.',
  'Request redesign': 'Send back for rework of the design or schedule.',
  'Do not proceed at this stage': 'Reject for now. Record the reasoning for future resubmission.'
};
const DECISION_TO_OPTION = {
  approve: 'Proceed',
  approve_with_conditions: 'Proceed with conditions',
  revise_and_resubmit: 'Request redesign',
  reject: 'Do not proceed at this stage',
  analysis_incomplete: 'Request more information'
};
function renderDecisionScreen() {
  const decision = currentOrchestrator && currentOrchestrator.status === 'completed' && currentOrchestrator.result ? currentOrchestrator.result.decision : null;
  const recommended = DECISION_TO_OPTION[decision] || null;
  const opts = document.getElementById('opts');
  opts.innerHTML = OPT_LIST.map((t, i) => `
    <label class="opt${t === recommended ? ' sel' : ''}" id="opt-${i}">
      <input type="radio" name="dec" value="${esc(t)}" ${t === recommended ? 'checked' : ''} onchange="pickOpt(${i})">
      <span><span class="ot">${esc(t)}${t === recommended ? "<span class=\"rec-flag\">DIR'A recommendation</span>" : ''}</span>
      <span class="od">${esc(OPT_DESC[t])}</span></span>
    </label>`).join('');
  document.getElementById('signed').innerHTML = '';
}
function pickOpt(i) {
  OPT_LIST.forEach((_, j) => document.getElementById('opt-' + j).classList.toggle('sel', i === j));
}
function recordDecision() {
  const checked = document.querySelector('input[name=dec]:checked');
  const name = document.getElementById('execName').value.trim();
  const justification = document.getElementById('just').value.trim();
  const box = document.getElementById('signed');
  if (!checked) { box.innerHTML = '<div class="note" style="border-color:var(--critical);color:var(--critical)">Select an outcome before recording a decision.</div>'; return; }
  if (!name) { box.innerHTML = '<div class="note" style="border-color:var(--critical);color:var(--critical)">Executive name is required before a decision can be recorded.</div>'; return; }
  if (!justification) { box.innerHTML = '<div class="note" style="border-color:var(--critical);color:var(--critical)">Justification is required before a decision can be recorded.</div>'; return; }

  const v = checked.value;
  const ts = new Date();
  box.innerHTML = `<div class="locked">
    <div class="lt">Decision recorded — ${esc(v)}</div>
    <div class="mono" style="font-size:11px;color:var(--muted);margin-top:6px">${esc(name)} · ${formatTs(ts.toISOString())} · PRJ-2026-0147</div>
    <p style="margin:10px 0 0;font-size:13px">${esc(justification)}</p>
    <p style="margin:10px 0 0;font-size:12.5px;color:var(--muted)">Written to the audit trail.</p>
  </div>`;
  appendAudit(justification, name, true, `Human decision: ${v}.`);
  appendAudit('Follow-up actions issued for any blocking conditions.', 'System', false);
}

/* ---------------- screen 7: audit trail (localStorage) ---------------- */
const AUDIT_KEY = 'dira_audit_trail_v1';
function loadAudit() { try { return JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]'); } catch { return []; } }
function saveAudit(arr) { localStorage.setItem(AUDIT_KEY, JSON.stringify(arr)); }
function appendAudit(text, who, human, emphasis) {
  const arr = loadAudit();
  arr.push({ ts: new Date().toISOString(), text, who, human: !!human, emphasis: emphasis || null });
  saveAudit(arr);
  if (document.getElementById('s7').classList.contains('on')) renderTrail();
}
function renderTrail() {
  const arr = loadAudit();
  const el = document.getElementById('trail');
  if (!arr.length) { el.innerHTML = '<div class="note">No actions recorded yet in this browser. Submit a project on Screen 02 and run an analysis to populate the trail.</div>'; return; }
  el.innerHTML = arr.map((e) => `<div class="tr${e.human ? ' human' : ''}"><div class="ts">${formatTs(e.ts)}</div><div class="tt">${e.emphasis ? `<b>${esc(e.emphasis)}</b> ` : ''}${esc(e.text)}</div><div class="actor">${esc(e.who)}</div></div>`).join('');
}
function clearAuditTrail() {
  if (window.confirm('Clear the local audit trail? This cannot be undone.')) { localStorage.removeItem(AUDIT_KEY); renderTrail(); }
}

/* ---------------- boot ---------------- */
go(1);
checkHealth();
