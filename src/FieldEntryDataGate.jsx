import React,{useCallback,useEffect,useRef,useState}from"react";
import{getActualDataAccessStatus}from"./firebase/systemControl";

const DATA_TYPE_LABELS={
  governance:"Governance and Board records",
  finance:"Finance and accounting records",
  procurement:"Procurement and supplier records",
  personnel:"Staff and membership records",
  invitations:"Invitation and onboarding records",
  signatures:"Signing and approval records",
  system:"System and security records",
  documents:"Documents and correspondence",
  operations:"Field operations and programme records",
  other:"Other portal records"
};
const PORTAL_DATA_TYPE_RULES=[
  [/auditor|security|system settings|administrator|administrative profiles|settings portal|it operations|department portal builder/i,"system"],
  [/procurement/i,"procurement"],
  [/finance|accounting|employee payments/i,"finance"],
  [/document|archive registry|downloads/i,"documents"],
  [/signature|signing/i,"signatures"],
  [/invitation|induction/i,"invitations"],
  [/member|personnel|employee/i,"personnel"],
  [/meeting|resolution|voting|decision|action|board|governance|oversight|report|audit trail/i,"governance"],
  [/gis|rangeland|livestock|field operations|operations|environment|outreach|community/i,"operations"]
];
const dataTypeForPortal=portal=>{
  const name=String(portal||"").trim();
  return PORTAL_DATA_TYPE_RULES.find(([pattern])=>pattern.test(name))?.[1]||"other";
};
const ENVIRONMENTS=[["TRIAL","Trial data — testing and demonstrations"],["ACTUAL","Actual data — official institutional records"]];
const ACTUAL_ONLY_TYPES=new Set(["system"]);
const ACTUAL_ONLY_PORTAL_HINT=/auditor|security|system settings/i;
const portalRequiresActual=portal=>ACTUAL_ONLY_PORTAL_HINT.test(String(portal||""));
const verificationMapKey="irpaPortalDataEntryVerifications";

/* Portals remain navigable before declaration. Non-meeting portals gate only real data-entry attempts. */
const MEETING_PORTALS=new Set(["meetings","meeting centre","meeting portal","meeting room","participants","resolutions","voting","actions","decisions"]);

/* Controls that never count as data entry. Add data-irpa-no-gate to any element or container to opt it out. */
const NEVER_GATE='[data-irpa-field-gate],[data-irpa-no-gate],.sidebar,.topbar,nav,[role="navigation"],[role="search"],[role="searchbox"],.desktop-webapp-navigation-roller,.page-back-next-navigation,.module-interlink-bar,[aria-label="Navigate to a sub-portal within the current portal"]';
const NON_ENTRY_INPUT=/^(hidden|button|submit|reset|image|search|range)$/i;
const SEARCH_HINT=/^\s*(search|filter|find)\b/i;
/* Buttons count as data entry when their label starts with one of these actions. */
const ENTRY_BUTTON=/^\s*(?:\+\s*)?(add|create|new|save|submit|register|upload|send|invite|approve|reject|issue|record|import|publish|post|vote|cast|sign(?!\s*(in|out)\b)|delete|remove)\b/i;

