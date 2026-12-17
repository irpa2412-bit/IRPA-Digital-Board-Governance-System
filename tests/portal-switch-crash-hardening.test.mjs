import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("portal registry loads once per authenticated UID, not authority/admin changes", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /getDocs\(collection\(db,"portalDefinitions"\)\)[\s\S]*?\},\[user\?\.uid\]\)/);
  assert.doesNotMatch(app, /getDocs\(collection\(db,"portalDefinitions"\)\)[\s\S]*?\},\[user,\s*sessionAdministrator\]\)/);
});

test("portal outlet is protected by a recoverable error boundary", async () => {
  const app = await readFile(new URL("../src/App.jsx", import.meta.url), "utf8");
  assert.match(app, /class PortalOutletErrorBoundary extends React\.Component/);
  assert.match(app, /componentDidCatch\(error,info\)/);
  assert.match(app, /Back to Dashboard/);
  assert.match(app, /<PortalOutletErrorBoundary key=\{active\} portal=\{active\}/);
});

test("issuance portal data effects suppress stale updates after unmount", async () => {
  const [documents, procurement, finance] = await Promise.all([
    readFile(new URL("../src/pages/DocumentLifecycleModule.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/ProcurementPortal.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/FinancePortfolio.jsx", import.meta.url), "utf8")
  ]);
  assert.match(documents, /useEffect\(\(\)=>\{let active=true;const controller=new AbortController\(\);load\(\(\)=>active,controller\.signal\);return\(\)=>\{active=false;controller\.abort\(\)\}\},\[\]\)/);
  assert.match(procurement, /useEffect\(\(\)=>\{let active=true;load\(\(\)=>active\);return\(\)=>\{active=false\}\},\[[^\]]+\]\)/);
  assert.match(finance, /load\(\(\)=>active\)[\s\S]*?return\(\)=>\{active=false;/);
});

test("issuance portals expose loading and empty states for their registers and governance inbox", async () => {
  const [workspace, procurement, finance] = await Promise.all([
    readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/ProcurementPortal.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/FinancePortfolio.jsx", import.meta.url), "utf8")
  ]);
  assert.match(workspace, /Loading issued document register/);
  assert.match(workspace, /No issued IRPA documents are recorded yet/);
  assert.match(workspace, /Loading assigned document governance requests/);
  assert.match(workspace, /No document governance requests are currently assigned/);
  assert.match(procurement, /Loading procurement records/);
  assert.match(procurement, /No visible procurement requests are registered yet/);
  assert.match(finance, /Loading finance registers/);
  assert.match(finance, /No records in this register/);
});

test("authority-session requests are abortable and retry once after 401 or 403", async () => {
  const [app, data] = await Promise.all([
    readFile(new URL("../src/App.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/firebase/data.js", import.meta.url), "utf8")
  ]);
  assert.match(app, /authoritySessionController=React\.useRef\(null\)/);
  assert.match(app, /useEffect\(\(\)=>\(\)=>authoritySessionController\.current\?\.abort\(\),\[\]\)/);
  assert.match(data, /signal\s*\n\s*\}\);/);
  assert.match(data, /if\(\(response\.status===401\|\|response\.status===403\)&&!tokenRefreshed\)await refreshTokenAndRetry\(\)/);
  assert.match(app, /portal="Actual Institutional Records"/);
});

test("document Gateway reads accept AbortSignals and retrieval aborts on unmount", async () => {
  const [client, workspace, retrieval, module] = await Promise.all([
    readFile(new URL("../src/firebase/documentLifecycle.js", import.meta.url), "utf8"),
    readFile(new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/DocumentRetrievalAccessPoint.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/DocumentLifecycleModule.jsx", import.meta.url), "utf8")
  ]);
  assert.match(client, /async function post\(path,payload=\{\},options=\{\}\)/);
  assert.match(client, /signal:options\.signal/);
  assert.match(client, /response\.status===401\|\|response\.status===403/);
  assert.match(client, /getIdToken\(user,true\)/);
  assert.match(client, /getDocumentIssuanceModuleStatus\(\{signal,force=false\}=\{\}\)/);
  assert.match(workspace, /getDocumentIssuanceModuleStatus\(\{signal:controller\.signal\}\)/);
  assert.match(workspace, /listIssuedIrpaDocumentRegister\(\{signal:controller\.signal\}\)/);
  assert.match(workspace, /listDocumentAuthorisationTasks\(\{signal:controller\.signal\}\)/);
  assert.match(retrieval, /requestController\.current\?\.abort\(\)/);
  assert.match(retrieval, /useEffect\(\(\)=>\(\)=>requestController\.current\?\.abort\(\),\[\]\)/);
  assert.match(module, /controller\.abort\(\)/);
});


test("actual-records access status requests abort on gate close and retry once after 401 or 403", async () => {
  const [gate, control] = await Promise.all([
    readFile(new URL("../src/FieldEntryDataGate.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/firebase/systemControl.js", import.meta.url), "utf8")
  ]);
  assert.match(gate, /const controller=new AbortController\(\)/);
  assert.match(gate, /getActualDataAccessStatus\(\{signal:controller\.signal\}\)/);
  assert.match(gate, /return\(\)=>\{current=false;controller\.abort\(\)\}/);
  assert.match(control, /async function actualDataGateway\(method, data = \{\}, \{ signal \} = \{\}\)/);
  assert.match(control, /signal/);
  assert.match(control, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(control, /getIdToken\(user, true\)/);
});

test("document lifecycle reads are cached per UID, authority and environment", async () => {
  const client = await readFile(new URL("../src/firebase/documentLifecycle.js", import.meta.url), "utf8");
  assert.match(client, /const documentReadCache=new Map\(\)/);
  assert.match(client, /function documentReadCacheKey\(name,suffix=""\)/);
  assert.match(client, /cachedDocumentRead\("governanceTasks"/);
  assert.match(client, /cachedDocumentRead\("documentRegister"/);
  assert.match(client, /cachedDocumentRead\("cashReceiptQueue"/);
  assert.match(client, /invalidateDocumentReadCache\("documentRegister"/);
  assert.match(client, /ttlMs:15000/);
});

test("root startup fallback cannot reload the application shell; portal outlet recovery is local and resets on portal change", async () => {
  const [main, app] = await Promise.all([
    readFile(new URL("../src/main.jsx", import.meta.url), "utf8"),
    readFile(new URL("../src/App.jsx", import.meta.url), "utf8")
  ]);
  assert.doesNotMatch(main, /handleReload|<button[^>]*>Reload Workspace<\/button>/);
  assert.match(main, /Return to Safe Login/);
  assert.match(app, /componentDidUpdate\(previous\)\{if\(previous\.portal!==this\.props\.portal&&this\.state\.hasError\)/);
  assert.match(app, /onClick=\{\(\)=>this\.setState\(\{hasError:false,error:null,details:null\}\)\}>Reload Workspace/);
  assert.match(app, /<PortalOutletErrorBoundary key=\{active\} portal=\{active\}/);
});
