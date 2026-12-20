import { useEffect } from "react";

const PANE_SELECTOR = ".panel, .module-panel, .welcome-panel, section[aria-labelledby], section[aria-label]";
const SKIP_SELECTOR = [
  "button",
  "input",
  "select",
  "textarea",
  "a",
  '[role="button"]',
  '[role="alert"]',
  "[aria-live]",
  "[data-irpa-no-collapse]",
  ".workflow-stage",
  ".stat-card",
  ".identity-card",
  ".record-details",
  ".table-wrapper",
  ".pdf-designer",
  ".signature-canvas",
  ".signature-pad",
  ".irpa-no-collapse-pane",
].join(",");

const COLLAPSED_CLASS = "irpa-workspace-pane-collapsed";
const BAR_CLASS = "irpa-workspace-pane-collapse-bar";
const TITLE_CLASS = "irpa-workspace-pane-collapse-title";
const TOGGLE_CLASS = "irpa-workspace-pane-collapse-toggle";

function getHeading(pane) {
  const labelledBy = (pane.getAttribute("aria-labelledby") || "")
    .split(/\s+/)
    .filter(Boolean);
  const labelledHeading = labelledBy
    .map((id) => document.getElementById(id))
    .find((element) => element && element.textContent?.trim());

  const directHeading =
    pane.querySelector(":scope > .panel-header h1, :scope > .panel-header h2, :scope > .panel-header h3, :scope > .panel-header h4, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > [role='heading']");

  const nestedHeading =
    [...pane.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading']")]
      .find((heading) => {
        const nearestPane = heading.parentElement?.closest(PANE_SELECTOR);
        return !nearestPane || nearestPane === pane;
      });

  const heading = labelledHeading || directHeading || nestedHeading;
  const source = heading ? heading.cloneNode(true) : null;
  source?.querySelectorAll("button, svg, [aria-hidden='true']").forEach((node) => node.remove());

  const text = (source?.textContent || pane.getAttribute("aria-label") || "")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) return null;

  const level = heading?.getAttribute("aria-level")
    || (/^H([1-6])$/.exec(heading?.tagName || "") || [])[1]
    || "2";

  return { text, level };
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

    pane.insertBefore(bar, pane.firstChild);
  }

  const title = bar.querySelector("." + TITLE_CLASS);
  if (title && title.textContent !== heading.text) {
    title.textContent = heading.text;
    title.setAttribute("aria-level", heading.level);
  }

  const button = bar.querySelector("[data-irpa-pane-collapse-toggle]");
  if (button) {
    const collapsed = pane.classList.contains(COLLAPSED_CLASS);
    button.textContent = collapsed ? "EXPAND" : "COLLAPSE";
    button.setAttribute("aria-expanded", String(!collapsed));
    button.setAttribute("aria-label", (collapsed ? "Expand " : "Collapse ") + heading.text);
  }
}

/**
 * Adds independent, presentation-only collapse controls to common portal panes.
 * Existing portal content, workflows, permissions and data are not changed.
 */
export default function WorkspacePaneCollapseControls() {
  useEffect(() => {
    const appRoot = document.querySelector("#root");
    if (!appRoot) return undefined;

    let paneSequence = 0;
    const nextId = () => "irpa-workspace-pane-" + (++paneSequence);

    const scan = () => {
      appRoot.querySelectorAll("[data-active-portal-content]").forEach((workspace) => {
        workspace.querySelectorAll(PANE_SELECTOR).forEach((pane) => {
          ensurePaneControl(pane, nextId);
        });
      });
    };

    const handleClick = (event) => {
      const toggle = event.target.closest("[data-irpa-pane-collapse-toggle]");
      if (!toggle || !appRoot.contains(toggle)) return;
      const pane = toggle.closest('[data-irpa-pane-enhanced="true"]');
      if (!pane) return;

      event.preventDefault();
      event.stopPropagation();

      const collapsed = !pane.classList.contains(COLLAPSED_CLASS);
      pane.classList.toggle(COLLAPSED_CLASS, collapsed);
      toggle.textContent = collapsed ? "EXPAND" : "COLLAPSE";
      toggle.setAttribute("aria-expanded", String(!collapsed));
      const title = pane.querySelector(":scope > ." + BAR_CLASS + " ." + TITLE_CLASS)?.textContent?.trim();
      toggle.setAttribute("aria-label", (collapsed ? "Expand " : "Collapse ") + (title || "workspace pane"));
    };

    scan();
    appRoot.addEventListener("click", handleClick);
    const observer = new MutationObserver(scan);
    observer.observe(appRoot, { childList: true, characterData: true, subtree: true });

    return () => {
      observer.disconnect();
      appRoot.removeEventListener("click", handleClick);
    };
  }, []);

  return null;
}