const readMap=()=>{try{const v=JSON.parse(window.sessionStorage.getItem(verificationMapKey)||"{}");return v&&typeof v==="object"?v:{}}catch{return null}};
const applyRecord=record=>{
  try{
    window.sessionStorage.setItem("irpaFieldEntryVerification",JSON.stringify(record));
    window.sessionStorage.setItem("irpaDataTypeVerified",record.dataType);
    window.sessionStorage.setItem("irpaDataEnvironment",record.environment);
    window.sessionStorage.setItem("irpaDataEnvironmentTarget",record.portal);
    window.sessionStorage.setItem("irpaDataEnvironmentSelectedAt",record.verifiedAt);
    window.sessionStorage.setItem("irpaIdentityDataEnvironment","ACTUAL");
    window.sessionStorage.setItem("irpaActualDataAccessVerified",record.environment==="ACTUAL"&&window.sessionStorage.getItem("irpaActualDataAccessOpen")==="true"?"true":"false");
    return true;
  }catch{return false}
};
const labelOf=el=>String(el.getAttribute("aria-label")||el.value||el.textContent||"").trim();
const isEntryField=el=>{
  if(!el||!el.matches||el.closest(NEVER_GATE))return false;
  if(el.matches("textarea,select,[contenteditable=''],[contenteditable='true']"))return !SEARCH_HINT.test(String(el.getAttribute("aria-label")||el.getAttribute("placeholder")||""));
  if(el.matches("input")){
    const type=el.getAttribute("type")||"text";
    if(NON_ENTRY_INPUT.test(type))return false;
    return !SEARCH_HINT.test(String(el.getAttribute("aria-label")||el.getAttribute("placeholder")||""));
  }
  return false;
};
function replayFieldAttempt(resume){
  const el=resume&&resume.el;
  if(!el||!document.contains(el))return;
  if(resume.kind!=="field"){el.focus?.();return}
  el.focus?.();
  const key=resume.key;
  let inputType=resume.inputType||"";
  let data=resume.data;
  if(key==="Enter"){
    if(el.matches("textarea,[contenteditable='true']")){
      if(el.matches("[contenteditable='true']")){document.execCommand("insertLineBreak");return}
      inputType="insertLineBreak";data="\n";
    }else{
      if(el.form&&el.form.requestSubmit)el.form.requestSubmit();
      return;
    }
  }else if(key==="Backspace")inputType="deleteContentBackward";
  else if(key==="Delete")inputType="deleteContentForward";
  else if(typeof key==="string"&&key.length===1){inputType="insertText";data=key}
  if(el.matches("[contenteditable='true']")){
    if(inputType==="insertText"&&data!=null)document.execCommand("insertText",false,String(data));
    else if(inputType==="deleteContentBackward")document.execCommand("delete",false);
    else if(inputType==="insertLineBreak")document.execCommand("insertLineBreak",false);
    return;
  }
  if(!el.matches("input,textarea"))return;
  const value=String(el.value||"");
  let start=Number.isInteger(resume.selectionStart)?resume.selectionStart:value.length;
  let end=Number.isInteger(resume.selectionEnd)?resume.selectionEnd:start;
  if(inputType==="deleteContentBackward"&&start===end&&start>0)start-=1;
  else if(inputType==="deleteContentForward"&&start===end&&end<value.length)end+=1;
  let replacement="";
  if(inputType==="insertText"||inputType==="insertCompositionText")replacement=String(data??"");
  else if(inputType==="insertLineBreak"||inputType==="insertParagraph")replacement="\n";
  else if(!/^delete/.test(inputType))return;
  const nextValue=value.slice(0,start)+replacement+value.slice(end);
  const proto=el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
  const setter=Object.getOwnPropertyDescriptor(proto,"value")?.set;
  if(setter)setter.call(el,nextValue);else el.value=nextValue;
  const caret=start+replacement.length;
  try{el.setSelectionRange(caret,caret)}catch{}
  el.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:inputType||"insertText",data:replacement||null}));
}
const isEntryClick=el=>{
  if(!el||!el.matches||el.closest(NEVER_GATE))return false;
  if(el.matches('input[type="checkbox"],input[type="radio"],input[type="file"],input[type="submit"]'))return !SEARCH_HINT.test(String(el.getAttribute("aria-label")||""));
  if(el.matches('button[type="submit"]'))return true;
  if(el.matches('button,[role="button"]'))return ENTRY_BUTTON.test(labelOf(el));
  return false;
};

