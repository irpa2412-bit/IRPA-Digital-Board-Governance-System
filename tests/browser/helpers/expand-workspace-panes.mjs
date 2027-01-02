/* global requestAnimationFrame, IntersectionObserver */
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

    // Pane IDs are generated within portal workspaces, so two mounted (but
    // hidden) portals can contain the same ID. Scope to the active workspace
    // to avoid scrolling/asserting against a hidden duplicate.
    const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
    const toggle = activeWorkspace.locator(
      `#${state.targetId} > .irpa-workspace-pane-collapse-bar > [data-irpa-pane-collapse-toggle]`
    );
    await expect(toggle, "the next outermost pane must expose its real EXPAND control").toBeVisible();
    // The portal may use either document scrolling or the App shell's
    // dedicated .main-area scrollport. Align the nearest clipping ancestors,
    // then the shell scrollport, and repeat after layout settles before the
    // viewport assertion. The assertion remains mandatory; no force-click path.
    let fullyInViewport = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      // Let Playwright reveal the target through nested scrollports first;
      // the measured alignment below then compensates for fixed application chrome.
      await toggle.scrollIntoViewIfNeeded();
      await toggle.evaluate((element) => {
        const scrollableAncestors = [];
        let ancestor = element.parentElement;
        while (ancestor) {
          const style = window.getComputedStyle(ancestor);
          const scrollsX = /(auto|scroll|overlay|hidden)/.test(style.overflowX)
            && ancestor.scrollWidth > ancestor.clientWidth + 1;
          const scrollsY = /(auto|scroll|overlay|hidden)/.test(style.overflowY)
            && ancestor.scrollHeight > ancestor.clientHeight + 1;
          if (scrollsX || scrollsY) scrollableAncestors.push({ element:ancestor, scrollsX, scrollsY });
          ancestor = ancestor.parentElement;
        }

        // Reveal through inner table/panel scrollports first.
        scrollableAncestors.forEach(({element:container,scrollsX,scrollsY}) => {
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
        });

        // On phone layouts, .main-area is the primary scrolling element.
        // It is not guaranteed to have been detected above while its layout
        // is still settling, so explicitly reveal against that scrollport too.
        const mainArea = document.querySelector("#root .app-shell .main-area");
        if (mainArea) {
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
        }

        const finalRect = element.getBoundingClientRect();
        if (finalRect.top < 12) window.scrollBy(0, finalRect.top - 12);
        else if (finalRect.bottom > window.innerHeight - 12) {
          window.scrollBy(0, finalRect.bottom - window.innerHeight + 12);
        }
        if (finalRect.left < 8) window.scrollBy(finalRect.left - 8, 0);
        else if (finalRect.right > window.innerWidth - 8) {
          window.scrollBy(finalRect.right - window.innerWidth + 8, 0);
        }
      });

      // The explicit ancestor-scroll pass above is authoritative. Playwright's
      // secondary scrollIntoViewIfNeeded can re-align a nested scrollport behind
      // the fixed application chrome, so do not undo that measured position.
      await toggle.evaluate(element => new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }));
      fullyInViewport = await toggle.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        if (!(rect.width > 0 && rect.height > 0
          && rect.top >= -1 && rect.left >= -1
          && rect.bottom <= window.innerHeight + 1
          && rect.right <= window.innerWidth + 1)) return false;
        let parent = element.parentElement;
        while (parent) {
          const style = window.getComputedStyle(parent);
          const clipX = /(auto|scroll|overlay|hidden|clip)/.test(style.overflowX);
          const clipY = /(auto|scroll|overlay|hidden|clip)/.test(style.overflowY);
          if (clipX || clipY) {
            const bounds = parent.getBoundingClientRect();
            const left = bounds.left + parent.clientLeft;
            const top = bounds.top + parent.clientTop;
            const right = left + parent.clientWidth;
            const bottom = top + parent.clientHeight;
            if (clipX && (rect.left < left - 1 || rect.right > right + 1)) return false;
            if (clipY && (rect.top < top - 1 || rect.bottom > bottom + 1)) return false;
          }
          parent = parent.parentElement;
        }
        return true;
      });
      const observerIntersection = await toggle.evaluate(element => new Promise(resolve => {
        let settled = false;
        let observer;
        const finish = value => {
          if (settled) return;
          settled = true;
          observer?.disconnect();
          resolve(value);
        };
        observer = new IntersectionObserver(entries => {
          const entry = entries[0];
          finish({ ratio: entry?.intersectionRatio ?? 0, rect: entry?.intersectionRect ? {
            top: entry.intersectionRect.top, right: entry.intersectionRect.right,
            bottom: entry.intersectionRect.bottom, left: entry.intersectionRect.left,
            width: entry.intersectionRect.width, height: entry.intersectionRect.height
          } : null });
        }, { threshold: [0, 0.001] });
        observer.observe(element);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!settled) finish({ ratio: 0, rect: null, callback: "no-intersection-callback" });
        }));
      }));
      fullyInViewport = fullyInViewport && observerIntersection.ratio > 0;
      if (fullyInViewport) break;
      await page.waitForTimeout(80);
    }
    const viewportDiagnostic = await toggle.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const mainArea = document.querySelector("#root .app-shell .main-area");
      const mainRect = mainArea?.getBoundingClientRect();
      return {
        button: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight, scrollY: window.scrollY },
        intersection: (() => {
          const ancestors = [];
          let parent = element.parentElement;
          while (parent) {
            const style = window.getComputedStyle(parent);
            const rect = parent.getBoundingClientRect();
            ancestors.push({
              tag: parent.tagName, id: parent.id || null,
              className: typeof parent.className === "string" ? parent.className : null,
              overflowX: style.overflowX, overflowY: style.overflowY,
              clipPath: style.clipPath, contain: style.contain,
              contentVisibility: style.contentVisibility, transform: style.transform,
              maskImage: style.maskImage, opacity: style.opacity,
              rect: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height }
            });
            parent = parent.parentElement;
          }
          return ancestors;
        })(),
        mainArea: mainRect ? { top: mainRect.top, bottom: mainRect.bottom, scrollTop: mainArea.scrollTop, clientHeight: mainArea.clientHeight, scrollHeight: mainArea.scrollHeight } : null,
        clippingAncestors: (() => {
          const ancestors = [];
          let parent = element.parentElement;
          while (parent) {
            const style = window.getComputedStyle(parent);
            const rect = parent.getBoundingClientRect();
            ancestors.push({
              tag: parent.tagName,
              id: parent.id || null,
              className: typeof parent.className === "string" ? parent.className : null,
              overflowX: style.overflowX,
              overflowY: style.overflowY,
              position: style.position,
              display: style.display,
              visibility: style.visibility,
              opacity: style.opacity,
              rect: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height },
              client: { width: parent.clientWidth, height: parent.clientHeight },
              scroll: { width: parent.scrollWidth, height: parent.scrollHeight }
            });
            parent = parent.parentElement;
          }
          return ancestors;
        })()
      };
    });
    if (!fullyInViewport) {
      throw new Error("The pane EXPAND control could not be brought fully into the viewport: " + JSON.stringify(viewportDiagnostic));
    }
    await expect(toggle, "the pane EXPAND control must be inside the viewport").toBeInViewport();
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
