/* ================================================================
   DIR'A — Decision Dossier Viewer
   Renders the exact JSON produced by Aegis_AI_Seven_Open_Models_Colab.ipynb
   (aegis_complete_result.json). Runs entirely client-side; the loaded
   file is never sent anywhere.
   ================================================================ */

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function li(arr) {
  return (arr || []).map((x) => `<li>${esc(typeof x === 'string' ? x : JSON.stringify(x))}</li>`).join('') || '<li style="color:var(--dim)">None recorded.</li>';
}
function pct(x) { return Math.round((Number(x) || 0) * 100); }

/* Matches AGENTS / ORCHESTRATOR in the notebook's Section 1 config cell. */
const AGENT_META = {
  'Strategy': { model: 'Qwen/Qwen3-4B-Instruct-2507', focus: 'Business value, strategic alignment, stakeholders, alternatives, and success criteria' },
  'Finance': { model: 'microsoft/Phi-4-mini-instruct', focus: 'Costs, benefits, ROI assumptions, financial uncertainty, and sensitivity' },
  'Legal and Compliance': { model: 'ibm-granite/granite-3.3-2b-instruct', focus: 'Privacy, contracts, data residency, retention, auditability, and regulatory obligations' },
  'Cybersecurity': { model: 'mistralai/Mistral-7B-Instruct-v0.3', focus: 'Threats, attack surface, identity, encryption, supply chain, monitoring, and incident response' },
  'Operations': { model: 'HuggingFaceTB/SmolLM3-3B', focus: 'Implementation plan, staffing, integration, timeline, training, support, and measurable delivery' },
  'Safety and Risk': { model: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B', focus: 'Hazards, failure modes, human oversight, misuse, business continuity, and risk controls' }
};
const ORCHESTRATOR_META = { name: 'Executive Orchestrator', model: 'Qwen/Qwen3-8B-AWQ', fallback: 'Qwen/Qwen3-8B' };

const RECOMMENDATION_TONE = {
  approve: 't-ok',
  approve_with_conditions: 't-warn',
  revise_and_resubmit: 't-high',
  reject: 't-crit',
  analysis_incomplete: 't-mute'
};
function recTone(r) { return RECOMMENDATION_TONE[r] || 't-mute'; }
function recLabel(r) { return r ? String(r).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unknown'; }
function sevTone(s) { return { critical: 't-crit', high: 't-high', medium: 't-warn', low: 't-info' }[String(s || '').toLowerCase()] || 't-mute'; }
function resTone(text) { return /escalat/i.test(text || '') ? 't-crit' : 't-ok'; }
function citeChip(label) { return `<span class="chip cite" title="${esc(label)}">${esc(label)}</span>`; }

/* ---------------- top-level render ---------------- */
function renderDossier(result) {
  const el = document.getElementById('dossierContent');
  if (!result || typeof result !== 'object') {
    el.innerHTML = `<div class="error-banner"><b>This file is not a valid DIR'A dossier.</b> Expected a JSON object with "dossier" and "specialist_reports" fields.</div>`;
    return;
  }
  const dossier = result.dossier || {};
  const reports = Array.isArray(result.specialist_reports) ? result.specialist_reports : [];

  if (dossier.parse_error) {
    el.innerHTML = `
      ${renderRoster(result)}
      <div class="error-banner"><b>The orchestrator's response could not be parsed as JSON.</b> Showing the raw model output below.</div>
      <details open><summary>Raw orchestrator output</summary><div class="snippet">${esc(dossier.raw_response || '')}</div></details>
      <h3 class="sec">Departmental specialist reports</h3>
      <div class="tabs" id="specTabs" role="tablist"></div>
      <div id="specPanes"></div>`;
    paintSpecialistTabs(reports);
    return;
  }

  el.innerHTML = `
    ${renderRoster(result)}
    ${renderVerdict(dossier)}
    ${renderGrids(dossier)}
    ${renderConflicts(dossier)}
    ${renderConditions(dossier)}
    ${renderTopRisks(dossier)}
    <h3 class="sec">Departmental specialist reports</h3>
    <div class="tabs" id="specTabs" role="tablist"></div>
    <div id="specPanes"></div>`;
  paintSpecialistTabs(reports);
}

function renderRoster(result) {
  const reports = Array.isArray(result.specialist_reports) ? result.specialist_reports : [];
  const rows = Object.entries(AGENT_META).map(([name, meta]) => {
    const actual = reports.find((r) => r.agent === name);
    const modelUsed = actual ? actual.model_id : meta.model;
    return `<tr><td>${esc(name)}</td><td class="mono" style="font-size:11.5px">${esc(modelUsed)}</td><td style="color:var(--muted);font-size:12.5px">${esc(meta.focus)}</td></tr>`;
  }).join('');
  return `
    <h3 class="sec">Model roster${result.run_mode ? ` <span class="tag t-mute" style="margin-left:6px;vertical-align:2px">${esc(result.run_mode)}</span>` : ''}</h3>
    <div class="card" style="padding:0">
      <table><thead><tr><th>Agent</th><th>Model actually used</th><th>Focus</th></tr></thead><tbody>
        ${rows}
        <tr><td><b>${esc(ORCHESTRATOR_META.name)}</b></td><td class="mono" style="font-size:11.5px">${esc(result.orchestrator_model_id || ORCHESTRATOR_META.model)}</td><td style="color:var(--muted);font-size:12.5px">Consolidates the six specialist reports into one auditable decision dossier. Sees only their compact reports, never the source proposal.</td></tr>
      </tbody></table>
    </div>`;
}

function renderVerdict(d) {
  return `
    <div class="verdict" style="margin:20px 0">
      <div>
        <div class="vl">Orchestrator decision</div>
        <div class="vv"><span class="tag ${recTone(d.decision)}" style="font-size:15px;padding:6px 12px">${esc(recLabel(d.decision))}</span></div>
        <div class="vn">${esc(d.executive_rationale || 'No rationale recorded.')}</div>
      </div>
      <div style="text-align:right">
        <div class="conf" style="justify-content:flex-end">Confidence <span class="track"><i style="width:${pct(d.confidence)}%"></i></span>${pct(d.confidence)}%</div>
        <div style="margin-top:8px">${d.human_decision_required ? '<span class="tag t-crit">Human decision required</span>' : '<span class="tag t-ok">No human gate flagged</span>'}</div>
      </div>
    </div>`;
}

function renderGrids(d) {
  return `
    <div class="grid g2">
      <div class="bucket fact"><h4>Where the agents agree</h4><ul>${li(d.agreement)}</ul></div>
      <div class="bucket ask"><h4>Unresolved questions</h4><ul>${li(d.unresolved_questions)}</ul></div>
    </div>`;
}

function renderConflicts(d) {
  const conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
  if (!conflicts.length) return '<h3 class="sec">Where the agents conflict</h3><div class="note">No conflicts recorded.</div>';
  return `
    <h3 class="sec">Where the agents conflict</h3>
    ${conflicts.map((c) => `
      <div class="card conflict-card" style="margin-bottom:12px">
        <div class="ch">
          <div style="font-family:var(--display);font-size:19px;font-weight:600;color:var(--navy)">${esc(c.issue)}</div>
          <span class="tag ${resTone(c.resolution)}">${esc(c.resolution || 'Unresolved')}</span>
        </div>
        <ul>${(c.positions || []).map((p) => `<li>${esc(p)}</li>`).join('') || '<li style="color:var(--dim)">No positions recorded.</li>'}</ul>
      </div>`).join('')}`;
}

function renderConditions(d) {
  const conds = Array.isArray(d.decision_conditions) ? d.decision_conditions : [];
  return `
    <h3 class="sec">Decision conditions</h3>
    <div class="card" style="padding:0">
      <table><thead><tr><th>Condition</th><th style="width:110px">Owner</th><th>Verification</th></tr></thead><tbody>
        ${conds.map((c) => `<tr><td>${esc(c.condition)}</td><td class="mono" style="font-size:11.5px">${esc(c.owner)}</td><td style="color:var(--muted);font-size:12.5px">${esc(c.verification)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--dim)">None recorded.</td></tr>'}
      </tbody></table>
    </div>`;
}

function renderTopRisks(d) {
  const risks = Array.isArray(d.top_risks) ? d.top_risks : [];
  return `
    <h3 class="sec">Top risks</h3>
    <div class="card" style="padding:0">
      <table><thead><tr><th style="width:90px">Severity</th><th>Risk</th><th>Control</th></tr></thead><tbody>
        ${risks.map((r) => `<tr><td><span class="tag ${sevTone(r.severity)}">${esc(r.severity)}</span></td><td>${esc(r.risk)}</td><td style="color:var(--muted);font-size:12.5px">${esc(r.control)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--dim)">None recorded.</td></tr>'}
      </tbody></table>
    </div>`;
}

/* ---------------- specialist tabs ---------------- */
function paintSpecialistTabs(reports) {
  const tabs = document.getElementById('specTabs');
  const panes = document.getElementById('specPanes');
  tabs.innerHTML = ''; panes.innerHTML = '';
  if (!reports.length) { panes.innerHTML = '<div class="note">No specialist reports found in this file.</div>'; return; }
  reports.forEach((item, i) => {
    const t = document.createElement('button');
    t.className = 'tab'; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', i === 0);
    t.textContent = item.agent + ((item.report && item.report.parse_error) ? ' ⚠' : '');
    t.onclick = () => selSpecTab(i);
    tabs.appendChild(t);

    const p = document.createElement('div');
    p.className = 'pane' + (i === 0 ? ' on' : '');
    p.innerHTML = renderSpecialistPane(item);
    panes.appendChild(p);
  });
}
function selSpecTab(i) {
  const tabs = document.getElementById('specTabs'), panes = document.getElementById('specPanes');
  [...tabs.children].forEach((t, j) => t.setAttribute('aria-selected', i === j));
  [...panes.children].forEach((p, j) => p.classList.toggle('on', i === j));
}

function renderSpecialistPane(item) {
  const r = item.report || {};
  const chunks = Array.isArray(item.retrieved_chunks) ? item.retrieved_chunks : [];

  if (r.parse_error) {
    return `
      <div class="pane-head"><div><h4>${esc(item.agent)}</h4><div class="mono" style="font-size:11px;color:var(--dim)">${esc(item.model_id)}</div></div></div>
      <div class="error-banner"><b>This model's response could not be parsed as JSON.</b> Showing the raw output below.</div>
      <details open><summary>Raw model output</summary><div class="snippet">${esc(r.raw_response || '')}</div></details>
      ${renderChunks(chunks)}`;
  }

  return `
    <div class="pane-head">
      <div><h4>${esc(item.agent)}</h4><div class="mono" style="font-size:11px;color:var(--dim)">${esc(item.model_id)}</div></div>
      <div style="text-align:right">
        <span class="tag ${recTone(r.recommendation)}">${esc(recLabel(r.recommendation))}</span>
        <div class="conf" style="justify-content:flex-end;margin-top:8px">Confidence <span class="track"><i style="width:${pct(r.confidence)}%"></i></span>${pct(r.confidence)}%</div>
      </div>
    </div>
    <div class="card" style="margin-bottom:16px"><p style="margin:0;font-size:14px">${esc(r.executive_summary)}</p></div>

    <div class="card blk" style="margin-bottom:14px"><h5>Findings</h5>
      <ul>${(r.findings || []).map((f) => `<li>${esc(f.finding)}${(f.evidence || []).length ? ' ' + f.evidence.map(citeChip).join(' ') : ''}</li>`).join('') || '<li style="color:var(--dim)">None recorded.</li>'}</ul>
    </div>

    <div class="card blk" style="margin-bottom:14px"><h5>Risks</h5>
      <table><tbody>${(r.risks || []).map((rk) => `<tr><td style="width:78px"><span class="tag ${sevTone(rk.severity)}">${esc(rk.severity)}</span></td><td>${esc(rk.risk)}<div style="color:var(--muted);font-size:12px;margin-top:3px">${esc(rk.mitigation)}</div>${(rk.evidence || []).length ? `<div style="margin-top:5px">${rk.evidence.map(citeChip).join(' ')}</div>` : ''}</td></tr>`).join('') || '<tr><td style="color:var(--dim)">None recorded.</td></tr>'}</tbody></table>
    </div>

    <div class="grid g2" style="margin-bottom:14px">
      <div class="card blk"><h5>Assumptions</h5><ul>${li(r.assumptions)}</ul></div>
      <div class="card blk"><h5>Missing information</h5><ul>${li(r.missing_information)}</ul></div>
    </div>

    ${renderChunks(chunks)}`;
}

function renderChunks(chunks) {
  if (!chunks.length) return '';
  return `
    <details><summary>Retrieved evidence (${chunks.length} chunk${chunks.length === 1 ? '' : 's'})</summary>
      <table style="margin-top:10px"><thead><tr><th style="width:180px">Label</th><th style="width:70px">Score</th><th>Text</th></tr></thead><tbody>
        ${chunks.map((c) => `<tr><td class="mono" style="font-size:10.5px;white-space:nowrap">${esc(c.source)} · p${esc(c.page)} · c${esc(c.chunk_id)}</td><td class="mono" style="font-size:11px">${Number(c.score || 0).toFixed(3)}</td><td style="font-size:12.5px;color:var(--muted)">${esc(c.text)}</td></tr>`).join('')}
      </tbody></table>
    </details>`;
}

/* ---------------- file loading ---------------- */
const dzEl = document.getElementById('dzDossier');
const fileInputEl = document.getElementById('dossierFileInput');
const statusEl = document.getElementById('loadStatus');

function loadResultText(text, label) {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { statusEl.textContent = `Could not load ${label}: not valid JSON.`; return; }
  statusEl.textContent = `Loaded ${label}.`;
  renderDossier(parsed);
}
function loadFile(file) {
  statusEl.textContent = `Reading ${file.name}…`;
  const reader = new FileReader();
  reader.onload = () => loadResultText(reader.result, file.name);
  reader.onerror = () => { statusEl.textContent = `Could not read ${file.name}.`; };
  reader.readAsText(file);
}

dzEl.addEventListener('click', () => fileInputEl.click());
dzEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputEl.click(); } });
fileInputEl.addEventListener('change', () => { if (fileInputEl.files[0]) loadFile(fileInputEl.files[0]); fileInputEl.value = ''; });
['dragenter', 'dragover'].forEach((evt) => dzEl.addEventListener(evt, (e) => { e.preventDefault(); dzEl.classList.add('drag'); }));
['dragleave', 'drop'].forEach((evt) => dzEl.addEventListener(evt, (e) => { e.preventDefault(); dzEl.classList.remove('drag'); }));
dzEl.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });

document.getElementById('loadSampleBtn').addEventListener('click', async () => {
  statusEl.textContent = 'Loading sample…';
  try {
    const res = await fetch('sample-dossier.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    loadResultText(await res.text(), 'sample-dossier.json (FalconInspect smoke test run)');
  } catch (e) {
    statusEl.textContent = 'Could not load the sample file: ' + e.message;
  }
});
