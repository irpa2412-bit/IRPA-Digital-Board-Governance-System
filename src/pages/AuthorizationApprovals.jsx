import React,{useState}from"react";
import AuthorizationWorkflow from"./AuthorizationWorkflow";
import ApprovalPortalDashboard from"./ApprovalPortalDashboard";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import FinancePortfolio from"./FinancePortfolio";
import ProcurementPortal from"./ProcurementPortal";
import FormTemplateAuthorisationPanel from"../authorization/FormTemplateAuthorisationPanel.jsx";
const PORTAL_LAYOUT_CSS = `/* Authorization & Approvals: contain every panel and wide data surface within the available viewport. */
.authorization-approvals-portal {
  display: block;
  width: 100%;
  max-width: min(100%, 1440px);
  min-width: 0;
  margin-inline: auto;
  padding-inline: clamp(12px, 2vw, 24px);
  box-sizing: border-box;
}
.authorization-approvals-portal,
.authorization-approvals-portal * {
  box-sizing: border-box;
  min-width: 0;
}
.authorization-approvals-portal > * {
  width: 100%;
  max-width: 100%;
}
.authorization-approvals-portal .panel,
.authorization-approvals-portal section,
.authorization-approvals-portal form,
.authorization-approvals-portal .form-grid,
.authorization-approvals-portal .detail-grid,
.authorization-approvals-portal .approval-count-grid {
  min-width: 0;
  max-width: 100%;
}
.authorization-approvals-portal .form-grid,
.authorization-approvals-portal .detail-grid,
.authorization-approvals-portal .approval-count-grid {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
}
.authorization-approvals-portal .table-responsive,
.authorization-approvals-portal .table-wrapper,
.authorization-approvals-portal .table-scroll {
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  -webkit-overflow-scrolling: touch;
}
.authorization-approvals-portal .table-responsive table,
.authorization-approvals-portal .table-wrapper table,
.authorization-approvals-portal .table-scroll table {
  width: 100%;
  max-width: 100%;
}
.authorization-approvals-portal th,
.authorization-approvals-portal td,
.authorization-approvals-portal p,
.authorization-approvals-portal li,
.authorization-approvals-portal label,
.authorization-approvals-portal strong,
.authorization-approvals-portal small {
  overflow-wrap: anywhere;
  word-break: normal;
}
.authorization-approvals-portal input,
.authorization-approvals-portal select,
.authorization-approvals-portal textarea,
.authorization-approvals-portal button {
  max-width: 100%;
}
.authorization-approvals-portal img,
.authorization-approvals-portal iframe,
.authorization-approvals-portal canvas,
.authorization-approvals-portal video {
  max-width: 100%;
}
@media (max-width: 700px) {
  .authorization-approvals-portal .form-grid,
  .authorization-approvals-portal .detail-grid,
  .authorization-approvals-portal .approval-count-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .authorization-approvals-portal .form-field-wide {
    grid-column: 1 / -1;
  }
  .authorization-approvals-portal .table-responsive table,
  .authorization-approvals-portal .table-wrapper table,
  .authorization-approvals-portal .table-scroll table {
    min-width: 640px;
  }
}

.authorization-approvals-portal { margin-inline:auto; width:100%; max-width:min(100%,1440px); }
.authorization-approvals-portal .authorization-workspace-pane {
  width:100%; min-width:0; margin:0 0 16px; border:1px solid var(--irpa-readable-border,#cbd9d2);
  border-radius:12px; background:var(--irpa-readable-surface,#fff); overflow:hidden;
}
.authorization-approvals-portal .authorization-workspace-pane-header {
  display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;
  padding:12px 16px; border-bottom:1px solid var(--irpa-readable-border,#cbd9d2);
}
.authorization-approvals-portal .authorization-workspace-pane-header h2 { margin:0; font-size:1.05rem; }
.authorization-approvals-portal .authorization-workspace-pane-header button {
  min-height:40px; padding:8px 14px; font-weight:700; letter-spacing:.03em;
}
.authorization-approvals-portal .authorization-workspace-pane-content { min-width:0; padding:12px; }
.authorization-approvals-portal .authorization-workspace-pane-content > * { min-width:0; max-width:100%; }
 feat/authorization-pane-collapse-expand-20261219
.organizational-workspace-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:16px; width:100%; min-width:0; }
.organizational-workspace-card { grid-column:span 3; min-width:0; padding:16px; border:1px solid var(--irpa-readable-border,#cbd9d2); border-radius:12px; background:var(--irpa-readable-surface,#fff); }
.organizational-workspace-card h3 { margin:0 0 8px; overflow-wrap:anywhere; }
.organizational-workspace-card p,.organizational-workspace-card li { overflow-wrap:anywhere; }
.organizational-workspace-card ul { margin:8px 0 0; padding-left:18px; }
.workspace-layout-note { margin:14px 0 0; font-size:13px; color:var(--irpa-readable-muted,#526579); }
@media (max-width:1100px) { .organizational-workspace-grid { grid-template-columns:repeat(8,minmax(0,1fr)); } .organizational-workspace-card { grid-column:span 4; } }
@media (max-width:700px) { .organizational-workspace-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } .organizational-workspace-card { grid-column:1/-1; } }

main
`;
export default function AuthorizationApprovals({profile,employee,isAdmin=false,financePortalAccess=false}){
 const[doc,setDoc]=useState(null);
 const[collapsed,setCollapsed]=useState({});
 const togglePane=id=>setCollapsed(current=>({...current,[id]:!current[id]}));
 const pane=(id,title,content)=> <section className="authorization-workspace-pane" data-pane-id={id} aria-label={title}>
  <header className="authorization-workspace-pane-header"><h2>{title}</h2><button type="button" onClick={()=>togglePane(id)} aria-expanded={!collapsed[id]} aria-controls={`authorization-pane-${id}`}>{collapsed[id]?"EXPAND":"COLLAPSE"}</button></header>
  {!collapsed[id]&&<div className="authorization-workspace-pane-content" id={`authorization-pane-${id}`}>{content}</div>}
 </section>;
 return <main className="authorization-approvals-portal" aria-label="Authorization & Approvals portal" data-testid="authorization-approvals-pane">
  <style>{PORTAL_LAYOUT_CSS}</style>
 feat/authorization-pane-collapse-expand-20261219
  {pane("application-directory","Organisational application workspaces",<section className="panel organizational-application-directory" aria-label="Organizational applications using central authorization"><div className="panel-header"><div><span className="eyebrow">CENTRAL ORGANISATIONAL REQUEST CHANNEL</span><p className="panel-description">Requests and approvals for these operational areas are governed through this portal. The source applications retain their operational records and execution functions; the authorization decision and audit trail are centralised here. Employee personal applications remain separate: {STAFF_SELF_SERVICE_EXCLUSIONS.join("; ")}.</p></div></div><div className="organizational-workspace-grid">{ORGANIZATIONAL_APPLICATIONS.map(item=><article className="organizational-workspace-card" key={item.id}><h3>{item.label}</h3><p>{item.modules.join(" · ")}</p><ul>{item.categories.map(category=><li key={category}>{category}</li>)}</ul></article>)}</div><p className="workspace-layout-note">Workspace layout standard: fluid 12 / 8 / 4-column responsive grid; minimum card width {ORGANIZATIONAL_WORKSPACE_LAYOUT.minCardWidthPx}px; content width capped at {ORGANIZATIONAL_WORKSPACE_LAYOUT.maxContentWidthPx}px; {ORGANIZATIONAL_WORKSPACE_LAYOUT.minimumControlHeightPx}px minimum control height; tables may scroll within their own region without widening the page.</p></section>)}

 main
  {pane("authorization-inbox","My authorization inbox",<ApprovalPortalDashboard/>)}
  {pane("finance-approvals","Finance approval tasks",<FinancePortfolio profile={profile} employee={employee} isAdmin={isAdmin} view="approvals"/>)}
  {pane("procurement-approvals","Procurement approval tasks",<ProcurementPortal profile={profile} view="approvals"/>)}
  {pane("supporting-documents","Authorization supporting documents",<><ControlledDocumentUpload purpose="Authorization Supporting Document" onUploaded={setDoc}/>{doc&&<div className="success-message action-feedback">Supporting document ready and linked to the next authorization request: <strong>{doc.reference||doc.title}</strong>. Signature routing is available only after an authorization record reaches the appropriate approved state.</div>}</>)}
  {pane("new-request","Submit an organisational authorization request",<AuthorizationWorkflow supportingDocument={doc}/>)}
 feat/authorization-pane-collapse-expand-20261219

  {pane("form-template-authorisation","Form template authorisation for execution",<FormTemplateAuthorisationPanel/>)}
 main
 </main>;
}
