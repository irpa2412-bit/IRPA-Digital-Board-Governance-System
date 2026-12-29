import React,{useMemo}from"react";
import{encodeQrMatrix}from"../documents/qrCode.mjs";
import IrpaFormOutputActions from "../documents/IrpaFormOutputActions.jsx";

const display=value=>Array.isArray(value)?value.join(", "):value&&typeof value==="object"?JSON.stringify(value):String(value??"").trim()||"Not provided";

export default function InitiatorFormReview({open,title,subtitle,fields=[],qrValue,busy=false,confirmLabel="Submit",onEdit,onConfirm}){
 const matrix=useMemo(()=>{try{return encodeQrMatrix(String(qrValue||"IRPA-DRAFT-REVIEW"))}catch{return[]}},[qrValue]);
 if(!open)return null;
 return <div role="dialog" aria-modal="true" aria-label="Complete form review" style={{position:"fixed",inset:0,zIndex:14000,background:"rgba(15,23,42,.72)",overflowY:"auto",padding:"24px 12px"}}>
  <section className="panel" data-irpa-no-collapse="true" style={{maxWidth:980,margin:"0 auto",background:"#fff",color:"#17212b",maxHeight:"none",overflow:"visible",padding:0,border:"1px solid #d6ded8"}}>
   <div aria-label="IRPA institutional letterhead" style={{aspectRatio:"794 / 185",overflow:"hidden",position:"relative",background:"#fff"}}>
    <img src="/assets/letterhead.svg" alt="Improvement of Rangeland in Pastoral Areas institutional letterhead" style={{display:"block",width:"100%",height:"auto",maxWidth:"none",position:"absolute",left:0,top:0,objectPosition:"top"}}/>
   </div>
   <div style={{padding:"0 34px 28px"}}>
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:14,flexWrap:"wrap",borderBottom:"1px solid #d6ded8",paddingBottom:12}}>
     <div style={{minWidth:0,flex:"1 1 360px"}}>
      <h2 style={{fontFamily:"'Times New Roman',serif",fontSize:23,lineHeight:1.15,margin:"8px 0 7px",color:"#17212b"}}>{title}</h2>
      <p style={{fontFamily:"'Times New Roman',serif",fontSize:12,color:"#53615a",margin:"0 0 4px"}}>{subtitle||"Review the completed form before submission."}</p>
      <p style={{fontFamily:"'Times New Roman',serif",fontSize:12,fontWeight:700,color:"#9b2c2c",margin:0}}>DRAFT — NOT SUBMITTED</p>
     </div>
     <aside style={{width:128,border:"1px solid #ccd5cf",padding:8,textAlign:"center",flex:"0 0 128px",background:"#fff"}}>
      <strong style={{fontFamily:"'Times New Roman',serif",fontSize:11}}>DRAFT REVIEW QR</strong>
      <div role="img" aria-label="QR code for this draft review only; not a public verification code" style={{display:"grid",gridTemplateColumns:"repeat("+matrix.length+",1fr)",gap:0,aspectRatio:"1",background:"#fff",padding:4,marginTop:7}}>
       {matrix.flatMap((row,r)=>row.map((dark,c)=><span key={r+"-"+c} style={{background:dark?"#17212b":"#fff",aspectRatio:"1"}}/>))}
      </div>
      <small style={{display:"block",marginTop:7,lineHeight:1.3,fontSize:10}}>Draft reference only. This QR does not verify an issued document.</small>
      <small style={{display:"block",marginTop:4,overflowWrap:"anywhere",fontSize:9}}>{qrValue}</small>
     </aside>
    </div>
    <h3 style={{fontFamily:"'Times New Roman',serif",fontSize:16,margin:"16px 0 11px",color:"#24533f"}}>Document particulars</h3>
    <div style={{fontFamily:"'Times New Roman',serif",display:"grid",gridTemplateColumns:"minmax(0,1fr)",gap:9}}>
     {fields.map((field,index)=><div key={field.name||field.label||index} style={{paddingBottom:8,borderBottom:"1px solid #e7ebe8",overflowWrap:"anywhere"}}>
      <strong style={{display:"block",fontSize:13,color:"#17212b",marginBottom:3}}>{field.label||"Field"}:</strong>
      <div style={{paddingLeft:20,fontSize:13.5,lineHeight:1.35,whiteSpace:"pre-wrap",color:"#24312b"}}>{display(field.value)}</div>
     </div>)}
    </div>
    <div style={{borderTop:"1px solid #24533f",marginTop:18,paddingTop:12,display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",fontFamily:"'Times New Roman',serif",fontSize:11,color:"#59645e"}}>
     <span>NGO Registration No.: 00NGO/R/5491</span>
     <strong>IRPA — Pastoral Prosperity</strong>
    </div>
    <div style={{marginTop:16,padding:12,background:"#f7f9f7",border:"1px solid #dce4de"}}>
     <strong style={{display:"block",fontSize:12,marginBottom:8,color:"#24533f"}}>Form document outputs</strong>
     <IrpaFormOutputActions title={title} fields={fields} status="DRAFT — NOT SUBMITTED" qrValue={qrValue}/>
    </div>
    <p style={{marginTop:15,fontSize:12,color:"#475569"}}>Check the complete form and supporting details. These files are draft copies until the existing submission and authorisation workflow completes. Use Edit to return to the form. Submission does not itself approve or issue the document.</p>
    <div className="form-actions" style={{justifyContent:"flex-end",marginTop:16}}><button type="button" className="secondary-button" disabled={busy} onClick={onEdit}>Edit form</button><button type="button" disabled={busy} onClick={onConfirm}>{busy?"Submitting…":confirmLabel}</button></div>
   </div>
  </section>
 </div>
}
