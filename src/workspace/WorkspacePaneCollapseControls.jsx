import { useEffect } from "react";

const PANE_SELECTOR = ".panel, .module-panel, .welcome-panel, section[aria-labelledby], section[aria-label]";
const SKIP_SELECTOR = [
  "button", "input", "select", "textarea", "a",
  '[role="button"]', '[role="alert"]', '[role="status"]', "[aria-live]",
  "[data-irpa-no-collapse]", ".workflow-stage", ".stat-card", ".identity-card",
  ".record-details", ".table-wrapper", ".pdf-designer", ".signature-canvas",
  ".signature-pad", ".irpa-no-collapse-pane",
].join(",");

const COLLAPSED_CLASS = "irpa-workspace-pane-collapsed";
const BAR_CLASS = "irpa-workspace-pane-collapse-bar";
const TITLE_CLASS = "irpa-workspace-pane-collapse-title";
const TOGGLE_CLASS = "irpa-workspace-pane-collapse-toggle";
const paneOriginalInertState = new WeakMap();

function getHeading(pane) {
  const labelledBy = (pane.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
  const labelledHeading = labelledBy
    .map((id) => document.getElementById(id))
    .find((element) => element && element.textContent?.trim());
  const directHeading = pane.querySelector(
    ":scope > .panel-header h1, :scope > .panel-header h2, :scope > .panel-header h3, :scope > .panel-header h4, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > [role='heading']"
  );
  const nestedHeading = [...pane.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading']")]
    .find((heading) => {
      const nearestPane = heading.parentElement?.closest(PANE_SELECTOR);
      return !nearestPane || nearestPane === pane;
    });
  const heading = labelledHeading || directHeading || nestedHeading;
  const source = heading ? heading.cloneNode(true) : null;
  source?.querySelectorAll("button, svg, [aria-hidden='true']").forEach((node) => node.remove());
  const text = (source?.textContent || pane.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const level = heading?.getAttribute("aria-level")
    || (/^H([1-6])$/.exec(heading?.tagName || "") || [])[1]
    || "2";
  return { text, level };
}

function syncPaneInertState(pane, collapsed) {
  let original = paneOriginalInertState.get(pane);
  if (collapsed) {
    if (!original) {
      original = new Map();
      paneOriginalInertState.set(pane, original);
    }
    [...pane.children].forEach((child) => {
      if (child.classList.contains(BAR_CLASS)) return;
      if (!original.has(child)) {
        original.set(child, {
          inert: child.inert,
          ariaHidden: child.getAttribute("aria-hidden")
        });
      }
      child.inert = true;
      child.setAttribute("aria-hidden", "true");
    });
    return;
  }
  if (!original) return;
  original.forEach((previous, child) => {
    child.inert = previous.inert;
    if (previous.ariaHidden === null) child.removeAttribute("aria-hidden");
    else child.setAttribute("aria-hidden", previous.ariaHidden);
  });
  paneOriginalInertState.delete(pane);
}

function applyPaneToggleContrast(button, collapsed) {
  button.style.setProperty("background-color", collapsed ? "#ffffff" : "#155b3b", "important");
  button.style.setProperty("background-image", "none", "important");
  button.style.setProperty("color", collapsed ? "#123d2c" : "#ffffff", "important");
  button.style.setProperty("-webkit-text-fill-color", collapsed ? "#123d2c" : "#ffffff", "important");
}

function syncPaneControlState(pane, heading) {
  const bar = pane.querySelector(":scope > ." + BAR_CLASS);
  const title = bar?.querySelector("." + TITLE_CLASS);
  const button = bar?.querySelector("[data-irpa-pane-collapse-toggle]");
  if (!bar || !title || !button) return;
  const collapsed = pane.classList.contains(COLLAPSED_CLASS);
  title.textContent = heading.text;
  title.setAttribute("aria-level", heading.level);
  title.setAttribute("aria-hidden", String(!collapsed));
  button.textContent = collapsed ? "EXPAND" : "COLLAPSE";
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute("aria-label", (collapsed ? "Expand " : "Collapse ") + heading.text);
  applyPaneToggleContrast(button, collapsed);
  syncPaneInertState(pane, collapsed);
}

function ensurePaneControl(pane, nextId) {
  if (pane.matches(SKIP_SELECTOR) || pane.closest("[data-irpa-no-collapse]")) return;
  const heading = getHeading(pane);
  if (!heading) return;
  if (!pane.id) pane.id = nextId();
  pane.dataset.irpaPaneEnhanced = "true";

  let bar = pane.querySelector(":scope > ." + BAR_CLASS);
  if (!bar) {
    bar = document.createElement("div");
    bar.className = BAR_CLASS;
    const title = document.createElement("span");
    title.className = TITLE_CLASS;
    title.setAttribute("role", "heading");
    bar.appendChild(title);
    const button = document.createElement("button");
    button.type = "button";
    button.className = TOGGLE_CLASS;
    button.dataset.irpaPaneCollapseToggle = "true";
    button.setAttribute("aria-controls", pane.id);
    bar.appendChild(button);
    pane.classList.add(COLLAPSED_CLASS);
    pane.classList.add(COLLAPSED_CLASS);
    pane.insertBefore(bar, pane.firstChild);
  }
  syncPaneControlState(pane, heading);
}

export default function WorkspacePaneCollapseControls() {
  useEffect(() => {
    const appRoot = document.querySelector("#root");
    if (!appRoot) return undefined;

    let paneSequence = 0;
    let scanFrame = 0;
    const pendingPanes = new Set();
    const nextId = () => "irpa-workspace-pane-" + (++paneSequence);

    const addPaneAndDescendants = (element) => {
      if (!(element instanceof Element)) return;
      const workspace = element.closest("[data-active-portal-content]");
      if (!workspace) return;
      if (element.matches(PANE_SELECTOR)) pendingPanes.add(element);
      const ancestorPane = element.parentElement?.closest(PANE_SELECTOR);
      if (ancestorPane && workspace.contains(ancestorPane)) pendingPanes.add(ancestorPane);
      element.querySelectorAll(PANE_SELECTOR).forEach((pane) => pendingPanes.add(pane));
    };

    const flushPendingPanes = () => {
      scanFrame = 0;
      const batch = [...pendingPanes];
      pendingPanes.clear();
      batch.forEach((pane) => {
        if (pane.isConnected && pane.closest("[data-active-portal-content]")) ensurePaneControl(pane, nextId);
      });
    };

    const scheduleScan = () => {
      if (scanFrame || !pendingPanes.size) return;
      scanFrame = window.requestAnimationFrame(flushPendingPanes);
    };

    const initialScan = () => {
      appRoot.querySelectorAll("[data-active-portal-content]").forEach((workspace) => {
        workspace.querySelectorAll(PANE_SELECTOR).forEach((pane) => pendingPanes.add(pane));
      });
      flushPendingPanes();
    };

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
        if (target?.closest("." + BAR_CLASS)) continue;
        if (!target?.closest("[data-active-portal-content]")) continue;
        addPaneAndDescendants(target);
        mutation.addedNodes.forEach(addPaneAndDescendants);
      }
      scheduleScan();
    });

    const handleClick = (event) => {
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      const toggle = target?.closest("[data-irpa-pane-collapse-toggle]");
      if (!toggle || !appRoot.contains(toggle)) return;
      const pane = toggle.closest('[data-irpa-pane-enhanced="true"]');
      if (!pane) return;

      event.preventDefault();
      event.stopPropagation();

      const collapsed = !pane.classList.contains(COLLAPSED_CLASS);
      pane.classList.toggle(COLLAPSED_CLASS, collapsed);
      const title = pane.querySelector(":scope > ." + BAR_CLASS + " ." + TITLE_CLASS)?.textContent?.trim()
        || "workspace pane";
      toggle.textContent = collapsed ? "EXPAND" : "COLLAPSE";
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.setAttribute("aria-label", (collapsed ? "Expand " : "Collapse ") + title);
      applyPaneToggleContrast(toggle, collapsed);
      pane.querySelector(":scope > ." + BAR_CLASS + " ." + TITLE_CLASS)
        ?.setAttribute("aria-hidden", String(!collapsed));
      syncPaneInertState(pane, collapsed);
    };

    initialScan();
    appRoot.addEventListener("click", handleClick);
    observer.observe(appRoot, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      appRoot.removeEventListener("click", handleClick);
      if (scanFrame) window.cancelAnimationFrame(scanFrame);
      pendingPanes.clear();
    };
  }, []);

  return null;
}
