import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");

test("portal navigation scrolls to the rendered active portal content, not the shared header", () => {
  assert.ok(source.includes('const workspace=document.querySelector("#root .app-shell .main-area > .content-area [data-active-portal-content]");'));
  assert.ok(source.includes('workspace.scrollIntoView({block:"start",behavior:"auto"});'));
  assert.ok(source.includes('data-active-portal-content={active}'));
  assert.ok(source.includes('data-active-portal-content="Dashboard"'));
});

test("navigation focus work is cancelled when the active portal changes or the shell unmounts", () => {
  assert.ok(source.includes("window.cancelAnimationFrame(firstFrame)"));
  assert.ok(source.includes("window.cancelAnimationFrame(secondFrame)"));
});

test("destination navigation keeps existing access-gate routing and entry-intent handling", () => {
  assert.ok(source.includes('const requestDataGate=target=>{if(!target)return;setGateBypassPortal("");setActive(target)}'));
  assert.ok(source.includes('const navigateWithoutDataGate=target=>{if(!target)return;setGateBypassPortal(target);setActive(target)}'));
  assert.ok(source.includes("const handlePortalDataEntryIntent="));
  assert.ok(!source.includes("window.scrollTo(0,0)"));
});


test("sidebar portal entries are alphabetically re-sorted at render time within each existing group", () => {
  assert.ok(source.includes("sortNavigationItems(items.filter(x=>!PORTAL_CHILDREN_SET.has(x))).map(x=>"));
  assert.ok(source.includes("function sortNavigationItems(items)"));
  assert.ok(source.includes("labelA.localeCompare(labelB,\"en\",{sensitivity:\"base\",numeric:true})"));
});

test("mobile portal navigation derives from the current authorized module registry and registered parent portals", () => {
  assert.ok(source.includes("[...modules,...PORTAL_ROLLER_GROUPS.map(([parent])=>parent)]"));
  assert.ok(source.includes("filter(target=>!PORTAL_CHILDREN_SET.has(target))"));
  assert.ok(source.includes("const portalItems=sortNavigationItems("));
  assert.ok(source.includes("const children=sortNavigationItems((PORTAL_CHILDREN[target]||[]).filter(child=>modules.includes(child)))"));
});

test("alphabetical navigation changes do not alter the registered sub-portal boundary or access-gate handlers", () => {
  assert.ok(source.includes("const PORTAL_CHILDREN_SET=new Set(Object.values(PORTAL_CHILDREN).flat())"));
  assert.ok(source.includes("onClick={()=>requestDataGate(x)}"));
  assert.ok(source.includes("onClick={()=>go(child)}"));
  assert.ok(source.includes("const navigateWithoutDataGate=target=>{if(!target)return;setGateBypassPortal(target);setActive(target)}"));
});

const entry = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const navigationCss = readFileSync(new URL("../src/styles/page-back-next-navigation.css", import.meta.url), "utf8");
const mobileEnhancementCss = readFileSync(new URL("../src/styles/mobile-app-enhancement.css", import.meta.url), "utf8");

