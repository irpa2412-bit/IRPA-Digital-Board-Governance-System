import React, { useCallback, useEffect, useState } from "react";
import { getIdToken } from "firebase/auth";
import { auth } from "../firebase/config";
import { getGoogleDriveGatewayUrl, getTrialGoogleDriveGatewayUrl } from "../firebase/gatewayUrl";
import { IRPA_DOCUMENT_TYPES, IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES, documentGovernanceTier } from "../documents/irpaDocumentTypes.mjs";
import ControlledDocumentUpload from "../components/ControlledDocumentUpload";
import InitiatorFormReview from "./InitiatorFormReview.jsx";
import IrpaFormOutputActions from "../documents/IrpaFormOutputActions.jsx";

const CATEGORIES = ["Governance", "Administration", "Finance", "Procurement", "Programme", "Operations", "Human Resources", "Information Technology"];
const clean = value => String(value ?? "").trim();
function gatewayUrl() {
  let environment = "";
  try { environment = String(window.sessionStorage.getItem("irpaDataEnvironment") || "").toUpperCase(); } catch {}
  if (environment === "TRIAL") return getTrialGoogleDriveGatewayUrl().replace(/\/$/, "");
  if (environment === "ACTUAL") return getGoogleDriveGatewayUrl().replace(/\/$/, "");
  throw new Error("Choose Trial/Test or Actual Institutional Records in the Data Environment Gate before using Requests & Authorisations.");
}
async function api(path, method = "GET", body) {
  if (!auth.currentUser) throw new Error("Authentication is required.");
  const token = await getIdToken(auth.currentUser);
  let sessionId = "";
  try { sessionId = clean(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")); } catch {}
  const response = await fetch(gatewayUrl() + "/api/requests-authorisation/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(sessionId ? { "x-irpa-access-session": sessionId } : {}),
      ...(method === "GET" ? {} : { "Content-Type": "application/json" })
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(body || {}) }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || "Request authorisation service failed.");
  return data;
}
const dateLabel = value => value ? new Date(value).toLocaleString() : "—";
const documentEntries = Object.entries(IRPA_DOCUMENT_TYPES).filter(([key, spec]) =>
  key !== "DOCUMENT_REGISTER" && spec.issueScope !== "CENTRAL_AUTHORIZATION_ONLY" && !IRPA_DOCUMENT_GOVERNANCE_DIRECT_ISSUE_TYPES.includes(key) && spec.registration !== false && Array.isArray(spec.fields) && spec.fields.length
);
const fieldLabel = value => String(value).replace(/([A-Z])/g, " $1").replace(/^./, letter => letter.toUpperCase());

export default function GeneralRequestsWorkspace({ onSupportingDocumentUploaded }) {
  const [category, setCategory] = useState("Administration");
  const [requestType, setRequestType] = useState("");
  const [title, setTitle] = useState("");
  const [authoriserUid, setAuthoriserUid] = useState("");
  const [details, setDetails] = useState("");
  const [documentType, setDocumentType] = useState("");
  const [documentFields, setDocumentFields] = useState({});
  const [supportingDocument, setSupportingDocument] = useState(null);
  const [authorisers, setAuthorisers] = useState([]);
  const [mine, setMine] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [history, setHistory] = useState(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewToken, setReviewToken] = useState("");
  const [submittedOutput, setSubmittedOutput] = useState(null);
  const selectedDocumentSpec = documentType ? IRPA_DOCUMENT_TYPES[documentType] : null;
  const configuredTier = documentType ? documentGovernanceTier(documentType) : "tier2";
  const tier = Number(String(configuredTier || "tier2").replace("tier", ""));

  const refresh = useCallback(async () => {
    const [own, assigned] = await Promise.all([
      api("requests/mine"),
      api("requests/assigned")
    ]);
    setMine(own.requests || []);
    setTasks(assigned.tasks || []);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api("requests/mine"), api("requests/assigned")]).then(([own, assigned]) => {
      if (!active) return;
      setMine(own.requests || []);
      setTasks(assigned.tasks || []);
      setError("");
    }).catch(reason => { if (active) setError(reason?.message || "Requests could not be loaded."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const query = "authorisers?tier=" + encodeURIComponent(tier)
      + "&category=" + encodeURIComponent(category)
      + (documentType ? "&documentType=" + encodeURIComponent(documentType) : "");
    api(query).then(result => {
      if (!active) return;
      const rows = result.authorisers || [];
      setAuthorisers(rows);
      // Keep the selection explicit. Never preselect an officer for an ED-originated request.
      setAuthoriserUid(current => rows.some(row => row.uid === current) ? current : "");
    }).catch(reason => { if (active) setError(reason?.message || "Eligible authorisers could not be loaded."); });
    return () => { active = false; };
  }, [tier, category, documentType]);

  const reviewFields = [
    { label: "Category", value: category },
    { label: "Request type", value: requestType },
    { label: "Request title", value: title },
    { label: "Authorisation tier", value: "Tier " + tier },
    ...(Number(tier) === 3 ? [] : [{ label: "Authorising officer UID", value: authoriserUid }]),
    ...(selectedDocumentSpec ? [{ label: "Document to issue after approval", value: selectedDocumentSpec.label || documentType },
      ...selectedDocumentSpec.fields.map(field => ({ label: fieldLabel(field), value: documentFields[field] || "" }))] : []),
    ...(supportingDocument ? [{ label: "Supporting document reference", value: supportingDocument.reference || supportingDocument.id }] : []),
    ...(details ? [{ label: "Request details", value: details }] : [])
  ];
  const submit = event => {
    event.preventDefault();
    if (!event.currentTarget.reportValidity()) return;
    setReviewToken("IRPA-DRAFT-" + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)));
    setReviewOpen(true);
  };
  const confirmSubmit = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await api("requests", "POST", {
        category, requestType, title, tier: Number(tier),
        ...(Number(tier) === 3 ? {} : { authorisingOfficerUid: authoriserUid }),
        ...(documentType ? { documentType, documentFields } : {}),
        ...(supportingDocument ? { supportingDocument: { documentId: supportingDocument.id, reference: supportingDocument.reference } } : {}),
        details: details ? { description: details } : {}
      });
      const saved = result.request || {};
      setSubmittedOutput({
        title: "IRPA Request & Authorisation — " + title,
        fields: [...reviewFields,
          { label: "Tracking reference", value: saved.id || "Not returned" },
          { label: "Workflow status", value: saved.status || "SUBMITTED" }],
        reference: saved.id || "",
        qrValue: saved.id ? "IRPA-REQUEST-" + saved.id : "",
        issuedAt: saved.submittedAt || new Date().toISOString(),
        status: saved.status || "SUBMITTED"
      });
      setMessage("Request submitted. Tracking reference: " + (saved.id || "recorded") + ".");
      setReviewOpen(false);
      setRequestType(""); setTitle(""); setDetails(""); setDocumentType(""); setDocumentFields({}); setSupportingDocument(null); setHistory(null);
      await refresh();
    } catch (reason) { setError(reason?.message || "Request submission failed."); }
    finally { setBusy(false); }
  };

  const showHistory = async id => {
    setBusy(true); setError("");
    try { const result = await api("requests/" + encodeURIComponent(id) + "/timeline"); setHistory(result.request); }
    catch (reason) { setError(reason?.message || "Request history could not be loaded."); }
    finally { setBusy(false); }
  };

  const decide = async (task, action) => {
    if (action === "reject" && !clean(decisionReason)) { setError("Enter a reason before rejecting a request."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      await api("requests/" + encodeURIComponent(task.id) + "/" + action, "POST", action === "reject" ? { reason: decisionReason } : {});
      setMessage("Request " + (action === "approve" ? "approved." : "rejected.") + " Reference: " + task.id + ".");
      setDecisionReason(""); await refresh();
      if (history?.id === task.id) await showHistory(task.id);
    } catch (reason) { setError(reason?.message || "The request decision failed."); }
    finally { setBusy(false); }
  };

  const assign = async request => {
    if (!authoriserUid) { setError("Select an eligible authorising officer."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      await api("requests/" + encodeURIComponent(request.id) + "/assign", "POST", { authorisingOfficerUid: authoriserUid });
      setMessage("Authoriser assigned to request " + request.id + ".");
      await refresh();
    } catch (reason) { setError(reason?.message || "Authoriser assignment failed."); }
    finally { setBusy(false); }
  };

  return <section className="general-requests-workspace" aria-label="General requests and authorisations" data-testid="general-requests-workspace">
    <style>{`
      .general-requests-workspace{display:grid;gap:16px;min-width:0}
      .general-requests-workspace .request-panel{border:1px solid var(--irpa-readable-border,#cbd9d2);border-radius:10px;padding:14px;background:var(--irpa-readable-surface,#fff);min-width:0}
      .general-requests-workspace .request-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px}
      .general-requests-workspace label{display:grid;gap:5px;font-weight:650}
      .general-requests-workspace input,.general-requests-workspace select,.general-requests-workspace textarea{width:100%;max-width:100%;min-height:40px;padding:8px;border:1px solid var(--irpa-readable-border,#879b90);border-radius:6px;background:#fff;color:#17251e}
      .general-requests-workspace textarea{min-height:90px}
      .general-requests-workspace button{min-height:40px;padding:8px 13px;border:1px solid var(--irpa-readable-border,#879b90);border-radius:6px;font-weight:700}
      .general-requests-workspace .request-row{border-top:1px solid var(--irpa-readable-border,#d4ded8);padding:12px 0;display:grid;gap:8px}
      .general-requests-workspace .request-meta{display:flex;gap:8px;flex-wrap:wrap;color:var(--irpa-readable-muted,#43574b);font-size:.9rem}
      .general-requests-workspace .request-actions{display:flex;gap:8px;flex-wrap:wrap}
      .general-requests-workspace .request-error{color:#8b1e1e;font-weight:650}
      .general-requests-workspace .request-success{color:#175b35;font-weight:650}
      .general-requests-workspace ol{padding-left:22px}
      @media(max-width:650px){.general-requests-workspace .request-panel{padding:10px}}
    `}</style>
    <div className="request-panel">
      <h3>Submit a request</h3>
      <p>Requests are tracked separately from document issuance. Tier 1 and Tier 2 require an eligible authoriser; Tier 3 proceeds to destination without a separate authorisation decision.</p>
      <form onSubmit={submit}>
        <div className="request-grid">
          <label>Category<select value={category} onChange={event => setCategory(event.target.value)}>{CATEGORIES.map(value => <option key={value}>{value}</option>)}</select></label>
          <label>Request type<input required maxLength={100} value={requestType} onChange={event => setRequestType(event.target.value)} placeholder="e.g. Resource request"/></label>
          <label>Request title<input required maxLength={180} value={title} onChange={event => setTitle(event.target.value)} placeholder="Short request title"/></label>
          <label>Authorisation tier<input readOnly value={"Tier " + tier + (documentType ? " — set by the document register" : " — default organisational request tier")}/></label>
          {Number(tier) !== 3 && <label>Authorising officer<select required value={authoriserUid} onChange={event => setAuthoriserUid(event.target.value)}><option value="">Select an eligible officer</option>{authorisers.map(item => <option key={item.uid} value={item.uid}>{item.displayName} — {item.appointmentTitle}{item.delegated ? " · Delegated authority" : ""}</option>)}</select></label>}
          <label>Document to issue after approval<select value={documentType} onChange={event => { setDocumentType(event.target.value); setDocumentFields({}); }}><option value="">No document output</option>{documentEntries.map(([key, spec]) => <option key={key} value={key}>{spec.label || key}</option>)}</select></label>
        </div>
        {selectedDocumentSpec && <div className="request-panel" style={{marginTop:12}}>
          <h4>Document details — {selectedDocumentSpec.label || documentType}</h4>
          <div className="request-grid">{selectedDocumentSpec.fields.map(field => <label key={field}>{fieldLabel(field)}
            {/(items|description|purpose|inspection|condition|address|period|milestone)/i.test(field)
              ? <textarea required value={documentFields[field] || ""} onChange={event => setDocumentFields(current => ({ ...current, [field]: event.target.value }))}/>
              : <input required type={field.toLowerCase().includes("date") ? "date" : /amount|quantity|rate|tax/i.test(field) ? "number" : "text"} value={documentFields[field] || ""} onChange={event => setDocumentFields(current => ({ ...current, [field]: event.target.value }))}/>}
          </label>)}</div>
        </div>}
        <label style={{marginTop:12}}>Request details<textarea value={details} onChange={event => setDetails(event.target.value)} maxLength={4000} placeholder="Describe the request and its purpose."/></label>
        <div className="request-actions" style={{marginTop:12}}><button type="submit" disabled={busy || (Number(tier) !== 3 && !authoriserUid)}>{busy ? "Processing…" : "Submit request"}</button><button type="button" disabled={busy} onClick={() => refresh().catch(reason => setError(reason.message))}>Refresh requests</button></div>
      </form>
      <InitiatorFormReview
        open={reviewOpen}
        title={"IRPA Request & Authorisation — " + (title || requestType || "New Request")}
        subtitle={"Category: " + category + " · Tier " + tier + " · Review before submission"}
        fields={reviewFields}
        qrValue={reviewToken}
        busy={busy}
        confirmLabel="Submit request"
        onEdit={() => setReviewOpen(false)}
        onConfirm={confirmSubmit}
      />
      <div className="request-supporting-document" data-testid="request-supporting-document">
        <ControlledDocumentUpload
          purpose="Authorization Request Supporting Document"
          compact
          submitLabel="Upload Supporting Document"
          onUploaded={document => {
            setSupportingDocument(document);
            onSupportingDocumentUploaded?.(document);
          }}
        />
        {supportingDocument && <div className="request-attachment" role="status" style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",marginTop:10}}>
          <span><strong>Attached to this request:</strong> {supportingDocument.title || supportingDocument.fileName || "Supporting document"} · {supportingDocument.reference}</span>
          <button type="button" onClick={() => setSupportingDocument(null)}>Remove attachment</button>
        </div>}
        <p className="request-meta">Uploads are registered in the controlled-document archive. The request stores a verified link to the uploaded record.</p>
      </div>
    </div>
    {error && <p className="request-error" role="alert">{error}</p>}
    {message && <p className="request-success" role="status">{message}</p>}
    {submittedOutput && <div className="request-panel" aria-label="Submitted request document copies">
      <h3>Submitted request copies</h3>
      <p>These copies reflect the submitted request and its current authorisation status. They do not approve the request or issue the selected document.</p>
      <IrpaFormOutputActions {...submittedOutput}/>
    </div>}
    <div className="request-panel">
      <h3>Assigned authorisation inbox</h3>
      {tasks.length === 0 ? <p>No requests are currently assigned to this authority.</p> : tasks.map(task => <article className="request-row" key={task.id}>
        <strong>{task.title}</strong>
        <div className="request-meta"><span>{task.category} · {task.requestType}</span><span>Reference: {task.id}</span><span>Submitted: {dateLabel(task.submittedAt)}</span></div>
        <p>{task.details?.description || "No additional details."}</p>
        <label>Decision reason (required for rejection)<textarea value={decisionReason} onChange={event => setDecisionReason(event.target.value)} maxLength={2000}/></label>
        <div className="request-actions"><button type="button" disabled={busy} onClick={() => decide(task,"approve")}>Approve</button><button type="button" disabled={busy || !clean(decisionReason)} onClick={() => decide(task,"reject")}>Reject</button><button type="button" disabled={busy} onClick={() => showHistory(task.id)}>View history</button></div>
      </article>)}
    </div>
    <div className="request-panel">
      <h3>My requests</h3>
      {mine.length === 0 ? <p>No requests submitted by this authority.</p> : mine.map(request => <article className="request-row" key={request.id}>
        <strong>{request.title}</strong>
        <div className="request-meta"><span>{request.category} · {request.requestType}</span><span>Status: {request.status}</span><span>Reference: {request.id}</span><span>Submitted: {dateLabel(request.submittedAt)}</span></div>
        <div className="request-actions"><button type="button" disabled={busy} onClick={() => showHistory(request.id)}>View history</button>{request.status === "PENDING_AUTHORISATION" && authorisers.length > 0 && <button type="button" disabled={busy} onClick={() => assign(request)}>Assign selected authoriser</button>}{(request.status === "APPROVED" || request.status === "READY_FOR_DESTINATION") && request.documentType && <button type="button" disabled={busy} onClick={() => { const target = new URL(window.location.href); target.searchParams.set("documentGovernanceRequest", request.id); target.hash = "/documents/" + request.documentType.toLowerCase().replaceAll("_", "-"); window.location.assign(target.toString()); }}>Issue authorised document</button>}</div>
      </article>)}
    </div>
    {history && <div className="request-panel" aria-live="polite">
      <h3>Request history — {history.title}</h3>
      <p>Status: <strong>{history.status}</strong> · Reference: {history.id}</p>
      <ol>{(history.audit || []).map(event => <li key={event.id}><strong>{event.action}</strong> — {event.actorAuthorityRole || "Authority"} ({event.actorUid}) — {dateLabel(event.at)}{event.reason ? ": " + event.reason : ""}</li>)}</ol>
      <button type="button" onClick={() => setHistory(null)}>Close history</button>
    </div>}
  </section>;
}
