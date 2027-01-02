import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");

test("Executive Director receives a dedicated system-wide supervisory portal",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/OVERSIGHT:\["Executive Director Oversight","Board Secretary Oversight"\]/);
 assert.match(app,/roles\.includes\("Executive Director"\)\)m\.push\(\.\.\.EXECUTIVE_DIRECTOR_MODULES,"Reports","Executive Director Oversight"\)/);
 assert.match(app,/function ExecutiveDirectorOversightPortal\(\{onOpen,registeredPortals=\[\]\}\)/);
 assert.match(app,/function activeDepartmentPortalNames\(portals=\[\]\)/);
 assert.match(app,/activeDepartmentPortalNames\(registeredPortals\)\.map\(module=>/);
 assert.match(app,/const ED_SUPERVISORY_MODULES=new Set\(ED_SUPERVISORY_GROUPS\.flatMap/);
});

test("supervisory catalogue spans governance, finance, assurance, funding, IT and administrative profiles",async()=>{
 const app=await read("src/App.jsx");
 for(const fragment of [
  "modules:[...NAV.GOVERNANCE",
  "modules:[...NAV.FINANCE]",
  "modules:[...NAV.EVIDENCE,...NAV.FIELD]",
  "modules:[...NAV.FUNDING,...NAV.COMMUNICATIONS]",
  "modules:[...NAV.IT]",
  'modules:["Administrative Profiles & Archives"]'
 ]) assert.ok(app.includes(fragment),fragment);
 for(const portal of ["Board Members Registration","Finance Portfolio","Procurement","Audit Trail","GIS Mapping","IT Operations"])
  assert.ok(app.includes('"'+portal+'"'),portal);
});

test("Executive Director keeps direct navigation to Finance and other authorised portals alongside the oversight catalogue",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/const navigationModules=modules;/);
 assert.match(app,/const FINANCE_ROLES=\[[^\]]*"Executive Director"[^\]]*\]/);
 assert.match(app,/const financePortalAccess=sessionAdministrator\|\|isFinancePortalMember\(authorityProfile,authorityEmployee\)\|\|financeInitiatorPortalAccess/);
});

test("opening a portal from the oversight catalogue is read-only and can return to the oversight register",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/const openSupervisedPortal=target=>/);
 assert.match(app,/inert=\{supervisionViewTarget\?"":undefined\}/);
 assert.match(app,/EXECUTIVE DIRECTOR SUPERVISORY VIEW · READ ONLY/);
 assert.match(app,/Return to Executive Director Oversight/);
 assert.match(app,/!supervisionViewTarget&&<OrganisationalRelationshipSupport/);
 assert.match(app,/!supervisionViewTarget&&<DocumentRetrievalAccessPoint/);
});

test("Board Members Portal continues to identify the Board Secretary as its designated portal supervisor",async()=>{
 const page=await read("src/pages/BoardMembers.jsx");
 assert.match(page,/BoardSecretarySupervisionLink records=\{records\}/);
 assert.doesNotMatch(page,/ExecutiveDirectorSupervisionLink/);
});

test("IT operational duties remain separate during ED supervisory inspection",async()=>{
 const page=await read("src/pages/ITOperationsPortal.jsx");
 assert.match(page,/supervisoryView=false/);
 assert.match(page,/IT operational duties remain with the designated IT capacity/);
 assert.match(page,/Read-only supervisory inspection/);
});

test("authenticated workspace startup effects are declared after active portal state to prevent temporal-dead-zone crashes",async()=>{
 const app=await read("src/App.jsx");
 const activeState=app.indexOf("const[active,setActive]=useState(");
 const authorityPersistence=app.indexOf("useEffect(()=>{if(sessionAdministrator||!selectedAuthority)return;");
 const supervisoryCleanup=app.indexOf("useEffect(()=>{if(supervisionViewTarget&&active!==supervisionViewTarget");
 assert.ok(activeState>=0,"active portal state must be declared");
 assert.ok(authorityPersistence>activeState,"authority persistence effect must follow active portal state");
 assert.ok(supervisoryCleanup>activeState,"supervisory cleanup effect must follow active portal state");
});

test("supervisory portal buttons use clear open actions while retaining read-only boundaries",async()=>{
 const app=await read("src/App.jsx");
 assert.ok(app.includes("<span>OPEN PORTAL</span>"));
 assert.ok(app.includes("<span>OPEN DEPARTMENT PORTAL</span>"));
 assert.ok(app.includes("Read-only supervisory view. Operational actions remain with the responsible office."));
 assert.ok(app.includes("Read-only supervisory view. Operational actions remain with the responsible department."));
 assert.ok(!app.includes("<span>READ-ONLY SUPERVISION</span>"));
 assert.ok(!app.includes("Open this portal for supervisory inspection."));
});


