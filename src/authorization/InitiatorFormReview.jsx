import React,{useMemo}from"react";
import{encodeQrMatrix}from"../documents/qrCode.mjs";

const display=value=>Array.isArray(value)?value.join(", "):value&&typeof value==="object"?JSON.stringify(value):String(value??"").trim()||"Not provided";
export default function InitiatorFormReview({open,title,subtitle,fields=[],qrValue,busy=false,confirmLabel="Submit",onEdit,onConfirm}){
 const matrix=useMemo(()=>{try{return encodeQrMatrix(String(qrValue||"IRPA-DRAFT-REVIEW"))}catch{return[]}},[qrValue]);
 if(!open)return null;
 return <div role="dialog" aria-modal="true" aria-label="Complete form review" style={{position:"fixed",inset:0,zIndex:14000,background:"rgba(15,23,42,.72)",overflowY:"auto",padding:"24px 12px"}}>
  <section className="panel" data-irpa-no-collapse="true" style={{maxWidth:980,margin:"0 auto",background:"white",color:"#17212b",maxHeight:"none",overflow:"visible"}}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}><div><span className="eyebrow">INITIATOR FINAL REVIEW</span><h2 style={{margin:"5px 0"}}>{title}</h2><p className="panel-description">{subtitle||"Review every component before submission."}</p></div><strong style={{border:"2px solid #9b2c2c",color:"#9b2c2c",padding:"7px 12px",transform:"rotate(-2deg)"}}>DRAFT · NOT SUBMITTED</strong></div>
   <div style={{borderBottom:"2px solid #24533f",paddingBottom:12,marginBottom:14}}><img src="/assets/letterhead.svg" alt="IRPA institutional letterhead and logo" style={{display:"block",width:"100%",maxHeight:150,objectFit:"contain",objectPosition:"left center"}}/></div>
   <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 150px",gap:18,alignItems:"start"}}>
    <div><h3 style={{marginTop:0}}>Complete form details</h3><div style={{display:"grid",gridTemplateColumns:"minmax(150px, .38fr) minmax(0,1fr)",borderTop:"1px solid #cbd5e1"}}>{fields.map((field,index)=><React.Fragment key={field.name||field.label||index}><strong style={{padding:"9px 8px",borderBottom:"1px solid #e2e8f0",background:"#f1f5f9",fontSize:13}}>{field.label||"Field"}</strong><div style={{padding:"9px 8px",borderBottom:"1px solid #e2e8f0",whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:13}}>{display(field.value)}</div></React.Fragment>)}</div></div>
    <aside style={{border:"1px solid #cbd5e1",padding:10,textAlign:"center"}}><strong style={{fontSize:12}}>DRAFT REVIEW QR</strong><div role="img" aria-label="QR code for this draft review only; not a public verification code" style={{display:"grid",gridTemplateColumns:"repeat("+matrix.length+",1fr)",gap:0,aspectRatio:"1",background:"#fff",padding:4,marginTop:8}}>{matrix.flatMap((row,r)=>row.map((dark,c)=><span key={r+"-"+c} style={{background:dark?"#111827":"#fff",aspectRatio:"1"}}/>))}</div><small style={{display:"block",marginTop:8,lineHeight:1.35}}>Draft reference only. This QR does not verify an issued document.</small><small style={{display:"block",marginTop:5,overflowWrap:"anywhere"}}>{qrValue}</small></aside>
   </div>
   <p style={{marginTop:16,fontSize:12,color:"#475569"}}>Check the full form, supporting details and selected authorities. Use Edit to return to the form. Submission starts the existing authorization workflow; it does not itself approve or issue the document.</p>
   <div className="form-actions" style={{justifyContent:"flex-end",marginTop:16}}><button type="button" className="secondary-button" disabled={busy} onClick={onEdit}>Edit form</button><button type="button" disabled={busy} onClick={onConfirm}>{busy?"Submitting…":confirmLabel}</button></div>
  </section>
 </div>
}
