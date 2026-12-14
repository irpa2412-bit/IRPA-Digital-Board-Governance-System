import React, { useCallback, useEffect, useState } from "react";
import { getIdToken } from "firebase/auth";
import { auth } from "../../firebase/config";
import { getGoogleDriveGatewayUrl } from "../../firebase/gatewayUrl";
import { getAccessAuthoritySession } from "../../firebase/data";

const clean = value => String(value ?? "").trim();
const requestId = () => globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));

export default function ElectronicStampWorkspace({ envelopeId, title = "Completed signed document" }) {
  const [isExecutiveDirector, setIsExecutiveDirector] = useState(false);
  const [authorityChecked, setAuthorityChecked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [placement, setPlacement] = useState({ page: 1, x: 36, y: 36, width: 120, height: 48, rotation: 0, opacity: 1 });

  useEffect(() => {
    let active = true;
    const checkAuthority = async () => {
      try {
        const session = await getAccessAuthoritySession();
        if (active) setIsExecutiveDirector(session?.authorityRole === "Executive Director");
      } catch {
        if (active) setIsExecutiveDirector(false);
      } finally {
        if (active) setAuthorityChecked(true);
      }
    };
    void checkAuthority();
    window.addEventListener("focus", checkAuthority);
    return () => {
      active = false;
      window.removeEventListener("focus", checkAuthority);
    };
  }, []);

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const request = useCallback(async (action, { method = "GET", body, pdf = false } = {}) => {
    if (!auth.currentUser) throw new Error("Sign in again before using the Executive Director electronic stamp.");
    if (!clean(envelopeId)) throw new Error("This completed document has no Gateway envelope reference.");
    const gateway = clean(getGoogleDriveGatewayUrl()).replace(/\/$/, "");
    if (!gateway) throw new Error("The production Gateway URL is not configured.");
    const token = await getIdToken(auth.currentUser);
    let accessSession = "";
    try { accessSession = clean(window.sessionStorage.getItem("irpaAccessAuthoritySessionId")); } catch {}
    const response = await fetch(
      gateway + "/api/electronic-stamp/envelopes/" + encodeURIComponent(envelopeId) + (action ? "/" + action : ""),
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Accept: pdf ? "application/pdf" : "application/json",
          ...(accessSession ? { "x-irpa-access-session": accessSession } : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        cache: "no-store"
      }
    );
    if (!response.ok) {
      const result = pdf ? {} : await response.json().catch(() => ({}));
      const failure = new Error(result.error || ("Electronic stamp request failed (HTTP " + response.status + ")."));
      failure.status = response.status;
      failure.code = result.code || "ELECTRONIC_STAMP_REQUEST_FAILED";
      throw failure;
    }
    return pdf ? response.blob() : response.json();
  }, [envelopeId]);

  const refreshVersions = useCallback(async () => {
    const result = await request("versions");
    if (result?.ok !== true || !Array.isArray(result.versions)) throw new Error("The Gateway returned an invalid stamp-version register.");
    setVersions(result.versions.slice().sort((a, b) => Number(b.versionNumber || 0) - Number(a.versionNumber || 0)));
  }, [request]);

  const openPreview = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      const blob = await request("preview", { method: "POST", body: placement, pdf: true });
      const url = URL.createObjectURL(blob);
      setPreviewUrl(previous => { if (previous) URL.revokeObjectURL(previous); return url; });
      setMessage("Preview generated. No document version, My Documents record or audit event has been written.");
    } catch (failure) {
      setError(failure?.message || "Unable to generate the stamp preview.");
    } finally { setBusy(false); }
  };

  const downloadVersion = async version => {
    setBusy(true); setError(""); setMessage("");
    try {
      const blob = await request("versions/" + encodeURIComponent(version.versionId) + "/download", { pdf: true });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = version.fileName || ("IRPA-stamped-" + version.versionId + ".pdf");
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      setMessage("Downloaded version " + version.versionNumber + ". The Gateway verified its SHA-256 before delivery.");
    } catch (failure) {
      setError(failure?.message || "Unable to download the stamped document version.");
    } finally { setBusy(false); }
  };

  const applyStamp = async () => {
    if (!window.confirm("Apply the Executive Director's saved stamp to this completed signed PDF? A new immutable version, My Documents record and audit event will be created. The signed original will remain preserved.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await request("apply", { method: "POST", body: { ...placement, requestId: requestId() } });
      if (result?.ok !== true || !result.version?.versionId) throw new Error("The Gateway did not confirm a completed stamp version.");
      await refreshVersions();
      setMessage("Stamp applied and SHA-256 read-back verified. Version " + result.version.versionNumber + " has been recorded in My Documents and the audit trail.");
      setPreviewUrl(previous => { if (previous) URL.revokeObjectURL(previous); return ""; });
    } catch (failure) {
      setError(failure?.message || "The stamp could not be applied.");
    } finally { setBusy(false); }
  };

  const restoreOriginal = async () => {
    if (!window.confirm("Restore the verified original signed PDF as a new version? The stamped version will remain preserved in the version history.")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await request("remove", { method: "POST", body: { requestId: requestId() } });
      if (result?.ok !== true || result?.restored !== true) throw new Error("The Gateway did not confirm restoration of the signed original.");
      await refreshVersions();
      setMessage("Original signed PDF restored as version " + result.version.versionNumber + ". The prior stamped version remains preserved.");
      setPreviewUrl(previous => { if (previous) URL.revokeObjectURL(previous); return ""; });
    } catch (failure) {
      setError(failure?.message || "Unable to restore the original signed PDF.");
    } finally { setBusy(false); }
  };

  if (!authorityChecked || !isExecutiveDirector || !envelopeId) return null;

  return <section className="panel electronic-stamp-workspace" style={{ marginTop: 12, border: "1px solid var(--border-color, #cbd5e1)" }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div><span className="eyebrow">EXECUTIVE DIRECTOR · ELECTRONIC STAMP</span><h4 style={{ margin: "5px 0" }}>Stamp completed signed PDF</h4><small>{title}</small></div>
      <button type="button" className="secondary-button" disabled={busy} onClick={async () => {
        const next = !expanded; setExpanded(next); setError(""); setMessage("");
        if (next) { setBusy(true); try { await refreshVersions(); } catch (failure) { setError(failure?.message || "Unable to load stamp history."); } finally { setBusy(false); } }
      }}>{expanded ? "Close stamp workspace" : "Open stamp workspace"}</button>
    </div>
    {expanded && <>
      <div className="form-grid" style={{ marginTop: 12 }}>
        {[
          ["page", "PDF page", 1, 1],
          ["x", "Horizontal position (pt)", 0, 1],
          ["y", "Vertical position (pt)", 0, 1],
          ["width", "Stamp width (pt)", 120, 1],
          ["height", "Stamp height (pt)", 48, 1],
          ["rotation", "Rotation (degrees)", 0, 1],
          ["opacity", "Opacity (0–1)", 1, 0.05]
        ].map(([key, label, fallback, step]) => <label className="form-field" key={key}>{label}
          <input type="number" min={key === "opacity" ? 0 : key === "rotation" ? -3600 : key === "page" ? 1 : 0} max={key === "opacity" ? 1 : key === "rotation" ? 3600 : undefined} step={step} value={placement[key] ?? fallback}
            onChange={event => setPlacement(previous => ({ ...previous, [key]: Number(event.target.value) }))} />
        </label>)}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        <button type="button" className="secondary-button" disabled={busy} onClick={openPreview}>{busy ? "Processing…" : "Preview placement"}</button>
        <button type="button" disabled={busy} onClick={applyStamp}>{busy ? "Processing…" : "Apply electronic stamp"}</button>
        <button type="button" className="secondary-button" disabled={busy || !versions.some(version => version.status === "Active" && version.operation === "APPLY")} onClick={restoreOriginal}>Restore original / remove stamp</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={async () => { setBusy(true); setError(""); try { await refreshVersions(); setMessage("Stamp version history refreshed."); } catch (failure) { setError(failure?.message || "Unable to refresh stamp history."); } finally { setBusy(false); } }}>Refresh history</button>
      </div>
      {previewUrl && <div style={{ marginTop: 14 }}><strong>Non-persistent preview</strong><iframe title="Electronic stamp PDF preview" src={previewUrl} style={{ display: "block", width: "100%", minHeight: 520, marginTop: 8, border: "1px solid var(--border-color, #cbd5e1)", borderRadius: 8 }} /></div>}
      <div style={{ marginTop: 16 }}><h4>Immutable stamp version history</h4>
        {versions.length === 0 ? <p className="muted">No electronic-stamp versions have been created for this completed document.</p> : <div className="table-wrap"><table><thead><tr><th>Version</th><th>Operation</th><th>Status</th><th>SHA-256</th><th>Action</th></tr></thead><tbody>{versions.map(version => <tr key={version.versionId}><td>{version.versionNumber}</td><td>{version.operation}</td><td>{version.status}</td><td style={{ maxWidth: 220, overflowWrap: "anywhere" }}>{version.stampedSha256}</td><td><button type="button" className="secondary-button" disabled={busy} onClick={() => downloadVersion(version)}>Download PDF</button></td></tr>)}</tbody></table></div>}
      </div>
    </>}
    {error && <p className="error-message action-feedback" role="alert" style={{ marginTop: 10 }}>{error}</p>}
    {message && <p className="success-message action-feedback" role="status" style={{ marginTop: 10 }}>{message}</p>}
  </section>;
}