test("supervisory portal cards keep portal names above compact descriptions and action wording",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/className="dashboard-grid ed-supervisory-portal-grid"/);
 assert.match(app,/<strong>\{displayModuleName\(module\)\}<\/strong><small>Read-only supervisory view\. Operational actions remain with the responsible office\.<\/small><span>OPEN PORTAL<\/span>/);
 assert.match(app,/<strong>\{displayModuleName\(module\)\}<\/strong><small>Read-only supervisory view\. Operational actions remain with the responsible department\.<\/small><span>OPEN DEPARTMENT PORTAL<\/span>/);
 const styles=await read("src/styles/portal-readability-standard.css");
 assert.match(styles,/\.ed-supervisory-portal-grid[\s\S]*grid-template-columns: repeat\(auto-fit/);
 assert.match(styles,/button\.ed-supervisory-portal-card[\s\S]*min-height: 98px/);
 assert.match(styles,/button\.ed-supervisory-portal-card:hover/);
});

test("Board Secretary receives a dedicated governance oversight portal without Executive Director management expansion",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/"Board Secretary Oversight":"Board Secretary Oversight Portal"/);
 assert.match(app,/BOARD_SECRETARY_AUTHORITY_ROLES=\["Board Secretary","Secretary to the Board"\]/);
 assert.match(app,/if\(BOARD_SECRETARY_AUTHORITY_ROLES\.includes\(selected\)\)m\.push\("Board Secretary Oversight"\)/);
 assert.match(app,/function BoardSecretaryOversightPortal\(\{onOpen\}\)/);
 assert.match(app,/active==="Board Secretary Oversight"&&BOARD_SECRETARY_AUTHORITY_ROLES\.includes\(selectedAuthority\)/);
 assert.match(app,/const boardSecretarySupervisoryTargets=BOARD_SECRETARY_SUPERVISORY_MODULES/);
 assert.match(app,/selectedAuthority==="Executive Director"\?edSupervisoryTargets:BOARD_SECRETARY_AUTHORITY_ROLES\.includes\(selectedAuthority\)\?boardSecretarySupervisoryTargets:null/);
});
test("Board Secretary oversight catalogue is limited to Board governance, membership and secretariat records",async()=>{
 const app=await read("src/App.jsx");
 const start=app.indexOf("const BOARD_SECRETARY_SUPERVISORY_GROUPS=Object.freeze([");
 const end=app.indexOf("const BOARD_SECRETARY_SUPERVISORY_MODULES",start);
 assert.ok(start>=0&&end>start,"Board Secretary catalogue must be defined");
 const groups=app.slice(start,end);
 for(const module of ["Meetings","Meeting Room","Participants","Resolutions","Voting","Actions","Decisions","Documents","Board Members Registration","Administrative Profiles & Archives","Policies and Strategic Plans"])
  assert.ok(groups.includes('"'+module+'"'),module);
 for(const excluded of ["Finance Portfolio","Procurement","Employee Payments","IT Operations","GIS Mapping","Signature Platform","Add Administrator","Settings","Executive Director Oversight"])
  assert.ok(!groups.includes('"'+excluded+'"'),excluded);
 assert.match(app,/Formal decisions remain with the Board acting collectively/);
 assert.match(app,/meeting controls remain appointment-specific/);
 assert.match(app,/Minutes and meeting-document actions remain limited to the Board Secretary's recorded appointment for each meeting/);
});
test("Board Secretary inspection routes are role-bound and read-only; Executive Director inspection remains separately authority-bound",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/setSupervisionViewAuthority\(selectedAuthority\);setSupervisionViewTarget\(target\)/);
 assert.match(app,/inert=\{supervisionViewTarget\?"":undefined\}/);
 assert.match(app,/supervisionViewAuthority==="Board Secretary"\?"BOARD SECRETARY SUPERVISORY VIEW · READ ONLY":"EXECUTIVE DIRECTOR SUPERVISORY VIEW · READ ONLY"/);
 assert.match(app,/Return to \{supervisionViewAuthority==="Board Secretary"\?"Board Secretary":"Executive Director"} Oversight/);
 assert.match(app,/Read-only Board governance inspection/);
});


test("permanent ED system-owner session exposes system administration without impersonating Administrator",async()=>{
 const app=await read("src/App.jsx");
 const data=await read("src/firebase/data.js");
 assert.match(app,/getAccessAuthoritySession/);
 assert.match(app,/session\?\.authorityRole==="Executive Director"&&session\?\.authoritySystemOwner===true/);
 assert.match(app,/const systemOwnerAdministrator=selectedAuthority==="Executive Director"&&verifiedSystemOwner/);
 for(const module of ["Settings","Department and Archive Registry","Department Portal Builder","External Auditor Portal","Auditors & Special Invitees","Induction Applications"])
  assert.ok(app.includes('"'+module+'"'),module+" must be exposed to the ED system-owner workspace");
 assert.match(app,/active==="Settings"&&<Settings admin=\{sessionAdministrator\|\|systemOwnerAdministrator\}/);
 assert.match(app,/active==="Department Portal Builder"&&\(sessionAdministrator\|\|systemOwnerAdministrator\)/);
 assert.match(data,/session\?\.authoritySystemOwner/);
});

test("system-owner administration does not convert ED Finance supervision into Finance staff administration",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/FinancePortfolio profile=\{profile\} employee=\{employee\} isAdmin=\{sessionAdministrator\} readOnlyAccess=\{\["Executive Director","Director Internal Oversight","Internal Oversight Director"\]\.includes\(selectedAuthority\)\}/);
 assert.match(app,/const systemOwnerAdministrator=selectedAuthority==="Executive Director"&&verifiedSystemOwner/);
});
