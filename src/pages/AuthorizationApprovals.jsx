import React,{useState}from"react";
import AuthorizationWorkflow from"./AuthorizationWorkflow";
import ApprovalPortalDashboard from"./ApprovalPortalDashboard";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import FinancePortfolio from"./FinancePortfolio";
import ProcurementPortal from"./ProcurementPortal";
const PORTAL_LAYOUT_CSS = `/* Authorization & Approvals: contain every panel and wide data surface within the available viewport. */
.authorization-approvals-portal {
  display: block;
  width: 100%;
  max-width: 100%;
  min-width: 0;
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
  .authorization-approvals-portal {
    width: 100% !important;
  }
  .authorization-approvals-portal .authorization-approvals-sizing-controls {
    display: none;
  }
}
`;
export default function AuthorizationApprovals({profile,employee,isAdmin=false,financePortalAccess=false}){const[doc,setDoc]=useState(null);const[paneWidth,setPaneWidth]=useState(100);const shrinkPane=()=>setPaneWidth(width=>Math.max(76,width-12));const expandPane=()=>setPaneWidth(width=>Math.min(100,width+12));return <main className="authorization-approvals-portal" aria-label="Authorization & Approvals portal pane" data-testid="authorization-approvals-pane" style={{width:`${paneWidth}%`}}><style>{PORTAL_LAYOUT_CSS}</style><div className="authorization-approvals-sizing-controls" role="group" aria-label="Portal pane sizing"><span>Pane width: {paneWidth}%</span><button type="button" onClick={shrinkPane} disabled={paneWidth<=76} aria-label="Shrink portal pane">− Shrink</button><button type="button" onClick={expandPane} disabled={paneWidth>=100} aria-label="Expand portal pane">+ Expand</button><button type="button" onClick={()=>setPaneWidth(100)} disabled={paneWidth===100} aria-label="Reset portal pane width">Reset</button></div><ApprovalPortalDashboard/>{financePortalAccess&&<FinancePortfolio profile={profile} employee={employee} isAdmin={isAdmin} view="approvals"/>}<ProcurementPortal profile={profile} view="approvals"/><ControlledDocumentUpload purpose="Authorization Supporting Document" onUploaded={setDoc}/>{doc&&<div className="success-message action-feedback">Supporting document ready and linked to the next authorization request: <strong>{doc.reference||doc.title}</strong>. Signature routing is available only after an authorization record reaches the appropriate approved state.</div>}<AuthorizationWorkflow supportingDocument={doc}/></main>}
