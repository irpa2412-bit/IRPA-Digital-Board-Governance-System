import React,{useMemo,useState}from"react";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {IRPA_DOCUMENT_TYPES,amountInWords,IRPA_REGISTRATION_NUMBER} from "../documents/irpaDocumentTypes.mjs";
import {issueIrpaDocument,attachIssuedIrpaDocumentPdf} from "../firebase/documentLifecycle";

const IRPA_LOGO_BASE64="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";
const mm=value=>value*72/25.4;
const fieldLabel=value=>String(value).replace(/([A-Z])/g," $1").replace(/^./,c=>c.toUpperCase());
const moneyField=new Set(["amount"]);
const dateField=new Set(["date","closingDate","retirementDate","periodStart","periodEnd"]);
const multiField=new Set(["items","travelDates","inspection"]);
const initialFields=spec=>Object.fromEntries(spec.fields.map(key=>[key,key==="currency"?"TZS":dateField.has(key)&&key==="date"?new Date().toISOString().slice(0,10):""]));

async function renderLetterheadPdf({spec,fields,issued}){
 const pdf=await PDFDocument.create(),page=pdf.addPage([mm(210),mm(297)]);
 const regular=await pdf.embedFont(StandardFonts.TimesRoman),bold=await pdf.embedFont(StandardFonts.TimesRomanBold);
 const ink=rgb(.12,.16,.19),muted=rgb(.35,.39,.42);
 const logoImage=await pdf.embedPng(Uint8Array.from(atob(IRPA_LOGO_BASE64),c=>c.charCodeAt(0)));
 page.drawImage(logoImage,{x:mm(25.4),y:mm(264.67),width:mm(22.47),height:mm(25.66)});
 page.drawText("Improvement of Rangeland in Pastoral Areas (IRPA)",{x:mm(51.06),y:mm(281),size:12,font:bold,color:ink});
 page.drawText("Sokoine Road, House No. 1, Longido, Arusha, Tanzania",{x:mm(51.06),y:mm(275),size:8.5,font:regular,color:muted});
 page.drawText("irpa.or.tz  |  info@irpa.or.tz  |  +255 784 777 760",{x:mm(51.06),y:mm(270),size:8.5,font:regular,color:muted});
 page.drawLine({start:{x:mm(25),y:mm(258)},end:{x:mm(185),y:mm(258)},thickness:.7,color:muted});
 page.drawImage(logoImage,{x:mm(63.72),y:mm(96.28),width:mm(82.55),height:mm(90.3),opacity:17/255});
 page.drawText(spec.label.toUpperCase(),{x:mm(25),y:mm(242),size:14,font:bold,color:ink});
 page.drawText("Reference: "+issued.reference,{x:mm(25),y:mm(232),size:9,font:bold,color:ink});
 page.drawText("Date issued: "+new Date(issued.issuedAt||Date.now()).toLocaleDateString("en-GB"),{x:mm(25),y:mm(225),size:9,font:regular,color:muted});
 let y=mm(210);
 for(const key of spec.fields){
  const value=fields[key]??"";
  const label=fieldLabel(key);
  const text=Array.isArray(value)?value.join(", "):String(value);
  const lines=text.match(/.{1,90}(?:\\s|$)/g)||[text];
  page.drawText(label+":",{x:mm(25),y,size:9,font:bold,color:ink});
  y-=mm(5);
  for(const line of lines){page.drawText(line.trim(),{x:mm(30),y,size:9,font:regular,color:ink});y-=mm(4.5);}
  y-=mm(2);
  if(y<mm(40))throw new Error("The form content exceeds the one-page letterhead layout; shorten the long text fields and issue again.");
 }
 if(fields.amount!==undefined){
  const words=amountInWords(Number(fields.amount),String(fields.currency||"TZS").toUpperCase());
  page.drawText("Amount in words: "+words,{x:mm(25),y:Math.max(mm(34),y-mm(2)),size:9,font:bold,color:ink,maxWidth:mm(160)});
 }
 if(spec.registration)page.drawText("NGO Registration No.: "+IRPA_REGISTRATION_NUMBER,{x:mm(25),y:mm(31),size:8,font:regular,color:muted});
 page.drawLine({start:{x:mm(25),y:mm(24)},end:{x:mm(185),y:mm(24)},thickness:.5,color:muted});
 page.drawText("Improvement of Rangeland in Pastoral Areas (IRPA)  |  irpa.or.tz  |  info@irpa.or.tz",{x:mm(25),y:mm(17),size:7.8,font:regular,color:muted});
 page.drawText(" +255 784 777 760  |  IRPA: ‘Pastoral Prosperity’",{x:mm(25),y:mm(12),size:7.8,font:regular,color:muted});
 page.drawText("Verify: "+issued.verificationUrl,{x:mm(25),y:mm(6),size:5.5,font:regular,color:muted,maxWidth:mm(160)});
 return await pdf.save();
}

