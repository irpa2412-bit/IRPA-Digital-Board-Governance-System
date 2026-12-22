import { expect } from "@playwright/test";

const PANE_SELECTOR = ".panel, .module-panel, .welcome-panel, section[aria-labelledby], section[aria-label]";
const SKIP_SELECTOR = [
  "button", "input", "select", "textarea", "a",
  '[role="button"]', '[role="alert"]', '[role="status"]', "[aria-live]",
  "[data-irpa-no-collapse]", ".workflow-stage", ".stat-card", ".identity-card",
  ".record-details", ".table-wrapper", ".pdf-designer", ".signature-canvas",
  ".signature-pad", ".irpa-no-collapse-pane",
].join(",");

/**
 * Open every reachable collapsed pane in the active portal.
 * Hidden nested controls are accepted only when an ancestor explicitly makes
 * them inert/aria-hidden or removes them from layout. A reachable control
 * without an enhanced pane identity is a hard failure, never a silent pass.
 */
export async function expandAllWorkspacePanes(page) {
  let expanded = 0;
  let idlePasses = 0;

  while (expanded < 200) {
    const state = await page.evaluate(({ paneSelector, skipSelector }) => {
      const workspaces = [...document.querySelectorAll("[data-active-portal-content]")];
      const workspace = workspaces.find((element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && style.display !== "none" && style.visibility !== "hidden";
      });
      if (!workspace) return { ready: false };

      const panes = [...workspace.querySelectorAll(paneSelector)];
      const eligible = panes.filter((pane) => {
        if (pane.matches(skipSelector) || pane.closest("[data-irpa-no-collapse]")) return false;
        const labelledBy = (pane.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
        const labelledHeading = labelledBy
          .map((id) => document.getElementById(id))
          .find((element) => element && element.textContent?.trim());
        const directHeading = pane.querySelector(
          ":scope > .panel-header h1, :scope > .panel-header h2, :scope > .panel-header h3, :scope > .panel-header h4, :scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6, :scope > [role='heading']"
        );
        const nestedHeading = [...pane.querySelectorAll("h1, h2, h3, h4, h5, h6, [role='heading']")]
          .find((heading) => {
            const nearestPane = heading.parentElement?.closest(paneSelector);
            return !nearestPane || nearestPane === pane;
          });
        const heading = labelledHeading || directHeading || nestedHeading;
        return Boolean((heading?.textContent || pane.getAttribute("aria-label") || "").trim());
      });
      const unenhancedPaneCount = eligible.filter((pane) => pane.dataset.irpaPaneEnhanced !== "true").length;
      const toggles = [...workspace.querySelectorAll(
        '[data-irpa-pane-collapse-toggle][aria-expanded="false"]'
      )];

      const inspect = (toggle) => {
        let node = toggle;
        let hiddenReason = null;
        while (node && node !== workspace) {
          if (node.hasAttribute("inert")) { hiddenReason = "inert"; break; }
          if (node.getAttribute("aria-hidden") === "true") { hiddenReason = "aria-hidden"; break; }
          const style = window.getComputedStyle(node);
          if (style.display === "none") { hiddenReason = "display:none"; break; }
          if (style.visibility === "hidden") { hiddenReason = "visibility:hidden"; break; }
          if (style.opacity === "0") { hiddenReason = "opacity:0"; break; }
          node = node.parentElement;
        }
        if (node !== workspace && !hiddenReason) hiddenReason = "outside-active-workspace";
        if (hiddenReason) return { reachable: false, hiddenReason };
        const rect = toggle.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return { reachable: false, hiddenReason: null };
        return {
          reachable: true,
          targetId: toggle.closest('[data-irpa-pane-enhanced="true"]')?.id || null
        };
      };
      const inspected = toggles.map(inspect);
      const reachable = inspected.filter((item) => item.reachable);
      return {
        ready: true,
        collapsedCount: toggles.length,
        reachableCount: reachable.length,
        targetId: reachable[0]?.targetId || null,
        unhiddenUnreachableCount: inspected.filter((item) => !item.reachable && !item.hiddenReason).length,
        unenhancedPaneCount
      };
    }, { paneSelector: PANE_SELECTOR, skipSelector: SKIP_SELECTOR });

    if (!state.ready) {
      if (idlePasses < 3) {
        idlePasses += 1;
        await page.waitForTimeout(100);
        continue;
      }
      throw new Error("The active portal workspace did not become visible for pane expansion.");
    }

    if (state.collapsedCount === 0) {
      if (state.unenhancedPaneCount > 0) {
        if (idlePasses < 3) {
          idlePasses += 1;
          await page.waitForTimeout(100);
          continue;
        }
        throw new Error(
          `Found ${state.unenhancedPaneCount} eligible portal pane(s) without collapse controls.`
        );
      }
      const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
      if (await activeWorkspace.count()) await activeWorkspace.focus();
      return expanded;
    }

    if (state.reachableCount === 0) {
      if (state.unhiddenUnreachableCount > 0 || state.unenhancedPaneCount > 0) {
        throw new Error(
          `Found ${state.unhiddenUnreachableCount} collapsed control(s) without an explicit hidden/inert ancestor and ${state.unenhancedPaneCount} eligible pane(s) without controls.`
        );
      }
      const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
      if (await activeWorkspace.count()) await activeWorkspace.focus();
      return expanded;
    }

    if (!state.targetId) {
      throw new Error("A reachable EXPAND control has no enhanced pane identity.");
    }

    const toggle = page.locator(
      `#${state.targetId} > .irpa-workspace-pane-collapse-bar > [data-irpa-pane-collapse-toggle]`
    );
    await expect(toggle, "the next outermost pane must expose its real EXPAND control").toBeVisible();
    // Bring the real control into view through nested clipping containers first,
    // then verify that at least one visible point is not covered by fixed app chrome.
    // This preserves a genuine user-like click; it does not force-click or bypass overlays.
    const safeClickPoint = await toggle.evaluate((element) => {
      const scrollableAncestors = [];
      let ancestor = element.parentElement;
      while (ancestor) {
        const style = window.getComputedStyle(ancestor);
        if (/(auto|scroll|overlay|hidden)/.test(style.overflowY)
          && ancestor.scrollHeight > ancestor.clientHeight + 1) {
          scrollableAncestors.push(ancestor);
        }
        ancestor = ancestor.parentElement;
      }

      // Start with native scrolling, then correct each nested clipping container
      // from the closest ancestor outward. Repeating the pass handles nested panes.
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      for (let pass = 0; pass < 3; pass += 1) {
        for (const container of scrollableAncestors) {
          const targetRect = element.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          const top = containerRect.top + container.clientTop + 6;
          const bottom = containerRect.top + container.clientTop + container.clientHeight - 6;
          if (targetRect.top < top) {
            container.scrollTop -= top - targetRect.top;
          } else if (targetRect.bottom > bottom) {
            container.scrollTop += targetRect.bottom - bottom;
          }
        }
        const targetRect = element.getBoundingClientRect();
        if (targetRect.top < 8) window.scrollBy(0, targetRect.top - 8);
        else if (targetRect.bottom > window.innerHeight - 8) {
          window.scrollBy(0, targetRect.bottom - window.innerHeight + 8);
        }
      }

      const rect = element.getBoundingClientRect();
      const candidates = [
        [0.5, 0.5], [0.5, 0.25], [0.5, 0.75],
        [0.25, 0.5], [0.75, 0.5],
        [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]
      ];
      for (const [xRatio, yRatio] of candidates) {
        const x = rect.left + rect.width * xRatio;
        const y = rect.top + rect.height * yRatio;
        if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        if (hit === element || element.contains(hit)) {
          return { x: rect.width * xRatio, y: rect.height * yRatio };
        }
      }
      return null;
    });
    if (!safeClickPoint) {
      throw new Error("EXPAND control has no unobstructed pointer target after nested scrolling; fixed app chrome must not be bypassed.");
    }
    await expect(toggle, "the pane's real EXPAND control must be inside the viewport").toBeInViewport();
    await toggle.click({ position: safeClickPoint });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expanded += 1;
    idlePasses = 0;
  }

  throw new Error("Workspace pane expansion exceeded the 200-pane safety limit.");
}
