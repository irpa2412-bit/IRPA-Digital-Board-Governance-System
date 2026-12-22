import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotPath = path.join(root, "reports/trial-cleanup-metadata.snapshot.json");
const htmlPath = path.join(root, "reports/trial-cleanup-inventory.html");
const csvPath = path.join(root, "reports/trial-cleanup-inventory.csv");
const TYPES = new Set(["document","register file","envelope","signed copy","archive","attachment","folder","other"]);
const columns = [
  "id","name","driveLink","type","currentFolderPath","folderDepth","createdDate","creatorOffice",
  "trialEvidence","linkedFirestoreRecord","hasActualReference","actualRecordReferences","signed","authorised",
  "archived","retentionHold","donorHold","safetyClass","reason","selectable","action"
];
const clean = value => value == null ? "" : String(value).trim();
const flag = value => value === true ? "true" : "false";
const escapeHtml = value => clean(value).replace(/[&<>"']/g, character => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[character]));
const csvCell = value => {
  const text = Array.isArray(value) ? value.join("; ") : value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? "\"" + text.replace(/"/g, "\"\"") + "\"" : text;
};
function positiveTrialEvidence(item) {
  return [
    clean(item.recordOrigin).toUpperCase() === "TRIAL",
    clean(item.environment).toUpperCase() === "TRIAL",
    item.trialData === true,
    item.isTrial === true,
    item.fixtureMarker === true,
    item.folderTrialMarker === true
  ].some(Boolean);
}
function protectedReasons(item) {
  const reasons = [];
  const actual = clean(item.recordOrigin).toUpperCase() === "ACTUAL" ||
    clean(item.environment).toUpperCase() === "ACTUAL" ||
    item.isTrial === false || item.trialData === false;
  if (actual) reasons.push("ACTUAL item or explicit ACTUAL marker");
  if (item.hasAnyReference === true || item.hasReferences === true || Number(item.referenceCount || 0) > 0 || (Array.isArray(item.referencedBy) && item.referencedBy.length)) reasons.push("referenced by another record");
  if (item.hasActualReference === true || (Array.isArray(item.actualRecordReferences) && item.actualRecordReferences.length)) reasons.push("referenced by an ACTUAL record");
  if (item.signed === true || item.signedAt) reasons.push("signed");
  if (item.authorised === true || item.authorized === true || ["AUTHORISED","AUTHORIZED"].includes(clean(item.approvalStatus).toUpperCase())) reasons.push("authorised");
  if (item.archived === true || item.archivedAt) reasons.push("archived");
  if (item.retentionHold === true || item.donorHold === true || item.legalHold === true) reasons.push("retention, donor or legal hold");
  return reasons;
}
export function classifyInventoryItem(item, children = []) {
  const type = clean(item.type).toLowerCase();
  const registerEntry = item.registerEntry === true || item.recordKind === "REGISTER_ENTRY";
  const trialEvidence = positiveTrialEvidence(item);
  const protectedList = protectedReasons(item);
  if (protectedList.length) return { safetyClass:"PROTECTED", trialEvidence, reason:protectedList.join("; "), selectable:false, registerEntry };
  if (registerEntry) return { safetyClass:"REVIEW", trialEvidence, reason:"Register entries are never erased. Propose a deletion note and retain the audit record.", selectable:false, registerEntry:true };
  if (!TYPES.has(type)) return { safetyClass:"REVIEW", trialEvidence, reason:"Item type is missing or unsupported.", selectable:false, registerEntry:false };
  if (!trialEvidence) return { safetyClass:"REVIEW", trialEvidence:false, reason:"Positive stored TRIAL evidence is missing.", selectable:false, registerEntry:false };
  if (type === "folder") {
    const childResults = children.map(child => classifyInventoryItem(child, child.children || []));
    if (!childResults.every(result => result.safetyClass === "SAFE-TO-DELETE")) {
      return { safetyClass:"REVIEW", trialEvidence:true, reason:"Folder is not safe: every descendant must be proven TRIAL and SAFE-TO-DELETE.", selectable:false, registerEntry:false };
    }
  }
  return { safetyClass:"SAFE-TO-DELETE", trialEvidence:true, reason:"Positive TRIAL evidence; no ACTUAL reference, signature, authorisation, archive or hold was found.", selectable:true, registerEntry:false };
}
export function normaliseInventoryItem(item) {
  const classification = classifyInventoryItem(item, Array.isArray(item.children) ? item.children : []);
  const type = TYPES.has(clean(item.type).toLowerCase()) ? clean(item.type).toLowerCase() : "other";
  return {
    id:clean(item.id),
    name:clean(item.name),
    driveLink:clean(item.driveLink),
    type,
    currentFolderPath:clean(item.currentFolderPath),
    folderDepth:Number.isInteger(Number(item.folderDepth)) ? Number(item.folderDepth) : "",
    createdDate:clean(item.createdDate),
    creatorOffice:clean(item.creatorOffice),
    trialEvidence:classification.trialEvidence ? "TRIAL" : "NOT PROVEN",
    linkedFirestoreRecord:clean(item.linkedFirestoreRecord),
    referenceNumber:clean(item.referenceNumber),
    hasAnyReference:item.hasAnyReference === true || item.hasReferences === true || Number(item.referenceCount || 0) > 0 || (Array.isArray(item.referencedBy) && item.referencedBy.length > 0),
    hasActualReference:item.hasActualReference === true || (item.actualRecordReferences || []).length > 0,
    actualRecordReferences:Array.isArray(item.actualRecordReferences) ? item.actualRecordReferences : [],
    signed:item.signed === true || Boolean(item.signedAt),
    authorised:item.authorised === true || item.authorized === true,
    archived:item.archived === true || Boolean(item.archivedAt),
    retentionHold:item.retentionHold === true || item.legalHold === true,
    donorHold:item.donorHold === true,
    safetyClass:classification.safetyClass,
    reason:classification.reason,
    selectable:classification.selectable,
    action:classification.registerEntry ? "RETAIN_REGISTER_ENTRY_AND_ADD_DELETION_NOTE" : "OWNER_REVIEW_REQUIRED"
  };
}
function renderHtml(items, state) {
  const rows = items.map((item,index) => {
    const checkbox = item.safetyClass === "SAFE-TO-DELETE"
      ? `<input type="checkbox" class="select-item" aria-label="Select ${escapeHtml(item.id)}" data-id="${escapeHtml(item.id)}">`
      : "Not selectable";
    const mark=value=>value?"Yes":"No";
    return `<tr data-class="${escapeHtml(item.safetyClass)}" data-type="${escapeHtml(item.type)}" data-environment="${escapeHtml(item.trialEvidence)}"><td>${checkbox}</td><td>${escapeHtml(item.safetyClass)}</td><td>${escapeHtml(item.id)}</td><td>${escapeHtml(item.name)}</td><td>${escapeHtml(item.driveLink)}</td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.currentFolderPath)}</td><td>${escapeHtml(item.folderDepth)}</td><td>${escapeHtml(item.createdDate)}</td><td>${escapeHtml(item.creatorOffice)}</td><td>${escapeHtml(item.trialEvidence)}</td><td>${escapeHtml(item.referenceNumber)}</td><td>${escapeHtml(item.linkedFirestoreRecord)}</td><td>${mark(item.hasAnyReference)}</td><td>${mark(item.hasActualReference)}</td><td>${mark(item.signed)}</td><td>${mark(item.authorised)}</td><td>${mark(item.archived)}</td><td>${mark(item.retentionHold)}</td><td>${mark(item.donorHold)}</td><td>${escapeHtml(item.reason)}</td></tr>`;
  }).join("\n");
  const stateMessage = state === "READY"
    ? `Metadata snapshot loaded: ${items.length} item(s). This is a read-only decision list; no Drive mutation has been performed.`
    : "NOT GENERATED: no authorised metadata snapshot was supplied. The list is deliberately empty; this does not mean there are no TRIAL items.";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>IRPA TRIAL Clean-up Checkable Inventory</title>
<style>
:root{color-scheme:light dark;font:14px/1.45 system-ui,sans-serif}body{margin:0;padding:16px;background:#f6f8f6;color:#17231d}main{max-width:1200px;margin:auto}h1{font-size:20px}p,small,label,button,input,select,td,th{font-size:12px}.notice{padding:12px;border:1px solid #87968d;border-radius:8px;background:#fff}.filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:14px 0;padding:12px;border:1px solid #bac5bd;border-radius:8px;background:#fff}.filters label{display:grid;gap:5px}.filters input,.filters select,button{min-height:38px;padding:8px;border:1px solid #68786e;border-radius:6px;background:#fff;color:#17231d}.filters button{background:#174c32;color:#fff;font-weight:700}.table-wrap{overflow:auto;background:#fff;border:1px solid #bac5bd;border-radius:8px}table{border-collapse:collapse;width:100%;min-width:980px}th,td{padding:8px;text-align:left;vertical-align:top;border-bottom:1px solid #d5ddd7}th{position:sticky;top:0;background:#e8eee9}td a{overflow-wrap:anywhere}.safe{font-weight:700;color:#17603b}.review{font-weight:700;color:#8a5900}.protected{font-weight:700;color:#9a2626}.status{margin:10px 0;font-weight:700}.toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.toolbar button{background:#174c32;color:#fff}.toolbar button:focus-visible,.filters input:focus-visible,.filters select:focus-visible{outline:3px solid #2563eb;outline-offset:2px}@media(max-width:520px){body{padding:10px}.filters{grid-template-columns:1fr}.toolbar button{width:100%}}
</style></head><body><main><h1>IRPA TRIAL Clean-up — Checkable Inventory</h1>
<p class="notice">${escapeHtml(stateMessage)} This page contains metadata only. It does not read file content, move, delete or rename any item. Signed, authorised, archived, ACTUAL, ACTUAL-referenced and held items are protected. Only SAFE-TO-DELETE items have selectable checkboxes; nothing is pre-checked. Register entries are retained.</p>
<div class="filters"><label>Search title, ID, reference or path<input id="search" type="search" autocomplete="off"></label><label>Safety class<select id="class"><option value="">All classes</option><option>SAFE-TO-DELETE</option><option>REVIEW</option><option>PROTECTED</option></select></label><label>Item type<select id="type"><option value="">All types</option>${[...TYPES].map(x=>`<option>${escapeHtml(x)}</option>`).join("")}</select></label><label>Environment evidence<select id="environment"><option value="">All</option><option>TRIAL</option><option>NOT PROVEN</option></select></label></div>
<div class="toolbar"><button id="copy" type="button">Copy checked IDs</button><button id="clear" type="button">Clear checked IDs</button><span id="selected" class="status" role="status">0 IDs selected</span></div>
<div class="table-wrap"><table><thead><tr><th>Select</th><th>Class</th><th>ID</th><th>Name</th><th>Drive link</th><th>Type</th><th>Current folder path</th><th>Depth</th><th>Created date</th><th>Creator office</th><th>TRIAL evidence</th><th>Reference number</th><th>Linked Firestore/register record</th><th>Any record reference</th><th>ACTUAL record reference</th><th>Signed</th><th>Authorised</th><th>Archived</th><th>Retention hold</th><th>Donor hold</th><th>Reason / review basis</th></tr></thead><tbody id="rows">${rows}</tbody></table></div>
<p class="notice">Deletion is not available from this report. The owner must return checked IDs; the exact IDs must pass a second dry-run; a D44 “WAITING FOR HUMAN: confirm permanent deletion” gate must show the count; and a manifest with names, IDs, hashes, time and deciding office must be written to the audit log. Never delete folders containing non-TRIAL items. Prefer moving items to a shallow archive location.</p>
</main><script>
const search=document.querySelector("#search"),cls=document.querySelector("#class"),type=document.querySelector("#type"),env=document.querySelector("#environment"),rows=[...document.querySelectorAll("#rows tr")],selected=document.querySelector("#selected");
function filter(){const q=search.value.toLowerCase();let count=0;for(const row of rows){const visible=(!q||row.textContent.toLowerCase().includes(q))&&(!cls.value||row.dataset.class===cls.value)&&(!type.value||row.dataset.type===type.value)&&(!env.value||row.dataset.environment===env.value);row.hidden=!visible;if(visible)count++;}document.querySelector("#results-count")?.remove();const marker=document.createElement("span");marker.id="results-count";marker.className="status";marker.textContent=count+" visible item(s)";document.querySelector(".toolbar").append(marker);}
function update(){const ids=[...document.querySelectorAll(".select-item:checked")].map(x=>x.dataset.id);selected.textContent=ids.length+" IDs selected";}
[search,cls,type,env].forEach(input=>input.addEventListener("input",filter));document.querySelector("#rows").addEventListener("change",update);
document.querySelector("#copy").addEventListener("click",async()=>{const ids=[...document.querySelectorAll(".select-item:checked")].map(x=>x.dataset.id);try{await navigator.clipboard.writeText(ids.join("\\n"));selected.textContent=ids.length+" IDs copied";}catch{selected.textContent="Clipboard unavailable; select IDs manually."; }});
document.querySelector("#clear").addEventListener("click",()=>{document.querySelectorAll(".select-item:checked").forEach(x=>x.checked=false);update();});filter();update();
</script></body></html>`;
}
function renderCsv(items) {
  return [columns.join(","), ...items.map(item => columns.map(key => csvCell(item[key])).join(","))].join("\r\n") + "\r\n";
}
export function renderTrialCleanupInventory(snapshot = {}) {
  const sourceItems = Array.isArray(snapshot.items) ? snapshot.items : [];
  const items = sourceItems.map(normaliseInventoryItem);
  const state = snapshot.snapshotStatus === "READY" ? "READY" : "NOT_RUN";
  return { html:renderHtml(items,state), csv:renderCsv(items), items, state };
}
function main() {
  const snapshot = fs.existsSync(snapshotPath) ? JSON.parse(fs.readFileSync(snapshotPath,"utf8")) : { snapshotStatus:"NOT_RUN", items:[] };
  const output = renderTrialCleanupInventory(snapshot);
  fs.mkdirSync(path.dirname(htmlPath),{recursive:true});
  fs.writeFileSync(htmlPath,output.html,"utf8");
  fs.writeFileSync(csvPath,output.csv,"utf8");
  process.stdout.write(JSON.stringify({state:output.state,itemCount:output.items.length,html:htmlPath,csv:csvPath})+"\n");
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
