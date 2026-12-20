import { expect } from "@playwright/test";

/**
 * Open the collapsed panes in the currently active portal for a test that
 * needs to inspect or operate the portal content.
 *
 * Pane controls can be nested. Only the outermost currently reachable
 * collapsed pane is clicked at each pass; expanding it exposes the next
 * level. This exercises the actual EXPAND controls instead of bypassing
 * inert/visibility behaviour with force clicks or direct DOM mutations.
 */
export async function expandAllWorkspacePanes(page) {
  let expanded = 0;
  let idlePasses = 0;

  while (expanded < 200) {
    const state = await page.evaluate(() => {
      const workspaces = [...document.querySelectorAll("[data-active-portal-content]")];
      const workspace = workspaces.find((element) => {
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && style.display !== "none" && style.visibility !== "hidden";
      });
      if (!workspace) return { ready: false, collapsedCount: 0, targetId: null };

      const toggles = [...workspace.querySelectorAll(
        '[data-irpa-pane-collapse-toggle][aria-expanded="false"]'
      )];
      const reachable = toggles.find((toggle) => {
        // A nested pane can sit inside a collapsed ancestor that is not itself
        // eligible for enhancement (for example, a titled-less wrapper panel).
        // The application marks hidden descendants inert and aria-hidden; use
        // those browser states as the source of truth for reachability.
        let node = toggle;
        while (node && node !== workspace) {
          if (node.hasAttribute("inert") || node.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
          node = node.parentElement;
        }
        if (node !== workspace) return false;
        const rect = toggle.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      });

      return {
        ready: true,
        collapsedCount: toggles.length,
        targetId: reachable?.closest('[data-irpa-pane-enhanced="true"]')?.id || null
      };
    });

    if (!state.ready || state.collapsedCount === 0) {
      // Workspace controls are installed by the app's mutation observer after
      // route changes. Allow that scan to settle before declaring no work.
      if (idlePasses < 3) {
        idlePasses += 1;
        await page.waitForTimeout(100);
        continue;
      }
      // EXPAND button clicks temporarily move keyboard focus. Restore the active
      // portal container so callers retain the same navigation-focus contract.
      const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
      if (await activeWorkspace.count()) await activeWorkspace.focus();
      return expanded;
    }

    if (!state.targetId) {
      // Remaining collapsed controls are descendants of another collapsed or
      // inert non-enhanced wrapper. They are not exposed to users or the
      // accessibility tree until that wrapper's own workflow control opens it.
      // Every currently reachable EXPAND control has already been exercised;
      // leave the intentionally hidden descendants untouched.
      const activeWorkspace = page.locator("[data-active-portal-content]:visible").first();
      if (await activeWorkspace.count()) await activeWorkspace.focus();
      return expanded;
    }

    const toggle = page.locator(
      `#${state.targetId} > .irpa-workspace-pane-collapse-bar > [data-irpa-pane-collapse-toggle]`
    );
    await expect(toggle, "the next outermost pane must expose its real EXPAND control").toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    expanded += 1;
    idlePasses = 0;
  }

  throw new Error("Workspace pane expansion exceeded the 200-pane safety limit.");
}

