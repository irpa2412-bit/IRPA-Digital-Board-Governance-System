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
    await toggle.evaluate((element) => {
      const scrollableAncestors = [];
      let ancestor = element.parentElement;
      while (ancestor) {
        const style = window.getComputedStyle(ancestor);
 feat/portal-scoped-data-gate-20261220
        const clipsY = /(auto|scroll|overlay|hidden|clip)/.test(style.overflowY)
          && ancestor.scrollHeight > ancestor.clientHeight + 1;
        const clipsX = /(auto|scroll|overlay|hidden|clip)/.test(style.overflowX)
          && ancestor.scrollWidth > ancestor.clientWidth + 1;
        if (clipsX || clipsY) scrollableAncestors.push(ancestor);
        ancestor = ancestor.parentElement;
      }

      // Reveal the actual control through every clipping ancestor, including
      // horizontal scroll containers used by mobile/tablet portal workspaces.
      // Ancestors are visited nearest-first so the final outer scroll preserves
      // the target's position inside each already-revealed inner container.
      scrollableAncestors.forEach((container) => {
        const targetRect = element.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const insetX = Math.min(8, Math.max(2, containerRect.width / 40));
        const insetY = Math.min(8, Math.max(2, containerRect.height / 40));
        const left = containerRect.left + insetX;
        const right = containerRect.right - insetX;
        const top = containerRect.top + insetY;
        const bottom = containerRect.bottom - insetY;

        if (targetRect.left < left) container.scrollLeft -= left - targetRect.left;
        else if (targetRect.right > right) container.scrollLeft += targetRect.right - right;
        if (targetRect.top < top) container.scrollTop -= top - targetRect.top;
        else if (targetRect.bottom > bottom) container.scrollTop += targetRect.bottom - bottom;
      });

      element.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      const finalRect = element.getBoundingClientRect();
      let left = 0;
      let top = 0;
      if (finalRect.left < 0) left = finalRect.left - 12;
      else if (finalRect.right > window.innerWidth) left = finalRect.right - window.innerWidth + 12;
      if (finalRect.top < 0) top = finalRect.top - 12;
      else if (finalRect.bottom > window.innerHeight) top = finalRect.bottom - window.innerHeight + 12;
      if (left || top) window.scrollBy({ left, top, behavior: "instant" });

        if (/(auto|scroll|overlay|hidden)/.test(style.overflowY)
          && ancestor.scrollHeight > ancestor.clientHeight + 1) {
          scrollableAncestors.push(ancestor);
        }
        ancestor = ancestor.parentElement;
      }
      // Scroll the nearest clipping container first. Scrolling outer containers
      // before inner containers can move the target back underneath an ancestor
      // clip (especially in the nested mobile/tablet workspaces).
      scrollableAncestors.forEach((container) => {
        const targetRect = element.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const top = containerRect.top + 4;
        const bottom = containerRect.bottom - 4;
        if (targetRect.top < top) {
          container.scrollTop -= top - targetRect.top;
        } else if (targetRect.bottom > bottom) {
          container.scrollTop += targetRect.bottom - bottom;
        }
      });
      element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      const finalRect = element.getBoundingClientRect();
      if (finalRect.top < 0) window.scrollBy(0, finalRect.top - 12);
      else if (finalRect.bottom > window.innerHeight) window.scrollBy(0, finalRect.bottom - window.innerHeight + 12);
 main
    });
    await toggle.scrollIntoViewIfNeeded();
    await expect(toggle, "the pane's real EXPAND control must be inside the viewport").toBeInViewport();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expanded += 1;
    idlePasses = 0;
  }

  throw new Error("Workspace pane expansion exceeded the 200-pane safety limit.");
}
