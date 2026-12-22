import React,{useCallback,useEffect,useRef,useState} from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?worker&inline";
import {getAccessAuthoritySession} from "../../firebase/data";
import {auth} from "../../firebase/config";
import {getGoogleDriveGatewayUrl} from "../../firebase/gatewayUrl";

pdfjsLib.GlobalWorkerOptions.workerPort = new PdfWorker();

const clean = value => String(value ?? "").trim();
const requestId = () => globalThis.crypto?.randomUUID?.() || (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));

function ElectronicStampWorkspace({ envelopeId, title = "Completed signed document", stampImageUrl = "" }) {
  const [isExecutiveDirector, setIsExecutiveDirector] = useState(false);
  const [authorityChecked, setAuthorityChecked] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [versions, setVersions] = useState([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [originalPdfDocument, setOriginalPdfDocument] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageMetrics, setPageMetrics] = useState(null);
  const canvasRef = useRef(null);
  const dragRef = useRef(null);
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
    const token = await auth.currentUser.getIdToken();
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

  const loadOriginalDocument = useCallback(async () => {
    const blob = await request("original", { pdf: true });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const task = pdfjsLib.getDocument({ data: bytes });
    const document = await task.promise;
    setOriginalPdfDocument(document);
    setPageCount(document.numPages);
    setPlacement(previous => ({ ...previous, page: Math.max(1, Math.min(Number(previous.page || 1), document.numPages)) }));
  }, [request]);

  useEffect(() => {
    if (!originalPdfDocument || !canvasRef.current) return undefined;
    let cancelled = false;
    let renderTask = null;
    const render = async () => {
      try {
        const page = await originalPdfDocument.getPage(Number(placement.page || 1));
        const base = page.getViewport({ scale: 1 });
        const cssScale = Math.min(1, 760 / base.width);
        const viewport = page.getViewport({ scale: cssScale });
        const requestedDpr = Math.max(1, Number(window.devicePixelRatio) || 1);
        const pixelAreaScale = Math.sqrt(4000000 / Math.max(1, viewport.width * viewport.height));
        const pixelSideScale = Math.min(4096 / viewport.width, 4096 / viewport.height);
        const outputScale = Math.max(0.1, Math.min(requestedDpr, pixelAreaScale, pixelSideScale));
        const canvas = canvasRef.current;
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = viewport.width + "px";
        canvas.style.height = viewport.height + "px";
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("The original PDF preview canvas is unavailable.");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        renderTask = page.render({ canvasContext: context, viewport, transform: [outputScale, 0, 0, outputScale, 0, 0] });
        await renderTask.promise;
        if (!cancelled) setPageMetrics({ pageWidth: base.width, pageHeight: base.height, displayWidth: viewport.width, displayHeight: viewport.height, scale: cssScale });
      } catch (failure) {
        if (!cancelled && failure?.name !== "RenderingCancelledException") setError(failure?.message || "Unable to render the completed signed PDF page.");
      }
    };
    void render();
    return () => { cancelled = true; try { renderTask?.cancel(); } catch {} };
  }, [originalPdfDocument, placement.page]);

  useEffect(() => () => {
    try { originalPdfDocument?.destroy?.(); } catch {}
  }, [originalPdfDocument]);

  const dragStamp = event => {
    const current = dragRef.current;
    if (!current || !pageMetrics) return;
    const deltaX = (event.clientX - current.startX) / current.scale;
    const deltaY = (event.clientY - current.startY) / current.scale;
    setPlacement(previous => ({
      ...previous,
      x: Math.max(0, Math.min(current.pageWidth - previous.width, current.x + deltaX)),
      y: Math.max(0, Math.min(current.pageHeight - previous.height, current.y - deltaY))
    }));
  };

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
        if (next) {
          setBusy(true);
          try { await Promise.all([refreshVersions(), originalPdfDocument ? Promise.resolve() : loadOriginalDocument()]); }
          catch (failure) { setError(failure?.message || "Unable to open the completed signed document."); }
          finally { setBusy(false); }
        }
      }}>{expanded ? "Close stamp workspace" : "Open completed document & stamp workspace"}</button>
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
          <input type="number" min={key === "opacity" ? 0 : key === "rotation" ? -3600 : key === "page" ? 1 : 0}
            max={key === "opacity" ? 1 : key === "rotation" ? 3600 : key === "page" && pageCount ? pageCount : undefined}
            step={step} value={placement[key] ?? fallback}
            onChange={event => setPlacement(previous => ({ ...previous, [key]: Number(event.target.value) }))} />
        </label>)}
      </div>
      {originalPdfDocument && <div style={{ marginTop: 14 }}>
        <strong>Original completed signed PDF · page {placement.page} of {pageCount}</strong>
        <p className="muted">Drag the stamp on the page to choose its placement, or fine-tune the horizontal and vertical coordinates above. Coordinates are PDF points. This is a non-persistent view of the verified original.</p>
        <div style={{ position: "relative", width: pageMetrics?.displayWidth || "100%", maxWidth: "100%", margin: "10px auto", border: "1px solid var(--border-color, #cbd5e1)", background: "#fff", overflow: "hidden" }}>
          <canvas ref={canvasRef} aria-label="Verified completed signed PDF page" style={{ display: "block", maxWidth: "100%" }} />
          {stampImageUrl && pageMetrics && <img
            src={stampImageUrl}
            alt="Executive Director stamp placement"
            draggable="false"
            onPointerDown={event => {
              if (!pageMetrics) return;
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              dragRef.current = { startX: event.clientX, startY: event.clientY, x: placement.x, y: placement.y, scale: pageMetrics.scale, pageWidth: pageMetrics.pageWidth, pageHeight: pageMetrics.pageHeight };
            }}
            onPointerMove={dragStamp}
            onPointerUp={event => { dragRef.current = null; try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {} }}
            onPointerCancel={() => { dragRef.current = null; }}
            style={{ position: "absolute", left: placement.x * pageMetrics.scale, top: (pageMetrics.pageHeight - placement.y - placement.height) * pageMetrics.scale,
              width: placement.width * pageMetrics.scale, height: placement.height * pageMetrics.scale, opacity: placement.opacity,
              transform: "rotate(" + placement.rotation + "deg)", transformOrigin: "center", objectFit: "fill", cursor: "move", touchAction: "none", userSelect: "none", pointerEvents: "auto" }}
          />}
        </div>
        {!stampImageUrl && <p className="muted">The stored stamp preview is unavailable in this view. Reopen the Administrative Profile stamp image and try again.</p>}
      </div>}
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

export default ElectronicStampWorkspace;
