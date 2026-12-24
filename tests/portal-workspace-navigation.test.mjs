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


const settingsSource = readFileSync(new URL("../src/pages/Settings.jsx", import.meta.url), "utf8");
const riskWorkspaceSource = readFileSync(new URL("../src/pages/GovernanceWorkspaces.jsx", import.meta.url), "utf8");

test("Windows, Android and iOS installation routes are retained in Administrator Settings without a fictitious native iOS package", () => {
  assert.ok(!source.includes('"Downloads":"Downloads Portal"'));
  assert.ok(!source.includes("function Downloads()"));
  assert.ok(!source.includes("function DownloadInstallPrompt"));
  assert.ok(settingsSource.includes("Application Installation"));
  assert.ok(settingsSource.includes("Download Windows installer (.exe)"));
  assert.ok(settingsSource.includes("Download Android APK"));
  assert.ok(settingsSource.includes("iPhone and iPad · iOS web app"));
  assert.ok(settingsSource.includes("https://irpa-digital-board-governance.web.app/"));
  assert.ok(settingsSource.includes("Add to Home Screen"));
  assert.ok(settingsSource.includes("No native iOS IPA is published."));
  assert.ok(settingsSource.includes("927c26dd712a13f409339ef063141af08ca89b8dd376dabfaddd6f202a80f8a8"));
  assert.ok(settingsSource.includes("0a24d9483cb37eaa2f9a442ec052868c0950e530d4201c91f91723304bac464a"));
  for (const retired of ["function installApplication()","function downloadDesktopShortcut()","Install / Add to PC","Download PC Shortcut (.url)","Download Source ZIP","/downloads/"]) {
    assert.ok(!settingsSource.includes(retired), `unexpected retired distribution function: ${retired}`);
  }
});

test("Risk Register analysis remains in Internal Oversight with shared workflow outlets", () => {
  assert.ok(source.includes('"Internal Oversight":["Risk Register","Reports","Audit Trail","Decisions","Actions"]'));
  assert.ok(riskWorkspaceSource.includes('"Risk Register":{collection:"risks"'));
  assert.ok(riskWorkspaceSource.includes("riskAnalysis=useMemo"));
  for (const outlet of ['["Reports"','["Decisions"','["Actions"','["Documents"','["Audit Trail"']) assert.ok(riskWorkspaceSource.includes(outlet), `missing risk outlet: ${outlet}`);
});

test("ED and DIO receive Finance navigation and explicit read-only presentation", () => {
  assert.ok(source.includes('if(["Executive Director","Director Internal Oversight","Internal Oversight Director"].includes(selected))m.push("Finance Portfolio")'));
  assert.ok(source.includes('readOnlyAccess={["Executive Director","Director Internal Oversight","Internal Oversight Director"].includes(selectedAuthority)}'));
});
