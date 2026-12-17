import React,{Component,useState}from"react";
import ReactDOM from"react-dom/client";
import App from"./App";
import SigningDiagnostic from"./components/SigningDiagnostic";
import InvitationActivation from"./pages/InvitationActivation";import MeetingEntryGateway from"./pages/MeetingEntryGateway";
import { logout } from "./firebase/auth";
import "./styles/app.css";
import "./styles/workflow.css";
import "./styles/mobile-viewport-containment.css";
import "./styles/tokens.css";
import "./styles/portal-typography.css";
import "./styles/shared-header-hero.css";
import "./styles/mobile-app-enhancement.css";
import "./styles/page-back-next-navigation.css";
import "./styles/grant-intelligence-layout.css";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForControllerChange = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloadedForControllerChange) return;
      reloadedForControllerChange = true;
      window.location.reload();
    });
    const banner = document.getElementById("irpa-update-banner");
    const reloadButton = document.getElementById("irpa-update-reload");
    const showUpdate = () => { if (banner) banner.hidden = false; };
    if (reloadButton) reloadButton.addEventListener("click", async () => { const registration = await navigator.serviceWorker.getRegistration("/"); if (registration?.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" }); else window.location.reload(); });
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => { if (registration.waiting && navigator.serviceWorker.controller) showUpdate(); registration.addEventListener("updatefound", () => { const worker = registration.installing; if (!worker) return; worker.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdate(); }); }); return registration.update(); })
      .catch((error) => {
        console.warn("IRPA offline application shell update check failed:", error);
      });
  });
}

class AppBootBoundary extends Component{
  constructor(props){super(props);this.state={error:null,crashDetails:null};}
  static getDerivedStateFromError(error){return{error};}
  componentDidCatch(error,info){
    const safe=(value)=>String(value||"").replace(/(Bearer\\s+)[^\\s]+/gi,"$1[redacted]").replace(/([?&](?:token|key|secret|password)=)[^&\\s]+/gi,"$1[redacted]").slice(0,12000);
    const stack=safe(error?.stack||"").split("\\n").slice(0,8).join("\\n");
    let activePortal="unknown",accountRole="unknown";
    try{activePortal=document.querySelector("[data-active-portal-content]")?.getAttribute("data-active-portal-content")||"unknown"}catch{}
    try{accountRole=sessionStorage.getItem("irpaActiveAccessAuthority")||localStorage.getItem("irpaActiveAccessAuthority")||"unknown"}catch{}
    const details={name:safe(error?.name||"Error"),message:safe(error?.message||"Unknown runtime error"),stack,componentStack:safe(info?.componentStack||""),activePortalId:safe(activePortal),accountRole:safe(accountRole),buildStamp:safe(import.meta.env.VITE_BUILD_COMMIT||import.meta.env.VITE_BUILD_STAMP||"unavailable"),timestamp:new Date().toISOString()};
    try{sessionStorage.setItem("irpa_last_crash",JSON.stringify(details))}catch{}
    console.error("IRPA_WORKSPACE_STARTUP_CRASH",details);
    this.setState({crashDetails:details});
  }
  handleReload=()=>{window.dispatchEvent(new CustomEvent("irpa:reload-active-portal"));this.setState({error:null,crashDetails:null});};
  handleCopy=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(this.state.crashDetails,null,2));}catch(error){console.warn("Unable to copy crash diagnostics.",error);}};
  handleSafeLogin=async()=>{
    try{await logout();}catch(error){console.error("IRPA safe-login session reset:",error);}
    try{
      window.sessionStorage.clear();
      window.localStorage.removeItem("irpaActiveAccessAuthority");
      window.localStorage.removeItem("irpaAccessAuthoritySelectionState");
      window.localStorage.removeItem("irpaPendingAccessAuthority");
      window.localStorage.removeItem("irpaAdminRedirectPending");
      window.localStorage.removeItem("irpaExpectedGoogleAdminEmail");
    }catch{}
    window.location.replace(window.location.origin+"/");
  };
  render(){
    if(this.state.error){
      return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,boxSizing:"border-box",background:"#07140f",color:"#edf5f1",fontFamily:"Inter,system-ui,sans-serif"}}>
        <section style={{width:"min(620px,100%)",padding:28,border:"1px solid #315a46",borderRadius:16,background:"#0a1d16",boxShadow:"0 20px 60px rgba(0,0,0,.35)"}}>
          <div style={{color:"#d6a52c",fontSize:11,fontWeight:800,letterSpacing:".14em"}}>IRPA DIGITAL BOARD GOVERNANCE SYSTEM</div>
          <h1 style={{margin:"10px 0 8px",fontSize:24}}>The workspace encountered a startup error.</h1>
          <p style={{margin:"0 0 18px",lineHeight:1.55,color:"#b9cbc4"}}>The workspace hit a runtime startup fault. The recovery path below returns the browser to a clean authentication session without changing IRPA authority or security rules.</p>
          <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
          <button type="button" onClick={this.handleSafeLogin} style={{background:"#0b5fa8",border:"1px solid #2f86cf",color:"#fff",borderRadius:10,padding:"11px 16px",fontWeight:700,cursor:"pointer"}}>Return to Safe Login</button>
          <button type="button" onClick={this.handleReload} style={{background:"transparent",border:"1px solid #315a46",color:"#edf5f1",borderRadius:10,padding:"11px 16px",fontWeight:700,cursor:"pointer"}}>Reload Workspace</button>
          {this.state.crashDetails&&<details style={{marginTop:18,textAlign:"left",color:"#d8e5df"}}><summary style={{cursor:"pointer",fontWeight:700}}>Technical details</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontSize:11,maxHeight:320,overflow:"auto",marginTop:10}}>{JSON.stringify(this.state.crashDetails,null,2)}</pre><button type="button" onClick={this.handleCopy} style={{marginTop:8}}>Copy</button></details>}
          </div>
        </section>
      </main>;
    }
    return <>{this.props.children}<SigningDiagnostic/></>;
  }
}

const invitationRoute = new URL(window.location.href).searchParams.has("invitationToken");
const meetingRoute = new URL(window.location.href).searchParams.has("meetingToken");
function MeetingEntrySession(){const[entered,setEntered]=useState(false);if(entered)return <App/>;return <MeetingEntryGateway onEnter={meetingId=>{try{sessionStorage.setItem("irpaMeetingGatewayTarget",meetingId||"")}catch{}setEntered(true)}}/>}

ReactDOM.createRoot(document.getElementById("root"),{
  onUncaughtError:(error)=>console.error("IRPA application startup error",error)
}).render(
  <React.StrictMode>
    <AppBootBoundary>
      {invitationRoute ? <InvitationActivation /> : meetingRoute ? <MeetingEntrySession/> : <App />}
    </AppBootBoundary>
  </React.StrictMode>
);