export default function IrpaDocumentIssueWorkspace({portal}){
 const entries=useMemo(()=>Object.entries(IRPA_DOCUMENT_TYPES).filter(([,spec])=>!portal||spec.portal===portal),[portal]);
 const [type,setType]=useState(entries[0]?.[0]||"");
 const spec=IRPA_DOCUMENT_TYPES[type]||entries[0]?.[1];
 const [values,setValues]=useState(()=>initialFields(spec||{fields:[]}));
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState(""),[issued,setIssued]=useState(null);
 const updateType=next=>{setType(next);setValues(initialFields(IRPA_DOCUMENT_TYPES[next]));setIssued(null);setMessage("");setError("");};
 const setField=(key,value)=>setValues(old=>({...old,[key]:value}));
 const words=values.amount!==undefined&&values.amount!==""?(()=>{try{return amountInWords(Number(values.amount),String(values.currency||"TZS").toUpperCase())}catch{return "Enter a valid amount and currency."}})():"";
 const submit=async event=>{
  event.preventDefault();setBusy(true);setError("");setMessage("");setIssued(null);
  try{
   const result=await issueIrpaDocument(type,values);
   const pdfBytes=await renderLetterheadPdf({spec,fields:values,issued:{...result,issuedAt:new Date().toISOString()}});
   const attachment=await attachIssuedIrpaDocumentPdf(result.documentId,pdfBytes);
   const blob=new Blob([pdfBytes],{type:"application/pdf"}),url=URL.createObjectURL(blob),a=document.createElement("a");
   a.href=url;a.download=result.reference+".pdf";document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
   setIssued({...result,status:attachment.issuanceStatus||"ISSUED"});setMessage("Document issued, PDF archived in the controlled Drive register, and letterhead PDF generated. Reference: "+result.reference);
  }catch(err){setError(err?.message||"Unable to issue the IRPA document.");}
  finally{setBusy(false);}
 };
 return <section className="panel" style={{marginBottom:14}}>
  <span className="eyebrow">IRPA CONTROLLED DOCUMENT FORMS</span>
  <h3 style={{margin:"5px 0"}}>Issue an IRPA Document</h3>
  <p className="panel-description">Create a type-specific institutional record with a transactional sequence and public verification token.</p>
  <form onSubmit={submit}>
   <div className="form-field"><label>Document form</label><select value={type} onChange={event=>updateType(event.target.value)}>{entries.map(([key,value])=><option key={key} value={key}>{value.label}</option>)}</select></div>
   <div className="form-grid" style={{marginTop:12}}>
    {spec?.fields.map(key=><div className={"form-field "+(multiField.has(key)?"form-field-wide":"")} key={key}>
     <label>{fieldLabel(key)}</label>
     {multiField.has(key)?<textarea rows={3} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>:key==="currency"?<select value={values[key]||"TZS"} onChange={event=>setField(key,event.target.value)}><option value="TZS">TZS — Tanzanian shillings</option><option value="USD">USD — US dollars</option></select>:
      <input type={dateField.has(key)?"date":moneyField.has(key)?"number":"text"} min={moneyField.has(key)?"0":undefined} step={moneyField.has(key)?"0.01":undefined} value={values[key]||""} onChange={event=>setField(key,event.target.value)} required/>}
    </div>)}
   </div>
   {values.amount!==undefined&&<div className="auth-message" style={{marginTop:10}}><strong>Amount in words</strong><p style={{margin:"5px 0"}}>{words||"Enter an amount to calculate its wording."}</p></div>}
   <div className="form-actions"><button type="submit" disabled={busy||!type}>{busy?"Issuing…":"Issue document and generate PDF"}</button></div>
  </form>
  {message&&<div className="success-message action-feedback" role="status">{message}</div>}
  {error&&<div className="error-message action-feedback" role="alert">{error}</div>}
  {issued&&<div className="auth-message" style={{marginTop:10}}><strong>Issued record</strong><p>Reference: {issued.reference}</p><p>Status: {issued.status}</p><p>Verification URL: {issued.verificationUrl}</p></div>}
 </section>;
}
