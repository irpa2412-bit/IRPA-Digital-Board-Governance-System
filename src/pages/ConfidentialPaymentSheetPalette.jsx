import React,{useCallback,useEffect,useMemo,useRef,useState} from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "../utils/paymentSheetPdfWorker.mjs?worker&inline";
import { downloadControlledDocumentBytes } from "../firebase/signatureStorage";
import { auth } from "../firebase/config";
import { getGoogleDriveGatewayUrl } from "../firebase/gatewayUrl";
import { copyAllowedPaymentRegions, ensurePaymentPdfJsMapCompatibility, validatePaymentMaskPlan } from "../utils/paymentSheetRaster.mjs";

ensurePaymentPdfJsMapCompatibility();
pdfjsLib.GlobalWorkerOptions.workerPort=new PdfWorker();
const clean=value=>String(value??"").trim();
const categories=[
 {value:"title",label:"Shared — document title"},
 {value:"period",label:"Shared — payment period"},
 {value:"currency",label:"Shared — currency"},
 {value:"headings",label:"Shared — column headings"},
 {value:"declaration",label:"Shared — declaration"},
 {value:"totals",label:"Shared — totals (explicit opt-in only)"},
 {value:"row",label:"Signer — own payment row"},
 {value:"signature",label:"Signer — own signature field"}
];
async function loadSource(url,documentId){
 if(!url)throw new Error("Select a controlled PDF before marking payment-sheet regions.");
 if(String(url).startsWith("drive://"))return await downloadControlledDocumentBytes(String(url).slice(7),documentId);
 const response=await fetch(url,{credentials:"same-origin",cache:"no-store"});
 if(!response.ok)throw new Error("The authorised requester could not retrieve the selected source PDF.");
 return new Uint8Array(await response.arrayBuffer());
}
async function digest(bytes){
 const hash=await crypto.subtle.digest("SHA-256",bytes);
 return [...new Uint8Array(hash)].map(v=>v.toString(16).padStart(2,"0")).join("");
}
export default function PaymentSheetPalette({sourceUrl,documentId,recipients=[],ownerCollectionEmail="",onCopiesReady=()=>{}}){
 const canvasRef=useRef(null),pageRef=useRef(null),pdfRef=useRef(null),sourceBytesRef=useRef(null);
 const [pageCount,setPageCount]=useState(0),[pageNumber,setPageNumber]=useState(1),[scale,setScale]=useState(1.5);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[gatewayBusy,setGatewayBusy]=useState(false),[dispatchBusy,setDispatchBusy]=useState(false),[gatewayResult,setGatewayResult]=useState(null),[dispatchResult,setDispatchResult]=useState(null),[error,setError]=useState(""),[missingRequirements,setMissingRequirements]=useState([]),[regions,setRegions]=useState([]),[sheetTitle,setSheetTitle]=useState("Confidential payment sheet"),[period,setPeriod]=useState("");
 const [category,setCategory]=useState("title"),[signerUid,setSignerUid]=useState(""),[drag,setDrag]=useState(null);
 const [copies,setCopies]=useState([]),[reviewed,setReviewed]=useState({}),[copyUrls,setCopyUrls]=useState({}),[previewLoaded,setPreviewLoaded]=useState({}),[serverPreviewUrls,setServerPreviewUrls]=useState({});
 const [signerPayment,setSignerPayment]=useState({});
 const [payerRows,setPayerRows]=useState([]),[manageBusy,setManageBusy]=useState(false),[manageError,setManageError]=useState(""),[mobileChecks,setMobileChecks]=useState({}),[sourceSheetUrl,setSourceSheetUrl]=useState(""),[compiledSheetUrl,setCompiledSheetUrl]=useState("");
 const signers=useMemo(()=>recipients.filter(r=>r?.uid).map(r=>({uid:String(r.uid),name:r.name||r.email||"Signer",email:r.email||""})),[recipients]);
 const updateSignerPayment=(uid,key,value)=>setSignerPayment(prev=>({...prev,[uid]:{...prev[uid],[key]:value}}));
 useEffect(()=>{if(!signers.some(s=>s.uid===signerUid))setSignerUid(signers[0]?.uid||"");setCopies([]);setReviewed({});setGatewayResult(null);setPreviewLoaded({});onCopiesReady([]);},[signers]);
 useEffect(()=>{const urls={};for(const copy of copies)urls[copy.signerUid]=copy.pages.map(page=>URL.createObjectURL(new Blob([page.bytes],{type:"image/png"})));setCopyUrls(urls);return()=>Object.values(urls).flat().forEach(url=>URL.revokeObjectURL(url));},[copies]);
 useEffect(()=>()=>Object.values(serverPreviewUrls).forEach(url=>URL.revokeObjectURL(url)),[serverPreviewUrls]);
 useEffect(()=>{let alive=true;setLoading(true);setError("");setCopies([]);setRegions([]);setGatewayResult(null);setDispatchResult(null);setPreviewLoaded({});onCopiesReady([]);(async()=>{
  try{
   const bytes=await loadSource(sourceUrl,documentId);
   const task=pdfjsLib.getDocument({data:bytes});
   const pdf=await task.promise;
   if(!alive){await pdf.destroy();return;}
   pdfRef.current=pdf;sourceBytesRef.current=bytes;setPageCount(pdf.numPages);setPageNumber(1);
   await renderPage(pdf,1,scale);
  }catch(e){if(alive)setError(e?.message||"Unable to open the source PDF.");}
  finally{if(alive)setLoading(false);}
 })();return()=>{alive=false;try{pdfRef.current?.destroy()}catch{};pdfRef.current=null;sourceBytesRef.current=null;};},[sourceUrl,documentId]);
 const renderPage=useCallback(async(pdf,n,zoom)=>{
  const page=await pdf.getPage(n),viewport=page.getViewport({scale:zoom});
  const canvas=canvasRef.current;if(!canvas)return;
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  canvas.style.width="100%";canvas.style.height="auto";
  await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
  pageRef.current={width:canvas.width,height:canvas.height,viewportWidth:viewport.width,viewportHeight:viewport.height};
 },[]);
 const changePage=async(n)=>{if(!pdfRef.current||n<1||n>pageCount)return;setPageNumber(n);try{await renderPage(pdfRef.current,n,scale)}catch(e){setError(e.message||"Page rendering failed.")}};
 const start=e=>{if(!canvasRef.current)return;const rect=canvasRef.current.getBoundingClientRect();const x=(e.clientX-rect.left)*canvasRef.current.width/rect.width;const y=(e.clientY-rect.top)*canvasRef.current.height/rect.height;setDrag({x,y,rect});e.currentTarget.setPointerCapture?.(e.pointerId)};
 const finish=e=>{if(!drag||!canvasRef.current)return;const rect=canvasRef.current.getBoundingClientRect();const x=(e.clientX-rect.left)*canvasRef.current.width/rect.width;const y=(e.clientY-rect.top)*canvasRef.current.height/rect.height;const left=Math.min(drag.x,x),top=Math.min(drag.y,y),width=Math.abs(x-drag.x),height=Math.abs(y-drag.y);setDrag(null);if(width<8||height<8)return;const isShared=["title","period","currency","headings","declaration","totals"].includes(category);if(!isShared&&!signerUid){setError("Select a signer before marking that signer's row or signature field.");return;}const nextRegion={id:crypto.randomUUID(),page:pageNumber,category,signerUid:isShared?null:signerUid,x:left/canvasRef.current.width,y:top/canvasRef.current.height,width:width/canvasRef.current.width,height:height/canvasRef.current.height};const nextRegions=[...regions,nextRegion];setRegions(nextRegions);const plan=validatePaymentMaskPlan(nextRegions,signers);setMissingRequirements(plan.ok?[]:plan.errors);setError(plan.ok?"":plan.errors.join(" "));setCopies([]);setReviewed({});setGatewayResult(null);setPreviewLoaded({});onCopiesReady([])};
 const removeRegion=id=>{setRegions(prev=>prev.filter(r=>r.id!==id));setCopies([]);setReviewed({});setGatewayResult(null);onCopiesReady([])};
 const generate=async()=>{
  setError("");setMissingRequirements([]);setBusy(true);
  try{
   const plan=validatePaymentMaskPlan(regions,signers);
   if(!plan.ok){setMissingRequirements(plan.errors);throw new Error(plan.errors.join(" "));}
   const source=sourceBytesRef.current;if(!source)throw new Error("Source PDF bytes are unavailable.");
   const pdf=pdfRef.current;if(!pdf)throw new Error("Source PDF is not loaded.");
   const output=[];
   for(const signer of signers){
    const pages=[];
    for(let pageNo=1;pageNo<=pdf.numPages;pageNo++){
     const sourcePage=await pdf.getPage(pageNo),viewport=sourcePage.getViewport({scale:2});
     const sourceCanvas=document.createElement("canvas");sourceCanvas.width=Math.ceil(viewport.width);sourceCanvas.height=Math.ceil(viewport.height);
     const sourceContext=sourceCanvas.getContext("2d",{willReadFrequently:true});
     sourceContext.fillStyle="#fff";sourceContext.fillRect(0,0,sourceCanvas.width,sourceCanvas.height);
     await sourcePage.render({canvasContext:sourceContext,viewport}).promise;
     const masked=document.createElement("canvas");masked.width=sourceCanvas.width;masked.height=sourceCanvas.height;
     copyAllowedPaymentRegions(sourceCanvas,masked,regions,signer.uid,pageNo);
     const png=await new Promise((resolve,reject)=>masked.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not encode the masked page.")),"image/png"));
     const bytes=new Uint8Array(await png.arrayBuffer());
     pages.push({pageNumber:pageNo,width:masked.width,height:masked.height,bytes});
     sourceCanvas.width=sourceCanvas.height=1;masked.width=masked.height=1;
    }
    output.push({signerUid:signer.uid,signerName:signer.name,signerEmail:signer.email,pages,reviewed:false});
   }
   setCopies(output);setReviewed({});setGatewayResult(null);setDispatchResult(null);setPreviewLoaded({});setServerPreviewUrls({});setPayerRows([]);onCopiesReady([]);
  }catch(e){setError(e?.message||"Could not generate isolated signer PNG pages.");}
  finally{setBusy(false);}
 };
 const submitPreparedCopies=async()=>{
  setError("");setGatewayBusy(true);
  try{
   if(!copies.length||!copies.every(copy=>copy.reviewed))throw new Error("Every signer's complete PNG page set must be individually previewed and approved first.");
   if(!auth.currentUser)throw new Error("Sign in again before sending PNG pages to the Gateway.");
   if(!sheetTitle.trim()||!period.trim())throw new Error("Enter the payment sheet title and period.");
   const ownerEmail=String(ownerCollectionEmail||"").trim().toLowerCase();if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(ownerEmail)||ownerEmail.length>254)throw new Error("Enter a valid document-owner email for collecting signatures.");
   const sharedRegions=regions.filter(r=>!r.signerUid).map(r=>({...r,x:r.x*100,y:r.y*100,width:r.width*100,height:r.height*100}));
   const signerManifest=signers.map(signer=>{
    const row=regions.find(r=>r.signerUid===signer.uid&&r.category==="row");
    const signature=regions.find(r=>r.signerUid===signer.uid&&r.category==="signature");
    const rect=r=>({...r,x:r.x*100,y:r.y*100,width:r.width*100,height:r.height*100});
    if(!row||!signature)throw new Error("Mark both the row and signature field for "+signer.name+".");
    const terms=signerPayment[signer.uid]||{};
    const paymentMethod=String(terms.paymentMethod||"");
    if(!["bank_account","mobile_money"].includes(paymentMethod))throw new Error("Select bank account or mobile phone account for "+signer.name+".");
    return {signerId:signer.uid,signerName:signer.name,email:signer.email,rowRegion:rect(row),signatureField:rect(signature),amount:Number(terms.amount||0),currency:String(terms.currency||"TZS").toUpperCase(),paymentMethod:terms.paymentMethod,signerFillsOwnParticulars:true};
   });
   const manifest={documentType:"PAYMENT_SHEET",title:sheetTitle.trim(),period:period.trim(),requesterUid:auth.currentUser.uid,documentOwnerUid:auth.currentUser.uid,ownerCollectionEmail:ownerEmail,sharedRegions,signers:signerManifest};
   const form=new FormData();form.append("manifest",JSON.stringify(manifest));
   form.append("source",new Blob([sourceBytesRef.current],{type:"application/pdf"}),"requester-source.pdf");
   for(const copy of copies)for(const page of copy.pages){
    form.append("page:"+copy.signerUid+":"+page.pageNumber,new Blob([page.bytes],{type:"image/png"}),copy.signerUid+"-"+page.pageNumber+".png");
   }
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(/\/+$/,"");
   if(!gateway)throw new Error("The Gateway URL is not configured.");
   const response=await fetch(gateway+"/api/payment-sheets/prepare",{method:"POST",headers:{Authorization:"Bearer "+token},body:form,credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||result.ok!==true)throw new Error(result.error||"Gateway did not accept the masked PNG pages.");
   const previewUrls={};
   for(const signer of signers){
    const asset=result.signers?.find(item=>String(item.signerId)===signer.uid);
    if(!asset?.copyHash)throw new Error("Gateway did not return a hash-bound PDF for "+signer.name+".");
    const preview=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(result.id)+"/requester-preview/"+encodeURIComponent(signer.uid)+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
    if(!preview.ok)throw new Error("Gateway requester preview failed for "+signer.name+".");
    const bytes=new Uint8Array(await preview.arrayBuffer()),actual=await digest(bytes);
    if(actual!==asset.copyHash||preview.headers.get("x-document-sha256")!==asset.copyHash)throw new Error("Gateway PDF hash verification failed for "+signer.name+".");
    previewUrls[signer.uid]=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
   }
   setServerPreviewUrls(previewUrls);setGatewayResult(result);
  }catch(e){setError(e?.message||"Gateway PNG validation failed.");}
  finally{setGatewayBusy(false);}
 };
 useEffect(()=>()=>{if(sourceSheetUrl)URL.revokeObjectURL(sourceSheetUrl);if(compiledSheetUrl)URL.revokeObjectURL(compiledSheetUrl);},[sourceSheetUrl,compiledSheetUrl]);
 const loadPayerOverview=async()=>{
  if(!gatewayResult?.id||!auth.currentUser)return;
  setManageBusy(true);setManageError("");
  try{
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/manage",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw new Error(result.error||"Payer management is unavailable.");
   const [source,compiled]=await Promise.all([
    fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/source.pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"}),
    fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/compiled.pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"})
   ]);
   const readPdf=async response=>{
    if(!response.ok)throw new Error("An authorised requester payment-sheet PDF is unavailable.");
    const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length<5||String.fromCharCode(...bytes.slice(0,5))!=="%PDF-")throw new Error("Gateway did not return a valid payment-sheet PDF.");
    const digest=await crypto.subtle.digest("SHA-256",bytes),hash=[...new Uint8Array(digest)].map(value=>value.toString(16).padStart(2,"0")).join("");
    if(response.headers.get("x-document-sha256")!==hash)throw new Error("A requester payment-sheet PDF hash check failed.");
    return URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}));
   };
   const nextSource=await readPdf(source),nextCompiled=await readPdf(compiled);
   setSourceSheetUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return nextSource;});
   setCompiledSheetUrl(previous=>{if(previous)URL.revokeObjectURL(previous);return nextCompiled;});
   setPayerRows(result.rows||[]);
  }catch(e){setManageError(e?.message||"Payment rows could not be loaded.");}
  finally{setManageBusy(false);}
 };
 const updatePayerParticular=(signerId,key,value)=>setPayerRows(rows=>rows.map(row=>row.signerId===signerId?{...row,particulars:{...(row.particulars||{}),[key]:value}}:row));
 const savePayerParticulars=async row=>{
  setManageError("");
  try{
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/signers/"+encodeURIComponent(row.signerId)+"/particulars",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({particulars:row.particulars||{}}),credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw new Error(result.error||"Payment particulars were not saved.");
   await loadPayerOverview();
  }catch(e){setManageError(e?.message||"Payment particulars could not be saved.");}
 };
 const verifyPayerMobile=async row=>{
  const checks=mobileChecks[row.signerId]||{};
  if(!checks.number||!checks.name){setManageError("Confirm both the mobile number and registered name before verification.");return;}
  try{
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/signers/"+encodeURIComponent(row.signerId)+"/mobile-verification",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({numberMatched:true,registeredNameMatched:true}),credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw new Error(result.error||"Mobile verification was not recorded.");
   await loadPayerOverview();
  }catch(e){setManageError(e?.message||"Mobile verification failed.");}
 };
 const markPayerRowPaid=async row=>{
  try{
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/signers/"+encodeURIComponent(row.signerId)+"/paid",{method:"POST",headers:{Authorization:"Bearer "+token,"content-type":"application/json","Idempotency-Key":crypto.randomUUID()},body:"{}",credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));if(!response.ok||result.ok!==true)throw new Error(result.error||"Payment status was not updated.");
   await loadPayerOverview();
  }catch(e){setManageError(e?.message||"Payment status could not be updated.");}
 };
 const downloadFinancePdf=async()=>{
  try{
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/finance.pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"Finance PDF access was denied.");}
   const url=URL.createObjectURL(await response.blob()),link=document.createElement("a");link.href=url;link.download="IRPA-payment-finance-report.pdf";link.click();URL.revokeObjectURL(url);
  }catch(e){setManageError(e?.message||"Finance PDF could not be downloaded.");}
 };
 const downloadRequesterDocument=async(row,kind)=>{
  try{
   if(!gatewayResult?.id||!auth.currentUser)throw new Error("The authenticated requester session is required.");
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const route=kind==="signed"?"requester-signed":"requester-payment-details";
   const filename=kind==="signed"?"IRPA-signed-payment-document.pdf":"IRPA-payment-particulars.pdf";
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/"+route+"/"+encodeURIComponent(row.signerId)+".pdf",{headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||"The requester document is not available.");}
   const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement("a");link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){setManageError(e?.message||"The requester document could not be downloaded.");}
 };
 const sendInvitations=async()=>{
  setError("");setDispatchBusy(true);
  try{
   if(!gatewayResult?.id)throw new Error("Prepare and review the signer copies before dispatch.");
   if(!copies.length||!copies.every(copy=>copy.reviewed))throw new Error("Review every signer copy before dispatching invitations.");
   if(!auth.currentUser)throw new Error("Sign in again before dispatching invitations.");
   const token=await auth.currentUser.getIdToken(true),gateway=String(getGoogleDriveGatewayUrl()||"").replace(new RegExp("/+$"),"");
   const response=await fetch(gateway+"/api/payment-sheets/"+encodeURIComponent(gatewayResult.id)+"/send",{method:"POST",headers:{Authorization:"Bearer "+token},credentials:"omit",cache:"no-store"});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||result.ok!==true)throw new Error(result.error||"Payment-sheet invitations were not accepted.");
   setDispatchResult(result);
  }catch(e){setError(e?.message||"Payment-sheet invitations could not be sent.");}
  finally{setDispatchBusy(false);}
 };
 const markReviewed=(uid,value)=>{const next=copies.map(copy=>copy.signerUid===uid?{...copy,reviewed:value}:copy);setReviewed(prev=>({...prev,[uid]:value}));setCopies(next);onCopiesReady(next.length>0&&next.every(copy=>copy.reviewed)?next:[]);};
 const sendActionReady=Boolean(gatewayResult?.id&&copies.length>0&&copies.every(copy=>copy.reviewed)&&!dispatchBusy);
 const sendActionStatus=dispatchResult?.status==="INVITATIONS_SENT"?"All signature requests and the owner collection link were accepted by the mail transport.":dispatchResult?.status==="INVITATION_FAILURE"?"Some deliveries failed. Retry will resend only failed deliveries.":!copies.length?"Generate masked signer copies first.":!copies.every(copy=>copy.reviewed)?"Preview and approve every signer copy before continuing.":!gatewayResult?.id?"Submit the reviewed copies for Gateway validation before sending.":"Ready to send all signer requests together.";
 return <section className="panel" data-payment-sheet-palette="true" style={{margin:"16px 0",border:"2px solid var(--border)"}}>
  <style>{`
   [data-payment-sheet-palette] .payment-assignment-pane{margin-top:14px;padding:16px;border:1px solid var(--border);border-radius:12px;background:var(--surface-raised,rgba(15,118,110,.055));box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
   [data-payment-sheet-palette] .payment-assignment-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px}
   [data-payment-sheet-palette] .payment-assignment-heading h4{margin:0 0 4px;font-size:1rem;font-weight:750;letter-spacing:.01em}
   [data-payment-sheet-palette] .payment-assignment-heading p{margin:0;max-width:720px;font-size:.88rem;line-height:1.45}
   [data-payment-sheet-palette] .payment-assignment-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;align-items:end}
   [data-payment-sheet-palette] .payment-assignment-field{display:grid;align-content:start;gap:7px;min-width:0;padding:11px 12px;border:1px solid var(--border);border-radius:9px;background:var(--surface,#fff);font-size:.84rem;font-weight:700;color:var(--text)}
   [data-payment-sheet-palette] .payment-assignment-field input,[data-payment-sheet-palette] .payment-assignment-field select{width:100%;min-width:0;min-height:42px;margin:0;padding:9px 10px;border:1px solid var(--input-border,var(--border));border-radius:7px;background:var(--input-bg,var(--surface,#fff));color:var(--text);font:inherit;font-weight:500}
   [data-payment-sheet-palette] .payment-assignment-field:focus-within{border-color:var(--accent,#0f766e);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#0f766e) 18%,transparent)}
   [data-payment-sheet-palette] .payment-assignment-field select{cursor:pointer}
   [data-payment-sheet-palette] .payment-assignment-paging{display:flex;gap:8px;align-items:center;justify-content:flex-start;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--border);border-radius:9px;background:var(--surface,#fff)}
   [data-payment-sheet-palette] .payment-assignment-paging strong{font-variant-numeric:tabular-nums}
   [data-payment-sheet-palette] .payment-assignment-context{display:flex;align-items:flex-start;gap:9px;margin-top:12px;padding:10px 12px;border-left:3px solid var(--accent,#0f766e);border-radius:6px;background:var(--surface,#fff);font-size:.84rem;line-height:1.45}
   [data-payment-sheet-palette] .payment-assignment-context strong{white-space:nowrap}
   @media(max-width:560px){[data-payment-sheet-palette] .payment-assignment-pane{padding:11px}[data-payment-sheet-palette] .payment-assignment-heading{display:block}[data-payment-sheet-palette] .payment-assignment-context{display:block}[data-payment-sheet-palette] .payment-assignment-context strong{display:block;margin-bottom:3px}}
  `}</style>
  <div className="panel-heading"><div><span className="eyebrow">PAYMENT-ONLY REDACTION WORKSPACE</span><h3>Mark shared regions and each signer’s own row</h3><p className="muted">Only marked shared content and the selected signer’s row/signature pixels are copied into that signer’s PNG pages. Every other pixel is replaced with solid black before Gateway PDF creation. Totals remain hidden unless explicitly marked as a shared region.</p></div></div>
  <div className="payment-assignment-pane" aria-labelledby="payment-assignment-title">
   <div className="payment-assignment-heading"><div><h4 id="payment-assignment-title">Field assignment</h4><p className="muted">Set the document details, choose what this marked area represents, then assign signer-specific areas to the correct person.</p></div></div>
   <div className="payment-assignment-grid">
    <label className="payment-assignment-field">Payment sheet title<input value={sheetTitle} onChange={e=>{setSheetTitle(e.target.value);setGatewayResult(null)}}/></label>
    <label className="payment-assignment-field">Payment period<input value={period} onChange={e=>{setPeriod(e.target.value);setGatewayResult(null)}} placeholder="e.g. December 2026"/></label>
    <label className="payment-assignment-field">Region type<select value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
    <label className="payment-assignment-field">Signer<select value={signerUid} onChange={e=>setSignerUid(e.target.value)} disabled={["title","period","currency","headings","declaration","totals"].includes(category)}>{signers.map(s=><option key={s.uid} value={s.uid}>{s.name}</option>)}</select></label>
    <div className="payment-assignment-paging"><button type="button" className="secondary-button" disabled={pageNumber<=1} onClick={()=>changePage(pageNumber-1)}>Previous page</button><strong>Page {pageNumber}/{pageCount||"—"}</strong><button type="button" className="secondary-button" disabled={pageNumber>=pageCount} onClick={()=>changePage(pageNumber+1)}>Next page</button></div>
   </div>
   <div className="payment-assignment-context"><strong>Assignment rule</strong><span>{["title","period","currency","headings","declaration","totals"].includes(category)?"This is shared content: it will be visible to every signer whose copy includes this shared region.":"This is private signer content: only the selected signer will receive this marked row or signature area."}</span></div>
  </div>
  <section style={{marginTop:16,border:"1px solid var(--border)",borderRadius:8,padding:12}}>
   <h4>Requester-declared payment instructions</h4>
   <p className="muted">The requester sets the authorised amount, currency and payment method under IRPA policy. Each signer supplies their own receiving bank-account or mobile phone-account particulars for the selected method. Gateway encrypts those particulars and keeps them out of invitations and notification emails.</p>
   <div style={{display:"grid",gap:10}}>
    {signers.map(signer=>{const value=signerPayment[signer.uid]||{};return <article key={signer.uid} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:8,padding:10,border:"1px solid var(--border)",borderRadius:8}}>
     <strong style={{gridColumn:"1/-1"}}>{signer.name}</strong>
     <label>Amount<input type="number" min="0.01" step="0.01" disabled={!!gatewayResult} value={value.amount||""} onChange={e=>updateSignerPayment(signer.uid,"amount",e.target.value)}/></label>
     <label>Currency<input maxLength="3" disabled={!!gatewayResult} value={value.currency||"TZS"} onChange={e=>updateSignerPayment(signer.uid,"currency",e.target.value.toUpperCase())}/></label>
     <label>Payment method<select required disabled={!!gatewayResult} value={value.paymentMethod||""} onChange={e=>updateSignerPayment(signer.uid,"paymentMethod",e.target.value)}><option value="" disabled>Select payment method</option><option value="bank_account">Bank account</option><option value="mobile_money">Mobile phone account</option></select></label>
     <p className="muted" style={{gridColumn:"1/-1",margin:0}}>Receiving particulars: entered by the assigned signer.</p>
    </article>})}
   </div>
  </section>
  {loading&&<p role="status">Loading source PDF…</p>}{error&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{error}</p>}
  {missingRequirements.length>0&&<section aria-label="Missing mask regions" data-testid="payment-sheet-missing-regions" style={{margin:"10px 0",padding:12,border:"2px solid #b91c1c",borderRadius:8,background:"#fff1f2",color:"#7f1d1d"}}><strong>Required marks still missing</strong><ul style={{margin:"6px 0 0",paddingLeft:22}}>{missingRequirements.map((item,index)=><li key={index} style={{fontWeight:750,margin:"4px 0"}}>{item}</li>)}</ul><p style={{margin:"6px 0 0",fontSize:".85rem"}}>Select the named region type and signer, then mark that rectangle on the indicated page.</p></section>}
  <p className="muted" role="note" data-testid="payment-sheet-marking-instructions" style={{position:"sticky",top:0,zIndex:5,background:"var(--surface, #fff)",padding:"8px 10px",margin:"10px 0",border:"1px solid var(--border)",borderRadius:8}}>Mark each page separately. The complete page is fitted to the available screen height so you can see the full page before dragging; do not scroll during a drag. Choose a region type, select the signer for private areas, and drag across the exact rectangle. Mark shared title, period, currency, headings and declaration, plus every signer’s own row and signature field. All unmarked pixels remain black.</p>
  <div data-testid="payment-sheet-canvas-fit" style={{position:"relative",display:"flex",justifyContent:"center",alignItems:"flex-start",maxWidth:900,maxHeight:"calc(100vh - 330px)",minHeight:180,overflow:"hidden",margin:"14px auto",touchAction:"none",border:"1px solid var(--border)",background:"#f8fafc"}}>
   <canvas ref={canvasRef} onPointerDown={start} onPointerUp={finish} style={{display:"block",width:"auto",maxWidth:"100%",height:"auto",maxHeight:"calc(100vh - 332px)",objectFit:"contain",touchAction:"none",cursor:"crosshair",scrollMarginTop:"112px"}}/>
   {regions.filter(r=>r.page===pageNumber).map(r=><div key={r.id} style={{position:"absolute",left:(r.x*100)+"%",top:(r.y*100)+"%",width:(r.width*100)+"%",height:(r.height*100)+"%",border:"2px solid #0f766e",background:"rgba(15,118,110,.12)",pointerEvents:"none"}}><small style={{background:"#0f766e",color:"white",padding:2}}>{r.category}{r.signerUid?" · "+(signers.find(s=>s.uid===r.signerUid)?.name||"Signer"):""}</small></div>)}
  </div>
  <div style={{display:"grid",gap:6}}><strong>Marked regions</strong>{regions.length===0?<small className="muted">No regions marked. Mark every shared header/declaration and each signer's row and signature field.</small>:regions.map(r=><div key={r.id} style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><small>Page {r.page} · {r.category} · {r.signerUid?signers.find(s=>s.uid===r.signerUid)?.name:"Shared"}</small><button type="button" className="text-button" onClick={()=>removeRegion(r.id)}>Remove</button></div>)}</div>
  <div style={{display:"flex",gap:8,marginTop:14,flexWrap:"wrap"}}><button type="button" disabled={busy||loading||!signers.length} onClick={generate}>{busy?"Generating isolated copies…":"Generate signer-specific copies"}</button><span className="muted" style={{alignSelf:"center"}}>Masked PNG pages are generated in this browser; the Gateway validates them and creates each final PDF. No invitation is sent here.</span></div>
  {copies.length>0&&<div style={{marginTop:16,display:"grid",gap:14}}><h4>Preview every signer copy before dispatch</h4>{copies.map(copy=><article key={copy.signerUid} style={{border:"1px solid var(--border)",borderRadius:8,padding:12}}><strong>{copy.signerName}</strong><div style={{display:"grid",gap:8,marginTop:8}}>{copy.pages.map((page,index)=><div key={page.pageNumber}><small>Page {page.pageNumber} · {page.width} × {page.height} PNG</small><img alt={"Masked page "+page.pageNumber+" for "+copy.signerName} src={copyUrls[copy.signerUid]?.[index]||""} onLoad={()=>setPreviewLoaded(prev=>({...prev,[copy.signerUid]:{...(prev[copy.signerUid]||{}),[page.pageNumber]:true}}))} style={{display:"block",width:"100%",maxHeight:420,objectFit:"contain",border:"1px solid var(--border)",marginTop:4}}/></div>)}</div><label style={{display:"flex",gap:8,marginTop:8}}><input type="checkbox" disabled={copy.pages.some(page=>!previewLoaded[copy.signerUid]?.[page.pageNumber])||!!gatewayResult} checked={!!reviewed[copy.signerUid]} onChange={e=>markReviewed(copy.signerUid,e.target.checked)}/>I reviewed every masked PNG page for this signer and approve submission to Gateway.</label></article>)}</div>}
  {copies.length>0&&<p role="status">{copies.filter(c=>reviewed[c.signerUid]).length} of {copies.length} signer copies reviewed. All copies must be reviewed before Gateway validation.</p>}{copies.length>0&&<button type="button" disabled={gatewayBusy||copies.some(copy=>!copy.reviewed)||!!gatewayResult} onClick={submitPreparedCopies}>{gatewayBusy?"Validating and storing copies…":"Submit reviewed copies for Gateway validation"}</button>}{gatewayResult&&<div role="status"><p>Gateway created and stored the masked PDFs: <strong>{gatewayResult.id}</strong>. Status: {gatewayResult.status}.</p><p><a href={"?portal=Signature%20Platform&paymentOversightSheet="+encodeURIComponent(gatewayResult.id)} target="_blank" rel="noreferrer">Open authority-verified Executive Director / DIO oversight link</a></p>{signers.map(signer=><article key={signer.uid} style={{marginTop:10}}><strong>Gateway PDF — {signer.name}</strong><small style={{display:"block"}}>SHA-256: {gatewayResult.signers.find(item=>item.signerId===signer.uid)?.copyHash}</small><iframe title={"Gateway-generated PDF preview for "+signer.name} src={serverPreviewUrls[signer.uid]||""} style={{width:"100%",height:420,border:"1px solid var(--border)",marginTop:6}}/></article>)} {dispatchResult?.status==="INVITATION_FAILURE"&&<button type="button" disabled={dispatchBusy} onClick={sendInvitations} style={{marginTop:12}}>{dispatchBusy?"Retrying failed deliveries…":"Retry failed signature requests"}</button>}{dispatchResult&&<div style={{marginTop:14,borderTop:"1px solid var(--border)",paddingTop:12}}>
    <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><h4 style={{margin:0}}>Payment progress and payer controls</h4><button type="button" className="secondary-button" disabled={manageBusy} onClick={loadPayerOverview}>{manageBusy?"Refreshing…":"Refresh rows"}</button><button type="button" className="secondary-button" onClick={downloadFinancePdf}>Download Finance PDF (authorised Finance role)</button></div>
    {manageError&&<p role="alert" style={{color:"var(--danger,#b91c1c)"}}>{manageError}</p>}
    <h4 style={{marginTop:14}}>Original source sheet — requester access</h4>{sourceSheetUrl&&<iframe title="Original source payment sheet" src={sourceSheetUrl} style={{width:"100%",height:"min(50vh,600px)",border:"1px solid var(--border)",background:"#fff"}}/>}
    <h4>Compiled requester-layout sheet — signed and pending rows</h4>{compiledSheetUrl&&<iframe title="Compiled requester-layout payment sheet" src={compiledSheetUrl} style={{width:"100%",height:"min(60vh,680px)",border:"1px solid var(--border)",background:"#fff"}}/>}
    <div style={{overflowX:"auto",marginTop:10}}><table style={{width:"100%",minWidth:640,borderCollapse:"collapse"}}><thead><tr><th>Signer</th><th>Signature</th><th>Payment</th><th>Paid at</th></tr></thead><tbody>{payerRows.map(row=><tr key={row.signerId}><td>{row.signerName}<div className="table-subtext">{row.amount} {row.currency}</div></td><td>{row.status==="PAID"?"SIGNED":row.status}</td><td>{row.status==="PAID"?"PAID":row.paymentMethod==="mobile_money"&&!row.mobileNumberVerified?"Mobile verification pending":"Pending payment"}</td><td>{row.paidAt||"—"}</td></tr>)}</tbody></table></div>
    {payerRows.map(row=><article key={row.signerId} style={{marginTop:12,padding:12,border:"1px solid var(--border)",borderRadius:8}}>
     <strong>{row.signerName} — {row.status}</strong>
     {row.status==="SIGNED"||row.status==="PAID"?<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}>
      <button type="button" onClick={()=>downloadRequesterDocument(row,"signed")}>Download signed document</button>
      <button type="button" onClick={()=>downloadRequesterDocument(row,"details")}>Download Gateway bank / payment details</button>
     </div>:null}
     {row.particularsMode==="signer"&&row.particulars&&<p style={{margin:"8px 0"}}>{row.paymentMethod==="mobile_money"?[row.particulars.provider,row.particulars.mobileNumber,row.particulars.registeredName].filter(Boolean).join(" · "):[row.particulars.bankName,row.particulars.accountName,row.particulars.accountNumber,row.particulars.branchOrSwift].filter(Boolean).join(" · ")}</p>}
     {row.particularsMode==="assigner"&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:8,marginTop:8}}>
      {row.paymentMethod==="mobile_money"?<><label>Mobile provider<input value={row.particulars?.provider||""} onChange={e=>updatePayerParticular(row.signerId,"provider",e.target.value)}/></label><label>Mobile number<input value={row.particulars?.mobileNumber||""} onChange={e=>updatePayerParticular(row.signerId,"mobileNumber",e.target.value)}/></label><label>Registered name<input value={row.particulars?.registeredName||""} onChange={e=>updatePayerParticular(row.signerId,"registeredName",e.target.value)}/></label></>:<><label>Bank name<input value={row.particulars?.bankName||""} onChange={e=>updatePayerParticular(row.signerId,"bankName",e.target.value)}/></label><label>Account name<input value={row.particulars?.accountName||""} onChange={e=>updatePayerParticular(row.signerId,"accountName",e.target.value)}/></label><label>Account number<input value={row.particulars?.accountNumber||""} onChange={e=>updatePayerParticular(row.signerId,"accountNumber",e.target.value)}/></label><label>Branch / SWIFT<input value={row.particulars?.branchOrSwift||""} onChange={e=>updatePayerParticular(row.signerId,"branchOrSwift",e.target.value)}/></label></>}
      <button type="button" onClick={()=>savePayerParticulars(row)}>Save encrypted particulars</button>
     </div>}
     {row.paymentMethod==="mobile_money"&&<div style={{display:"grid",gap:6,marginTop:8}}><label><input type="checkbox" checked={!!mobileChecks[row.signerId]?.number} onChange={e=>setMobileChecks(prev=>({...prev,[row.signerId]:{...prev[row.signerId],number:e.target.checked}}))}/> I checked the mobile number against the registered account.</label><label><input type="checkbox" checked={!!mobileChecks[row.signerId]?.name} onChange={e=>setMobileChecks(prev=>({...prev,[row.signerId]:{...prev[row.signerId],name:e.target.checked}}))}/> I checked the registered account name.</label><button type="button" disabled={row.mobileNumberVerified||!mobileChecks[row.signerId]?.number||!mobileChecks[row.signerId]?.name} onClick={()=>verifyPayerMobile(row)}>{row.mobileNumberVerified?"Mobile details verified":"Confirm mobile details"}</button></div>}
     <button type="button" disabled={row.status!=="SIGNED"||row.flagged||row.status==="PAID"||(row.paymentMethod==="mobile_money"&&!row.mobileNumberVerified)} onClick={()=>markPayerRowPaid(row)} style={{marginTop:8}}>Mark payment paid</button>
    </article>)}
   </div>}</div>}
  <section className="payment-final-submission" data-testid="payment-sheet-final-submission" aria-label="Complete confidential payment submission" style={{marginTop:18,padding:14,border:"2px solid var(--border)",borderRadius:10}}>
   <h4 style={{margin:"0 0 8px"}}>Requester submission</h4>
   {dispatchResult?.status==="INVITATIONS_SENT"?<p role="status">{sendActionStatus}</p>:dispatchResult?.status==="INVITATION_FAILURE"?<button type="button" disabled={dispatchBusy||!gatewayResult?.id} onClick={sendInvitations}>{dispatchBusy?"Retrying failed deliveries…":"Retry failed signature requests"}</button>:<button type="button" data-testid="payment-sheet-send-requests" data-ready={sendActionReady?"true":"false"} disabled={dispatchBusy} onClick={sendInvitations}>{dispatchBusy?"Sending signature requests…":"Complete submission and send signature requests"}</button>}
   {dispatchResult?.status!=="INVITATIONS_SENT"&&<p className="muted" role="status" style={{marginBottom:0}}>{sendActionStatus}</p>}
  </section>
 </section>;
}
