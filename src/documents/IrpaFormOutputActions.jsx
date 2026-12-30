import React, { useState } from "react";
import {
  buildIrpaFormWorkbook,
  buildIrpaFormPdf,
  downloadIrpaFormWorkbook,
  downloadIrpaFormPdf,
  printIrpaFormPdf
} from "./irpaFormDocumentOutput.mjs";

export default function IrpaFormOutputActions({
  title,
  fields = [],
  reference = "",
  issuedAt = "",
  status = "DRAFT — NOT SUBMITTED",
  verificationUrl = "",
  qrValue = "",
  compact = false
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const isDraft = /DRAFT|NOT SUBMITTED/i.test(String(status || ""));
  const filename = reference || qrValue || title || "IRPA-Form";
  const payload = { title, fields, reference, issuedAt, status, verificationUrl, qrValue };

  async function run(action) {
    setBusy(action);
    setError("");
    try {
      if (action === "excel") {
        const bytes = await buildIrpaFormWorkbook(payload);
        downloadIrpaFormWorkbook(bytes, filename);
      } else {
        const bytes = await buildIrpaFormPdf(payload);
        if (action === "print") printIrpaFormPdf(bytes);
        else downloadIrpaFormPdf(bytes, filename);
      }
    } catch (exception) {
      setError(exception?.message || "The IRPA form output could not be generated.");
    } finally {
      setBusy("");
    }
  }

  const buttonStyle = {
    minHeight: 48,
    padding: compact ? "7px 10px" : "8px 12px",
    border: "2px solid #174b34",
    borderRadius: 7,
    background: "#155b3b",
    color: "#ffffff",
    font: "inherit",
    fontSize: 14,
    fontWeight: 750,
    cursor: busy ? "wait" : "pointer"
  };

  return <div className="irpa-form-output-actions" aria-label="IRPA document outputs" style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
    <button type="button" style={buttonStyle} disabled={Boolean(busy)} onClick={()=>run("excel")}>
      {busy==="excel" ? "Preparing Excel…" : isDraft ? "Download draft Excel" : "Download Excel"}
    </button>
    <button type="button" style={buttonStyle} disabled={Boolean(busy)} onClick={()=>run("pdf")}>
      {busy==="pdf" ? "Preparing PDF…" : isDraft ? "Download draft PDF" : "Download PDF"}
    </button>
    <button type="button" style={buttonStyle} disabled={Boolean(busy)} onClick={()=>run("print")}>
      {busy==="print" ? "Preparing print copy…" : isDraft ? "Print draft" : "Print PDF"}
    </button>
    {error && <span role="alert" style={{flexBasis:"100%",color:"#9b2c2c",fontSize:12}}>{error}</span>}
  </div>;
}
