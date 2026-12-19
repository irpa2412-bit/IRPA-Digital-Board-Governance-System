import React,{useState}from"react";
import AuthorizationWorkflow from"./AuthorizationWorkflow";
import ApprovalPortalDashboard from"./ApprovalPortalDashboard";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import FinancePortfolio from"./FinancePortfolio";
import ProcurementPortal from"./ProcurementPortal";
import { ORGANIZATIONAL_APPLICATIONS, ORGANIZATIONAL_WORKSPACE_LAYOUT, STAFF_SELF_SERVICE_EXCLUSIONS } from "../authorization/organizationalApplicationRegistry.mjs";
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

.authorization-approvals-portal {
  margin-inline: auto;
  transition: width 160ms ease;
}
.authorization-approvals-portal .authorization-approvals-sizing-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.5rem;
  width: 100%;
  padding: 0.5rem 0;
}
.authorization-approvals-portal .authorization-approvals-sizing-controls span {
  margin-right: auto;
  font-size: 0.875rem;
  color: var(--text-secondary, #52606d);
}
.authorization-approvals-portal .authorization-approvals-sizing-controls button {
  min-height: 2.25rem;
  padding: 0.35rem 0.75rem;
}
@media (max-width: 700px) {
  .authorization-approvals-portal .authorization-approvals-sizing-controls {
    justify-content: flex-start;
    gap: 0.375rem;
  }
  .authorization-approvals-portal .authorization-approvals-sizing-controls span {
    flex-basis: 100%;
  }
  .authorization-approvals-portal .authorization-approvals-sizing-controls button {
    min-height: 44px;
    flex: 1 1 auto;
  }
}

.organizational-workspace-grid { display:grid; grid-template-columns:repeat(12,minmax(0,1fr)); gap:16px; width:100%; min-width:0; }
.organizational-workspace-card { grid-column:span 3; min-width:0; padding:16px; border:1px solid var(--irpa-readable-border,#cbd9d2); border-radius:12px; background:var(--irpa-readable-surface,#fff); }
.organizational-workspace-card h3 { margin:0 0 8px; overflow-wrap:anywhere; }
.organizational-workspace-card p,.organizational-workspace-card li { overflow-wrap:anywhere; }
.organizational-workspace-card ul { margin:8px 0 0; padding-left:18px; }
.workspace-layout-note { margin:14px 0 0; font-size:13px; color:var(--irpa-readable-muted,#526579); }
@media (max-width:1100px) { .organizational-workspace-grid { grid-template-columns:repeat(8,minmax(0,1fr)); } .organizational-workspace-card { grid-column:span 4; } }
@media (max-width:700px) { .organizational-workspace-grid { grid-template-columns:repeat(4,minmax(0,1fr)); } .organizational-workspace-card { grid-column:1/-1; } }
`;
export default function AuthorizationApprovals({profile,employee,isAdmin=false,financePortalAccess=false}){const[doc,setDoc]=useState(null);const[paneWidth,setPaneWidth]=useState(100);const collapsePane=()=>setPaneWidth(60);const expandPane=()=>setPaneWidth(100);return <main className="authorization-approvals-portal" aria-label="Authorization & Approvals portal pane" data-testid="authorization-approvals-pane" style={{width:`${paneWidth}%`}}><style>{PORTAL_LAYOUT_CSS}</style><div className="authorization-approvals-sizing-controls" role="group" aria-label="Portal pane sizing"><span>Pane width: {paneWidth}%</span><button type="button" onClick={collapsePane} disabled={paneWidth<=76} aria-label="Collapse portal pane">Collapse</button><button type="button" onClick={expandPane} disabled={paneWidth>=100} aria-label="Expand portal pane">Expand</button><button type="button" onClick={()=>setPaneWidth(100)} disabled={paneWidth===100} aria-label="Reset portal pane width">Reset</button></div><section className="panel organizational-application-directory" aria-label="Organizational applications using central authorization"><div className="panel-header"><div><span className="eyebrow">CENTRAL ORGANISATIONAL REQUEST CHANNEL</span><h2>Organisational application workspaces</h2><p className="panel-description">Requests and approvals for these operational areas are governed through this portal. The source applications retain their operational records and execution functions; the authorization decision and audit trail are centralised here. Employee personal applications remain separate: {STAFF_SELF_SERVICE_EXCLUSIONS.join("; ")}.</p></div></div><div className="organizational-workspace-grid">{ORGANIZATIONAL_APPLICATIONS.map(item=><article className="organizational-workspace-card" key={item.id}><h3>{item.label}</h3><p>{item.modules.join(" · ")}</p><ul>{item.categories.map(category=><li key={category}>{category}</li>)}</ul></article>)}</div><p className="workspace-layout-note">Workspace layout standard: fluid 12 / 8 / 4-column responsive grid; minimum card width {ORGANIZATIONAL_WORKSPACE_LAYOUT.minCardWidthPx}px; content width capped at {ORGANIZATIONAL_WORKSPACE_LAYOUT.maxContentWidthPx}px; {ORGANIZATIONAL_WORKSPACE_LAYOUT.minimumControlHeightPx}px minimum control height; tables may scroll within their own region without widening the page.</p></section><ApprovalPortalDashboard/><FinancePortfolio profile={profile} employee={employee} isAdmin={isAdmin} view="approvals"/><ProcurementPortal profile={profile} view="approvals"/><ControlledDocumentUpload purpose="Authorization Supporting Document" onUploaded={setDoc}/>{doc&&<div className="success-message action-feedback">Supporting document ready and linked to the next authorization request: <strong>{doc.reference||doc.title}</strong>. Signature routing is available only after an authorization record reaches the appropriate approved state.</div>}<AuthorizationWorkflow supportingDocument={doc}/></main>}
