import React,{useEffect,useRef,useState}from"react";
import{renderAsync}from"docx-preview";

export default function DocxSignerPreview({bytes}) {
 const host=useRef(null),[error,setError]=useState("");
 useEffect(()=>{let alive=true;const node=host.current;if(!node||!bytes)return;
  node.replaceChildren();setError("");
  renderAsync(bytes,node,undefined,{className:"irpa-docx-preview",inWrapper:true,ignoreWidth:false,ignoreHeight:false,breakPages:true,experimental:false})
   .catch(reason=>{if(alive)setError(reason?.message||"The Word document could not be rendered.");});
  return()=>{alive=false;node.replaceChildren();};
 },[bytes]);
 return <div className="panel mobile-signing-panel" style={{marginBottom:18}}>
  <strong>Document you are signing</strong>
  <div role="note" className="auth-message" style={{margin:"10px 0"}}>Layout may differ slightly from Microsoft Word.</div>
  {error&&<div role="alert" className="error-message">{error}</div>}
  <div ref={host} style={{maxWidth:"100%",overflowX:"auto",background:"var(--surface)",padding:8}}/>
 </div>;
}