test("Back/Next freeze rules are in the stylesheet imported by the production entry point", () => {
  assert.ok(entry.includes('import "./styles/page-back-next-navigation.css";'));
  assert.ok(navigationCss.includes("html body #root .app-shell .main-area > .page-back-next-navigation.page-back-next-navigation {"), "sticky override must outrank legacy relative-position rules without changing shared imports");
  assert.match(navigationCss, /\.main-area\s*>\s*\.desktop-webapp-navigation-roller\s*\{[\s\S]*?position:\s*sticky\s*!important/);
  assert.match(navigationCss, /\.main-area\s*>\s*\.page-back-next-navigation\s*\{[\s\S]*?position:\s*sticky\s*!important/);
  assert.match(navigationCss, /\.page-back-next-navigation\s*\{[\s\S]*?top:\s*var\(--irpa-portal-navigation-height,\s*0px\)\s*!important/);
});


test("Back/Next sticky offset follows the measured portal-label panel height", () => {
  assert.ok(source.includes("function PortalNavigationFreeze(){useEffect("));
  assert.ok(source.includes("new ResizeObserver(update)"));
  assert.ok(source.includes('main.style.setProperty("--irpa-portal-navigation-height"'));
  assert.ok(source.includes("<PortalNavigationFreeze/>"));
  assert.match(navigationCss, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.page-back-next-navigation\s*\{[\s\S]*?grid-template-columns:\s*minmax/);
});

test("mobile portal label is visible and Back/Next uses the same measured sticky stack", () => {
  assert.match(navigationCss, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.desktop-webapp-navigation-roller\s*\{[\s\S]*?display:\s*grid\s*!important/);
  assert.match(navigationCss, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.page-back-next-navigation\s*\{[\s\S]*?grid-template-columns:\s*minmax/);
});


test("mobile horizontal containment does not create a competing scroll container for sticky navigation", () => {
  assert.match(mobileEnhancementCss, /html,\s*body,\s*#root\s*\{[^}]*overflow-x:\s*clip\s*;/);
  assert.doesNotMatch(mobileEnhancementCss, /html,\s*body,\s*#root\s*\{[^}]*overflow-x:\s*hidden\s*;/);
});


const riskWorkspaceSource = readFileSync(new URL("../src/pages/GovernanceWorkspaces.jsx", import.meta.url), "utf8");

test("Risk Register analysis remains in Internal Oversight with shared workflow outlets", () => {
  const navDefinition = source.match(/const NAV=\{([\s\S]*?)\};const PORTAL_CHILDREN/);
  assert.ok(navDefinition, "navigation group registry must be discoverable");
  assert.doesNotMatch(navDefinition[1], /"Risk Register"/, "Risk Register is departmental/oversight navigation, not general Governance navigation");
  assert.ok(source.includes('"Internal Oversight":["Risk Register","Reports","Audit Trail","Decisions","Actions"]'));
  assert.ok(riskWorkspaceSource.includes('"Risk Register":{collection:"risks"'));
  assert.ok(riskWorkspaceSource.includes("riskAnalysis=useMemo"));
  for (const outlet of ['["Reports"','["Decisions"','["Actions"','["Documents"','["Audit Trail"']) assert.ok(riskWorkspaceSource.includes(outlet), `missing risk outlet: ${outlet}`);
});

test("ED and DIO receive Finance navigation and explicit read-only presentation", () => {
  assert.ok(source.includes('if(["Executive Director","Director Internal Oversight","Internal Oversight Director"].includes(selected))m.push("Finance Portfolio")'));
  assert.ok(source.includes('readOnlyAccess={["Executive Director","Director Internal Oversight","Internal Oversight Director"].includes(selectedAuthority)}'));
  assert.ok(source.includes('financePortalAccess=sessionAdministrator||isFinancePortalMember(authorityProfile,authorityEmployee)||financeInitiatorPortalAccess||["Director Internal Oversight","Internal Oversight Director"].includes(selectedAuthority)'));
});

const financeInterlinks = readFileSync(new URL("../src/pages/FinancePortfolio.jsx", import.meta.url), "utf8");
const procurementInterlinks = readFileSync(new URL("../src/pages/ProcurementPortal.jsx", import.meta.url), "utf8");
const memberInterlinks = readFileSync(new URL("../src/pages/Employees.jsx", import.meta.url), "utf8");
const profileInterlinks = readFileSync(new URL("../src/pages/AdministrativeProfiles.jsx", import.meta.url), "utf8");

test("Finance, Procurement, Members and Administrative Profiles expose complementary portal-local interlinks", () => {
  for (const [source, requiredTargets] of [
    [financeInterlinks, ["Procurement","Members & Personnel","Administrative Profiles & Archives"]],
    [procurementInterlinks, ["Finance Portfolio","Members & Personnel","Administrative Profiles & Archives"]],
    [memberInterlinks, ["Finance Portfolio","Procurement","Administrative Profiles & Archives"]],
    [profileInterlinks, ["Finance Portfolio","Procurement","Members & Personnel"]]
  ]) {
    const targetMatch = source.match(/const targets=(\\[[^\\n]+\\]);/);
    assert.ok(targetMatch, "connected portal target registry must be declared");
    const targets = JSON.parse(targetMatch[1]);
    for (const target of requiredTargets) assert.ok(targets.includes(target), `missing portal-local cross-link: ${target}`);
    assert.ok(source.includes('new CustomEvent("irpa:navigate",{detail:{module:target}})'), "links must use the application navigation event");
    assert.ok(source.includes("current authenticated module registry"), "navigation must remain subject to the application shell access gate");
  }
  for (const source of [financeInterlinks, procurementInterlinks]) {
    assert.ok(source.includes('"Authorization & Approvals"'), "Finance and Procurement must retain central authorization access");
    assert.ok(source.includes('navigateWorkflow(target,{sourcePortal:'), "central authorization links must retain source-portal context");
  }
});

test("portal interlinks do not modify the Board Members-owned shared navigation component", () => {
  const shared = readFileSync(new URL("../src/components/ModuleInterlinkBar.jsx", import.meta.url), "utf8");
  assert.ok(shared.includes('const finance=admin||["Executive Director","Finance Personnel","Finance Manager","Accountant","Finance Officer"].includes(role);'));
  assert.ok(!shared.includes('["Finance Portal","Finance Portfolio"]'));
});
