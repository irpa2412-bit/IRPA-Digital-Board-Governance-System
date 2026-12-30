/* global IntersectionObserver */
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
  ".portal-label", "[data-irpa-portal-info]", "[data-irpa-keep-visible]",
].join(",");

const NEVER_COLLAPSE_PANE_SELECTOR = [
  ".welcome-panel", ".page-header", ".portal-header", ".portal-intro",
  ".portal-information", ".portal-information-label", ".portal-info",
  ".portal-context", ".portal-summary", ".portal-description",
  ".portal-identity", ".portal-metadata", ".portal-overview",
  ".portal-label", "[data-irpa-portal-info]", "[data-irpa-keep-visible]",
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
        // A nested pane inside a collapsed parent is not yet a reachable control.
        // Expand its outermost collapsed ancestor first; otherwise its own
        // bounding box can be non-zero while the parent clips it completely.
        const ownPane = toggle.closest('[data-irpa-pane-enhanced="true"]');
        let parentPane = ownPane?.parentElement?.closest('[data-irpa-pane-enhanced="true"]') || null;
        while (parentPane && workspace.contains(parentPane)) {
          const parentToggle = parentPane.querySelector(
            ':scope > .irpa-workspace-pane-collapse-bar > [data-irpa-pane-collapse-toggle]'
          );
          if (parentToggle?.getAttribute("aria-expanded") === "false") {
            return { reachable: false, hiddenReason: "inside-collapsed-parent-pane" };
          }
          parentPane = parentPane.parentElement?.closest('[data-irpa-pane-enhanced="true"]') || null;
        }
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
    // The portal may use either document scrolling or the App shell's
    // dedicated .main-area scrollport. Align the nearest clipping ancestors,
    // then the shell scrollport, and repeat after layout settles before the
    // viewport assertion. The assertion remains mandatory; no force-click path.
    let fullyInViewport = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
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

        // Scroll nested panes from the innermost scrollport outward. The
        // usable region is each scrollport's intersection with the viewport;
        // using the full scrollport rectangle is wrong when the app shell has
        // itself been moved partly beneath the sticky header.
        scrollableAncestors.forEach(({element:container,scrollsX,scrollsY}) => {
          const targetRect = element.getBoundingClientRect();
          const containerRect = container.getBoundingClientRect();
          const left = Math.max(containerRect.left + container.clientLeft + 8, 8);
          const right = Math.min(containerRect.left + container.clientLeft + container.clientWidth - 8, window.innerWidth - 8);
          const top = Math.max(containerRect.top + container.clientTop + 8, 8);
          const bottom = Math.min(containerRect.top + container.clientTop + container.clientHeight - 8, window.innerHeight - 8);
          if (scrollsX && right > left) {
            if (targetRect.left < left) container.scrollLeft -= left - targetRect.left;
            else if (targetRect.right > right) container.scrollLeft += targetRect.right - right;
          }
          if (scrollsY && bottom > top) {
            if (targetRect.top < top) container.scrollTop -= top - targetRect.top;
            else if (targetRect.bottom > bottom) container.scrollTop += targetRect.bottom - bottom;
          }
        });

        // The document element can be the page scroll root even when its
        // computed overflow is "visible". Include it whenever the document
        // has a real scroll range so the same measured ancestor pass handles
        // both nested and document scrolling.
        const scrollRoot = document.scrollingElement;
        if (scrollRoot && scrollRoot.scrollHeight > scrollRoot.clientHeight + 1
          && !scrollableAncestors.some(item => item.element === scrollRoot)) {
          scrollableAncestors.push({
            element: scrollRoot,
            scrollsX: scrollRoot.scrollWidth > scrollRoot.clientWidth + 1,
            scrollsY: scrollRoot.scrollHeight > scrollRoot.clientHeight + 1
          });
        }

        // After correcting nested scrollports, adjust the outer page only
        // when the control is still outside the actual viewport. This avoids
        // a second blind scrollIntoView pass while still bringing controls
        // below or above the fold into view on the document scroll root.
        const afterAncestorScroll = element.getBoundingClientRect();
        let nextWindowTop = window.scrollY;
        let nextWindowLeft = window.scrollX;
        if (afterAncestorScroll.top < 8) nextWindowTop += afterAncestorScroll.top - 8;
        else if (afterAncestorScroll.bottom > window.innerHeight - 8) {
          nextWindowTop += afterAncestorScroll.bottom - window.innerHeight + 8;
        }
        if (afterAncestorScroll.left < 8) nextWindowLeft += afterAncestorScroll.left - 8;
        else if (afterAncestorScroll.right > window.innerWidth - 8) {
          nextWindowLeft += afterAncestorScroll.right - window.innerWidth + 8;
        }
        if (nextWindowTop !== window.scrollY || nextWindowLeft !== window.scrollX) {
          window.scrollTo({
            top: Math.max(0, nextWindowTop),
            left: Math.max(0, nextWindowLeft),
            behavior: "instant"
          });
        }
      });

      // The explicit ancestor-scroll pass above is authoritative. Do not
      // invoke Playwright's secondary scrollIntoViewIfNeeded here: it can
      // re-align a nested scrollport behind fixed application chrome after the
      // measured ancestor positions have been corrected. The real viewport
      // and visibility assertions below remain mandatory.
      await toggle.evaluate(element => new Promise(resolve => {
        window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
      }));
      // A window-bounds check alone is insufficient: IntersectionObserver
      // also accounts for clipping by nested overflow/paint containment
      // ancestors, which is what Playwright's toBeInViewport assertion uses.
      fullyInViewport = await toggle.evaluate((element) => new Promise(resolve => {
        const observer = new IntersectionObserver(entries => {
          observer.disconnect();
          resolve(entries[0]?.intersectionRatio > 0);
        }, { threshold: 0 });
        observer.observe(element);
      }));
      if (fullyInViewport) break;
      await page.waitForTimeout(80);
    }
    const viewportDiagnostic = await toggle.evaluate(async (element) => {
      const rect = element.getBoundingClientRect();
      const mainArea = document.querySelector("#root .app-shell .main-area");
      const mainRect = mainArea?.getBoundingClientRect();
      return {
        button: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left, width: rect.width, height: rect.height },
        viewport: { width: window.innerWidth, height: window.innerHeight, scrollX: window.scrollX, scrollY: window.scrollY },
        scrollRoot: document.scrollingElement ? {
          tag: document.scrollingElement.tagName,
          scrollTop: document.scrollingElement.scrollTop,
          clientHeight: document.scrollingElement.clientHeight,
          scrollHeight: document.scrollingElement.scrollHeight,
          overflowX: getComputedStyle(document.scrollingElement).overflowX,
          overflowY: getComputedStyle(document.scrollingElement).overflowY
        } : null,
        mainArea: mainRect ? { top: mainRect.top, bottom: mainRect.bottom, scrollTop: mainArea.scrollTop, clientHeight: mainArea.clientHeight, scrollHeight: mainArea.scrollHeight } : null,
        intersection: await new Promise(resolve => {
          const observer = new IntersectionObserver(entries => {
            observer.disconnect();
            resolve({ ratio: entries[0]?.intersectionRatio ?? 0, rect: entries[0]?.intersectionRect ? {
              top: entries[0].intersectionRect.top, right: entries[0].intersectionRect.right,
              bottom: entries[0].intersectionRect.bottom, left: entries[0].intersectionRect.left
            } : null });
          }, { threshold: 0 });
          observer.observe(element);
        }),
        clippingAncestors: (() => {
          const chain = [];
          let node = element.parentElement;
          while (node && node !== document.documentElement) {
            const style = getComputedStyle(node);
            const rect = node.getBoundingClientRect();
            const clipsX = /(hidden|clip|auto|scroll)/.test(style.overflowX);
            const clipsY = /(hidden|clip|auto|scroll)/.test(style.overflowY);
            if (clipsX || clipsY || style.contain.includes("paint") || style.clipPath !== "none") {
              chain.push({ tag: node.tagName, id: node.id, className: String(node.className || "").slice(0, 140),
                overflowX: style.overflowX, overflowY: style.overflowY, contain: style.contain, clipPath: style.clipPath,
                rect: { top: rect.top, right: rect.right, bottom: rect.bottom, left: rect.left },
                client: { width: node.clientWidth, height: node.clientHeight },
                scroll: { width: node.scrollWidth, height: node.scrollHeight, left: node.scrollLeft, top: node.scrollTop } });
            }
            node = node.parentElement;
          }
          return chain;
        })()
      };
    });
    if (!fullyInViewport) {
      throw new Error("The pane EXPAND control could not be brought fully into the viewport: " + JSON.stringify(viewportDiagnostic));
    }
    // Re-resolve the locator after app scroll/layout effects, then use
    // Playwright's native scroll on the current control before asserting.
    await toggle.scrollIntoViewIfNeeded();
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
