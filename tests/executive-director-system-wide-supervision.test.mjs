import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");

test("Executive Director receives a dedicated system-wide supervisory portal",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/OVERSIGHT:\["Executive Director Oversight"\]/);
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

test("ED supervisory effect is declared after active portal state to prevent startup TDZ",async()=>{
 const app=await read("src/App.jsx");
 assert.ok(app.indexOf("const[active,setActive]=useState(")<app.indexOf("useEffect(()=>{if(supervisionViewTarget&&active!==supervisionViewTarget"));
});

test("Executive Director keeps direct access to all portal destinations alongside the oversight catalogue",async()=>{
 const app=await read("src/App.jsx");
 assert.match(app,/const navigationModules=modules;/);
 assert.match(app,/selectedAuthority==="Executive Director"\?\[\.\.\.ED_SUPERVISORY_MODULES\]:\[\]/);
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
