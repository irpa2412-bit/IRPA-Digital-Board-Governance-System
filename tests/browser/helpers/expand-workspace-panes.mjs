/* global requestAnimationFrame */
import { expect } from "@playwright/test";

const PANE_SELECTOR = ".panel, .module-panel, .welcome-panel";
const SKIP_SELECTOR = [
  "button", "input", "select", "textarea", "a",
  '[role="button"]', '[role="alert"]', '[role="status"]', "[aria-live]",
  "[data-irpa-no-collapse]", ".workflow-stage", ".stat-card", ".identity-card",
  ".record-details", ".table-wrapper", ".pdf-designer", ".signature-canvas",
  ".signature-pad", ".irpa-no-collapse-pane", ".welcome-panel", ".page-header",
  ".portal-header", ".portal-intro", ".portal-information", ".portal-information-label",
  ".portal-info", ".portal-info-card", ".portal-context", ".portal-summary",
  ".portal-description", ".portal-identity", ".portal-metadata", ".portal-overview",
  ".portal-label", "section[aria-label=\"Connected institutional portals\"]", "[data-irpa-portal-info]", "[data-irpa-keep-visible]",
].join(",");

const NEVER_COLLAPSE_PANE_SELECTOR = [
  ".welcome-panel", ".page-header", ".portal-header", ".portal-intro",
  ".portal-information", ".portal-information-label", ".portal-info",
  ".portal-context", ".portal-summary", ".portal-description",
  ".portal-identity", ".portal-metadata", ".portal-overview",
  ".portal-label", "section[aria-label=\"Connected institutional portals\"]", "[data-irpa-portal-info]", "[data-irpa-keep-visible]",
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
    const state = await page.evaluate(({ paneSelector, skipSelector, neverCollapsePaneSelector }) => {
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
        if (pane.matches(skipSelector) || pane.closest("[data-irpa-no-collapse]") || pane.closest(neverCollapsePaneSelector)) return false;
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
      const unenhancedPanes = eligible.filter((pane) => pane.dataset.irpaPaneEnhanced !== "true");
      const unenhancedPaneCount = unenhancedPanes.length;
      const unenhancedPaneLabels = unenhancedPanes.map(pane => (pane.querySelector("h1,h2,h3,h4,h5,h6,[role=heading]")?.textContent || pane.getAttribute("aria-label") || "unlabelled pane").trim()).slice(0, 8);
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
        unenhancedPaneCount,
        unenhancedPaneLabels
      };
    }, { paneSelector: PANE_SELECTOR, skipSelector: SKIP_SELECTOR, neverCollapsePaneSelector: NEVER_COLLAPSE_PANE_SELECTOR });

    if (!state.ready) {
      if (idlePasses < 10) {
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
          `Found ${state.unenhancedPaneCount} eligible portal pane(s) without collapse controls: ${(state.unenhancedPaneLabels || []).join(" | ")}`
        );
      }
      const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
      if (await activeWorkspace.count()) await activeWorkspace.focus();
      return expanded;
    }

    if (state.reachableCount === 0) {
      if (state.unhiddenUnreachableCount > 0 || state.unenhancedPaneCount > 0) {
        throw new Error(
          `Found ${state.unhiddenUnreachableCount} collapsed control(s) without an explicit hidden/inert ancestor and ${state.unenhancedPaneCount} eligible pane(s) without controls: ${(state.unenhancedPaneLabels || []).join(" | ")}`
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
    // Scroll each clipping ancestor immediately, then retry Playwright's
    // own viewport assertion after layout settles. Keep the assertion as the
    // acceptance criterion; a separate observer sample must not be trusted as
    // a substitute because layout can shift between the sample and the click.
    let fullyInViewport = false;
    let lastViewportAssertionError = "";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await toggle.evaluate((element) => {
        const scrollableAncestors = [];
        let ancestor = element.parentElement;
        while (ancestor) {
          const style = window.getComputedStyle(ancestor);
          const scrollsX = /(auto|scroll|overlay|hidden)/.test(style.overflowX)
            && ancestor.scrollWidth > ancestor.clientWidth + 1;
          const scrollsY = /(auto|scroll|overlay|hidden)/.test(style.overflowY)
            && ancestor.scrollHeight > ancestor.clientHeight + 1;
          if (scrollsX || scrollsY) scrollableAncestors.push({ element: ancestor, scrollsX, scrollsY });
          ancestor = ancestor.parentElement;
        }

        // Reveal through inner scrollports first. Temporarily disable CSS
        // smooth scrolling for these explicit position corrections.
        scrollableAncestors.forEach(({ element: container, scrollsX, scrollsY }) => {
          const previousBehavior = container.style.scrollBehavior;
          container.style.scrollBehavior = "auto";
          const targetRect = element.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          if (scrollsX) {
            const left = containerRect.left + container.clientLeft + 8;
            const right = left + container.clientWidth - 16;
            if (targetRect.left < left) container.scrollLeft -= left - targetRect.left;
            else if (targetRect.right > right) container.scrollLeft += targetRect.right - right;
          }
          if (scrollsY) {
            const top = containerRect.top + container.clientTop + 8;
            const bottom = top + container.clientHeight - 16;
            if (targetRect.top < top) container.scrollTop -= top - targetRect.top;
            else if (targetRect.bottom > bottom) container.scrollTop += targetRect.bottom - bottom;
          }
          container.style.scrollBehavior = previousBehavior;
        });

        // On mobile the App shell .main-area is normally the primary
        // scrollport; correct it explicitly with smooth scrolling disabled.
        const mainArea = document.querySelector("#root .app-shell .main-area");
        if (mainArea) {
          const previousBehavior = mainArea.style.scrollBehavior;
          mainArea.style.scrollBehavior = "auto";
          const targetRect = element.getBoundingClientRect();
          const mainRect = mainArea.getBoundingClientRect();
          if (mainArea.scrollHeight > mainArea.clientHeight + 1) {
            const top = mainRect.top + mainArea.clientTop + 8;
            const bottom = top + mainArea.clientHeight - 16;
            if (targetRect.top < top) mainArea.scrollTop -= top - targetRect.top;
            else if (targetRect.bottom > bottom) mainArea.scrollTop += targetRect.bottom - bottom;
          }
          if (mainArea.scrollWidth > mainArea.clientWidth + 1) {
            const left = mainRect.left + mainArea.clientLeft + 8;
            const right = left + mainArea.clientWidth - 16;
            if (targetRect.left < left) mainArea.scrollLeft -= left - targetRect.left;
            else if (targetRect.right > right) mainArea.scrollLeft += targetRect.right - right;
          }
          mainArea.style.scrollBehavior = previousBehavior;
        }

        element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        const finalRect = element.getBoundingClientRect();
        if (finalRect.top < 12) window.scrollBy({ top: finalRect.top - 12, left: 0, behavior: "instant" });
        else if (finalRect.bottom > window.innerHeight - 12) {
          window.scrollBy({ top: finalRect.bottom - window.innerHeight + 12, left: 0, behavior: "instant" });
        }
        if (finalRect.left < 8) window.scrollBy({ top: 0, left: finalRect.left - 8, behavior: "instant" });
        else if (finalRect.right > window.innerWidth - 8) {
          window.scrollBy({ top: 0, left: finalRect.right - window.innerWidth + 8, behavior: "instant" });
        }
      });

      await toggle.evaluate(element => new Promise(resolve => {
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
      }));
      const geometry = await toggle.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return {
          width: rect.width,
          height: rect.height,
          fullyInside: rect.width > 0 && rect.height > 0
            && rect.top >= 0 && rect.left >= 0
            && rect.bottom <= window.innerHeight
            && rect.right <= window.innerWidth
        };
      });
      if (!geometry.fullyInside) {
        await page.waitForTimeout(120);
        continue;
      }
      try {
        await expect(toggle, "the pane EXPAND control must be inside the viewport")
          .toBeInViewport({ timeout: 1200 });
        fullyInViewport = true;
        break;
      } catch (error) {
        lastViewportAssertionError = String(error?.message || error).slice(0, 500);
        await page.waitForTimeout(120);
      }
    }
    const viewportDiagnostic = await toggle.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const mainArea = document.querySelector("#root .app-shell .main-area");
      const mainRect = mainArea?.getBoundingClientRect();
      const ancestors = [];
      let node = element.parentElement;
      while (node && ancestors.length < 8) {
        const style = window.getComputedStyle(node);
        const box = node.getBoundingClientRect();
        ancestors.push({
          tag: node.tagName,
          className: typeof node.className === "string" ? node.className : "",
          top: box.top, right: box.right, bottom: box.bottom, left: box.left,
          overflowX: style.overflowX, overflowY: style.overflowY,
          scrollTop: node.scrollTop, clientHeight: node.clientHeight, scrollHeight: node.scrollHeight
        });
        node = node.parentElement;
      }
      return {
        button: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight, scrollY: window.scrollY },
        mainArea: mainRect ? { top: mainRect.top, bottom: mainRect.bottom, scrollTop: mainArea.scrollTop, clientHeight: mainArea.clientHeight, scrollHeight: mainArea.scrollHeight } : null,
        ancestors
      };
    });
    if (!fullyInViewport) {
      throw new Error("The pane EXPAND control could not be brought fully into the viewport: "
        + JSON.stringify({ viewportDiagnostic, lastViewportAssertionError }));
    }
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect.poll(
      () => toggle.evaluate((element) => {
        const style = window.getComputedStyle(element);
        return style.backgroundColor === "rgb(21, 91, 59)"
          && style.color === "rgb(255, 255, 255)";
      }),
      {
        timeout: 3000,
        message: "Expanded pane control must settle to its final WCAG AA colours before readability checks"
      }
    ).toBe(true);
    expanded += 1;
    idlePasses = 0;
  }

  throw new Error("Workspace pane expansion exceeded the 200-pane safety limit.");
}
