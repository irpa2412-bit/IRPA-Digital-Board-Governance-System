import React,{useState}from"react";
import AuthorizationWorkflow from"./AuthorizationWorkflow";
import ApprovalPortalDashboard from"./ApprovalPortalDashboard";
import ControlledDocumentUpload from"../components/ControlledDocumentUpload";
import FinancePortfolio from"./FinancePortfolio";
import ProcurementPortal from"./ProcurementPortal";
import "../styles/authorization-approvals.css";
export default function AuthorizationApprovals({profile,employee,isAdmin=false,financePortalAccess=false}){const[doc,setDoc]=useState(null);return <main className="authorization-approvals-portal"><ApprovalPortalDashboard/>{financePortalAccess&&<FinancePortfolio profile={profile} employee={employee} isAdmin={isAdmin} view="approvals"/>}<ProcurementPortal profile={profile} view="approvals"/><ControlledDocumentUpload purpose="Authorization Supporting Document" onUploaded={setDoc}/>{doc&&<div className="success-message action-feedback">Supporting document ready and linked to the next authorization request: <strong>{doc.reference||doc.title}</strong>. Signature routing is available only after an authorization record reaches the appropriate approved state.</div>}<AuthorizationWorkflow supportingDocument={doc}/></main>}