export default function FieldEntryDataGate({portal}){
  const currentPortal=String(portal||"Dashboard").trim().replace(/\s+/g," ").slice(0,100)||"Dashboard";
  const[field,setField]=useState(null);
  const[dataType,setDataType]=useState("");
  const[environment,setEnvironment]=useState("");
  const[confirmed,setConfirmed]=useState(false);
  const[storageError,setStorageError]=useState("");
  const[actualDataAccessOpen,setActualDataAccessOpen]=useState(false);
  const[actualDataAccessLoading,setActualDataAccessLoading]=useState(true);
  const pending=useRef(null);
  const openRef=useRef(false);
  const replaying=useRef(false);
  const portalRef=useRef(currentPortal);
  portalRef.current=currentPortal;
  const actualOnly=ACTUAL_ONLY_TYPES.has(dataType)||portalRequiresActual(field?field.portal:currentPortal);

  const isVerified=useCallback(name=>{
    const map=readMap();
    const record=map&&map[name];
    if(!record||record.portal!==name)return false;
    try{
      return record.environment===String(window.sessionStorage.getItem("irpaDataEnvironment")||"").toUpperCase()
        &&window.sessionStorage.getItem("irpaDataEnvironmentTarget")===name;
    }catch{return false}
  },[]);
  const openGate=useCallback((name,attempt)=>{
    pending.current=attempt||null;
    setStorageError("");setDataType(dataTypeForPortal(name));setEnvironment("");setConfirmed(false);
    openRef.current=true;
    setField({portal:name});
  },[]);

  useEffect(()=>{
    if(!field){setActualDataAccessLoading(false);return;}
    let current=true;
    setActualDataAccessLoading(true);
    getActualDataAccessStatus().then(status=>{
      if(current){setActualDataAccessOpen(status?.enabled===true);try{window.sessionStorage.setItem("irpaActualDataAccessOpen",status?.enabled===true?"true":"false")}catch{}}
    }).catch(()=>{
      // Fail closed: a missing/unavailable gate status never enables actual-data entry.
      if(current){setActualDataAccessOpen(false);try{window.sessionStorage.setItem("irpaActualDataAccessOpen","false");window.sessionStorage.setItem("irpaActualDataAccessVerified","false")}catch{}}
    }).finally(()=>{if(current)setActualDataAccessLoading(false)});
    return()=>{current=false};
  },[field?.portal]);

  const previousPortalRef=useRef(currentPortal);

  /* Leaving a portal invalidates its environment declaration. On return, the user must
     declare the environment again on the first data-entry attempt. Navigation alone
     (including Back/Next) still never opens the gate. */
  useEffect(()=>{
    const previousPortal=previousPortalRef.current;
    previousPortalRef.current=currentPortal;
    let map=readMap();
    if(map===null){setStorageError("This browser session could not read the verification record. Enable session storage and retry.");return}
    if(previousPortal!==currentPortal){
      const nextMap={...map};
      delete nextMap[previousPortal];
      try{
        window.sessionStorage.setItem(verificationMapKey,JSON.stringify(nextMap));
        for(const key of ["irpaFieldEntryVerification","irpaDataTypeVerified","irpaDataEnvironment","irpaDataEnvironmentTarget","irpaDataEnvironmentSelectedAt"]){
          window.sessionStorage.removeItem(key);
        }
        window.dispatchEvent(new CustomEvent("irpa:data-environment-left",{detail:{portal:previousPortal}}));
      }catch{
        setStorageError("The previous portal's data-environment declaration could not be cleared. The gate remains locked; enable session storage and retry.");
        setField(null);openRef.current=false;pending.current=null;
        return;
      }
      map=nextMap;
    }
    const record=map[currentPortal];
    if(record)applyRecord(record);
    setField(null);openRef.current=false;pending.current=null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[currentPortal]);

  /* Selecting Documents only opens the issuance workspace; it does not start a record read or write. Defer the environment prompt until the first field, upload, submit or issue attempt so the available forms remain discoverable before environment confirmation. */
/* The gate opens only when the user attempts to enter data in a portal that has not been verified yet. */
  useEffect(()=>{
    const attempt=(event,el,kind)=>{
      if(replaying.current||openRef.current)return false;
      const scope=el.closest("[data-irpa-portal]");
      const name=String((scope&&scope.getAttribute("data-irpa-portal"))||portalRef.current).trim().replace(/\s+/g," ").slice(0,100)||"Dashboard";
      if(MEETING_PORTALS.has(name.toLowerCase()))return false;
      if(isVerified(name))return false;
      event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
      if(kind==="field"&&typeof el.blur==="function")el.blur();
      openGate(name,{el,kind,key:event.type==="keydown"?event.key:null,inputType:event.inputType||"",data:event.data??null,selectionStart:Number.isInteger(el.selectionStart)?el.selectionStart:null,selectionEnd:Number.isInteger(el.selectionEnd)?el.selectionEnd:null});
      return true;
    };
    const onMouseDown=e=>{const el=e.target&&e.target.closest?e.target.closest("select"):null;if(el&&isEntryField(el))attempt(e,el,"field")};
    const onKeyDown=e=>{
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const printable=e.key&&(e.key.length===1||e.key==="Backspace"||e.key==="Delete"||e.key==="Enter");
      if(!printable)return;
      const el=e.target;
      if(el&&el.matches&&el.matches("input,textarea,select,[contenteditable]")&&isEntryField(el))attempt(e,el,"field");
    };
    const onBeforeInput=e=>{const el=e.target;if(el&&el.matches&&isEntryField(el))attempt(e,el,"field")};
    const onClick=e=>{const el=e.target&&e.target.closest?e.target.closest('button,[role="button"],input'):null;if(el&&isEntryClick(el))attempt(e,el,"click")};
    const onSubmit=e=>{const form=e.target;if(form&&form.matches&&form.matches("form")&&!form.closest(NEVER_GATE))attempt(e,form,"submit")};
    document.addEventListener("mousedown",onMouseDown,true);
    document.addEventListener("keydown",onKeyDown,true);
    document.addEventListener("beforeinput",onBeforeInput,true);
    document.addEventListener("click",onClick,true);
    document.addEventListener("submit",onSubmit,true);
    return()=>{
      document.removeEventListener("mousedown",onMouseDown,true);
      document.removeEventListener("keydown",onKeyDown,true);
      document.removeEventListener("beforeinput",onBeforeInput,true);
      document.removeEventListener("click",onClick,true);
      document.removeEventListener("submit",onSubmit,true);
    };
  },[isVerified,openGate]);

  const close=()=>{setField(null);openRef.current=false;pending.current=null};
  const proceed=()=>{
    if(!field||!dataType||!environment||(environment==="ACTUAL"&&!confirmed))return;
    if(environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen)return;
    if(actualOnly&&environment!=="ACTUAL")return;
    const selectedEnvironment=actualOnly?"ACTUAL":environment;
    const record={dataType,environment:selectedEnvironment,portal:field.portal,verifiedAt:new Date().toISOString()};
    const existing=readMap();
    if(existing===null||!applyRecord(record)){
      setStorageError("Verification could not be saved in this browser session. The gate remains locked; enable session storage and retry.");
      return;
    }
    try{window.sessionStorage.setItem(verificationMapKey,JSON.stringify({...existing,[field.portal]:record}));window.dispatchEvent(new CustomEvent("irpa:data-environment-changed",{detail:record}))}catch{
      setStorageError("Verification could not be saved in this browser session. The gate remains locked; enable session storage and retry.");
      return;
    }
    const resume=pending.current;
    close();
    /* When a portal is opened with its environment gate, the shell's navigation-focus effect may
       run behind this modal. Restore focus to the portal body after the gate unmounts; if this
       gate interrupted a specific field/action, preserve the existing replay behavior instead. */
    if(!resume){
      const focusPortalContent=()=>{
        const target=document.querySelector("#root .app-shell .main-area > .content-area [data-active-portal-content]");
        if(target&&target.dataset.activePortalContent===field.portal)target.focus({preventScroll:true});
      };
      window.requestAnimationFrame(()=>{
        focusPortalContent();
        window.setTimeout(focusPortalContent,120);
      });
    }
    /* Give the person back what they were doing: refocus the field, or repeat the click/submit once the gate has closed. */
    if(resume&&resume.el&&document.contains(resume.el)){
      replaying.current=true;
      setTimeout(()=>{
        try{
          if(resume.kind==="field")replayFieldAttempt(resume);
          else if(resume.kind==="click"&&resume.el.click)resume.el.click();
          else if(resume.kind==="submit"&&resume.el.requestSubmit)resume.el.requestSubmit();
        }finally{replaying.current=false}
      },0);
    }
  };

  if(!field)return null;
  const disabled=actualDataAccessLoading||!dataType||!environment||(environment==="ACTUAL"&&!confirmed)||(environment==="ACTUAL"&&!actualOnly&&!actualDataAccessOpen)||(actualOnly&&environment!=="ACTUAL");
  return <div data-irpa-field-gate role="dialog" aria-modal="true" aria-labelledby="irpa-field-gate-title" onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();close()}}} style={{position:"fixed",inset:0,zIndex:30000,display:"flex",alignItems:"center",justifyContent:"center",padding:20,background:"rgba(3,12,10,.78)",backdropFilter:"blur(5px)",overflowY:"auto"}}>
    <section style={{width:"min(100%,680px)",maxHeight:"92vh",overflowY:"auto",background:"var(--surface, #fff)",color:"var(--text, #14231f)",border:"1px solid var(--border, #cbd5d1)",borderRadius:18,padding:24,boxShadow:"0 24px 80px rgba(0,0,0,.35)"}}>
      <div style={{fontSize:12,fontWeight:800,letterSpacing:1.4,textTransform:"uppercase",opacity:.75}}>IRPA · Data Control</div>
      <h2 id="irpa-field-gate-title" style={{margin:"8px 0 6px",fontSize:25}}>Confirm this portal’s data environment</h2>
      <p style={{margin:"0 0 16px",lineHeight:1.5}}>You are about to enter data in the selected portal. Its data category is matched automatically. Confirm whether you are using trial or official institutional data. This declaration applies only to this portal.</p>
      <div style={{padding:12,borderRadius:10,background:"var(--surface-muted, #f1f5f3)",marginBottom:18}}>
        <strong>Selected portal / sub-portal:</strong> {field.portal}
      </div>
      <div aria-label="Data category for selected portal" style={{padding:14,border:"1px solid var(--border, #cbd5d1)",borderRadius:10,background:"var(--surface-muted, #f1f5f3)",marginBottom:18}}>
        <div style={{fontSize:12,fontWeight:750,letterSpacing:.5,textTransform:"uppercase",opacity:.75,marginBottom:5}}>Data category · matched to this portal</div>
        <strong>{DATA_TYPE_LABELS[dataType]||DATA_TYPE_LABELS.other}</strong>
        <div style={{fontSize:13,lineHeight:1.45,marginTop:4}}>This category is selected automatically. The Data Gate will not show unrelated portal categories.</div>
      </div>ldset>
      <fieldset style={{border:0,padding:0,margin:"0 0 16px"}}>
        <legend style={{fontWeight:750,marginBottom:10}}>2. Select the data environment (Required)</legend>
        {ENVIRONMENTS.map(([value,label])=><label key={value} style={{display:"flex",alignItems:"flex-start",gap:9,padding:"10px 0",cursor:actualOnly&&value==="TRIAL"?"not-allowed":"pointer",opacity:actualOnly&&value==="TRIAL"?.5:1}}>
          <input type="radio" name="irpa-data-environment" value={value} disabled={(actualOnly&&value==="TRIAL")||(value==="ACTUAL"&&!actualOnly&&(!actualDataAccessOpen||actualDataAccessLoading))} checked={environment===value} onChange={()=>{setEnvironment(value);setConfirmed(false)}} style={{marginTop:3}}/>
          <span>{label}{actualOnly&&value==="TRIAL"?" — unavailable for protected system-security records":""}</span>
        </label>)}
      </fieldset>
      {actualOnly&&<p style={{padding:12,borderRadius:9,background:"var(--surface-muted, #f1f5f3)",lineHeight:1.45}}>The Signature Portal and other operational portals can use TRIAL mode for testing. Identity, signer identity, auditor and system-security records remain protected by their specific authorization rules.</p>}
      {!actualOnly&&!actualDataAccessOpen&&<p role="status" style={{padding:12,borderRadius:9,background:"var(--surface-muted, #f1f5f3)",lineHeight:1.45}}><strong>ACTUAL-DATA ENTRY IS CLOSED.</strong> Trial entry remains available. The IRPA Administrator may open actual-data entry only after final system tests have passed.</p>}
      {!actualOnly&&actualDataAccessLoading&&<p role="status">Checking administrator-controlled actual-data access…</p>}
      {environment==="ACTUAL"&&<label style={{display:"flex",alignItems:"flex-start",gap:10,padding:12,border:"1px solid #b7791f",borderRadius:9,marginBottom:16}}>
        <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} style={{marginTop:3}}/>
        <span>I confirm this portal’s data-entry environment for this session. This selection authorises data entry throughout this portal/sub-portal. If ACTUAL DATA is selected, I understand changes may affect live institutional records.</span>
      </label>}
      {environment==="TRIAL"&&<p style={{padding:12,borderRadius:9,background:"var(--surface-muted, #f1f5f3)",lineHeight:1.45}}>Use test records only. Do not enter confidential live information into trial records. Identity and security configuration remain in ACTUAL DATA.</p>}
      {storageError&&<p role="alert" style={{padding:12,borderRadius:9,background:"#fff1f0",color:"#9b1c1c"}}>{storageError}</p>}
      <button type="button" disabled={disabled} onClick={proceed} style={{width:"100%",minHeight:46,marginTop:8,border:0,borderRadius:9,fontWeight:800,cursor:disabled?"not-allowed":"pointer",opacity:disabled?.55:1}}>Confirm environment and continue</button><button type="button" onClick={close} style={{width:"100%",minHeight:42,marginTop:8,border:"1px solid var(--border, #cbd5d1)",borderRadius:9,background:"transparent",fontWeight:700,cursor:"pointer"}}>Cancel — I am not entering data</button>
    </section>
  </div>;
}
