import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { mockLoginContext } from "./helpers/mock-access-authority-session.mjs";
import { expandAllWorkspacePanes } from "./helpers/expand-workspace-panes.mjs";


const fixtureEmail = "irpa-browser-fixture-admin@example.test";
const fixturePassword = "FixtureOnly-Password-2026!";

async function navigateModule(page, viewportName, module) {
  if (viewportName === "mobile") {
    if (["Meeting Room", "Voting", "Resolutions", "Decisions"].includes(module)) {
      // The mobile connected-workflow strip is intentionally hidden; verify each authorized destination directly.
      await page.goto("/?adminModule=" + encodeURIComponent(module));
      await expect(page.locator(".topbar h2")).toContainText(module, { timeout: 30000 });
    } else if (module === "Finance Portfolio" || module === "Documents") {
      const dialog = page.getByRole("dialog", { name: "Mobile navigation" });
      const sheetTitle = dialog.locator(".mobile-nav-sheet-header strong");
      const isPortalsSheet = await dialog.isVisible() && await sheetTitle.textContent() === "Portals";
      if (!isPortalsSheet) {
        await page.locator(".mobile-global-nav").getByRole("button", { name: "Portals" }).click();
      }
      await expect(sheetTitle).toHaveText("Portals");
      const label = module === "Finance Portfolio" ? /Finance Portal/ : /Documents Portal/;
      await dialog.getByRole("button", { name: label }).click();
    } else {
      await page.locator(".mobile-global-nav").getByRole("button", { name: "Menu" }).click();
      const dialog = page.getByRole("dialog", { name: "Mobile navigation" });
      await expect(dialog.locator(".mobile-nav-sheet-header strong")).toHaveText("Navigation");
      await dialog.getByRole("button", { name: /Grant Intelligence.*Funding Opportunities/ }).click();
    }
  } else {
    const sidebar = page.locator(".sidebar");
    if (["Meeting Room", "Voting", "Resolutions", "Decisions"].includes(module)) {
      // Child portal buttons are rendered after opening their parent in the sidebar.
      await sidebar.getByRole("button", { name: /Meeting Portal/ }).click();
      const childLabel = {
        "Meeting Room": /SUB-PORTAL.*Meeting Room Portal/,
        "Voting": /SUB-PORTAL.*Voting Portal/,
        "Resolutions": /SUB-PORTAL.*Resolutions Portal/,
        "Decisions": /SUB-PORTAL.*Decisions Portal/
      }[module];
      await sidebar.getByRole("button", { name: childLabel }).click();
    } else {
      const label = module === "Finance Portfolio" ? /Finance Portal|Finance Portfolio/ :
        module === "Documents" ? /Documents Portal|Documents/ :
        module === "Voting" ? /Voting Portal|Voting/ :
        /Grant Intelligence.*Funding Opportunities/;
      await sidebar.getByRole("button", { name: label }).first().click();
    }
  }
  if (module === "Documents") {
    const entryGate = page.locator("[data-irpa-field-gate]");
    // The field gate is a one-time session confirmation; do not require it to reappear on return navigation.
    if (await entryGate.count()) {
      await expect(entryGate).toBeVisible({ timeout: 15000 });
      await entryGate.getByRole("radio", { name: /Documents, correspondence and files/ }).check();
      await entryGate.getByRole("radio", { name: /Trial data/ }).check();
      await entryGate.getByRole("button", { name: "Confirm environment and continue" }).click();
      await expect(entryGate).toHaveCount(0);
    }
  }
  // A portal selection from the mobile Portals/Navigation sheet can leave the
  // sheet mounted for one render cycle. Close it explicitly before clicking
  // workspace EXPAND controls, which must not be covered by the navigation UI.
  if (viewportName === "mobile") {
    const mobileDialog = page.getByRole("dialog", { name: "Mobile navigation" });
    if (await mobileDialog.isVisible()) {
      await mobileDialog.getByRole("button", { name: "Close", exact: true }).click();
      await expect(mobileDialog).toBeHidden();
    }
  }
  await expandAllWorkspacePanes(page);
}

async function evaluateVisibleWorkflowControls(page, expectedText) {
  const selector = ".module-interlink-bar button:visible";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
        const rect = node.getBoundingClientRect();
        return {
          label: (node.innerText || node.getAttribute("aria-label") || "").trim(),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          clientWidth: node.clientWidth,
          scrollWidth: node.scrollWidth,
          clientHeight: node.clientHeight,
          scrollHeight: node.scrollHeight
        };
      }));
    } catch (error) {
      const navigationRace = /Execution context was destroyed|Cannot find context with specified id/i.test(String(error));
      if (!navigationRace || attempt === 2) throw error;
      // A portal transition can replace the document between layout assertions and inspection.
      // Wait for that navigation to settle, then reassert the intended destination before retrying.
      await page.waitForLoadState("domcontentloaded", { timeout: 5000 }).catch(() => {});
      await expect(page.locator(".topbar h2")).toContainText(expectedText, { timeout: 30000 });
    }
  }
  throw new Error("Unable to inspect workflow controls after navigation retries.");
}

async function assertPortalAndNoOverflow(page, expectedText, width) {
  await expect(page.locator(".topbar h2")).toContainText(expectedText, { timeout: 30000 });
  const workspace = page.locator("[data-active-portal-content]:visible").first();
  await expect(workspace).toBeVisible();
  await expect(workspace, "navigation must focus the destination portal body, not the shared header").toBeFocused();
  await expect.poll(
    () => workspace.evaluate(el => {
      const rect = el.getBoundingClientRect();
      const header = document.querySelector(".main-area > header.topbar");
      return rect.top - (header?.getBoundingClientRect().bottom || 0);
    }),
    { message: "destination portal body should be aligned directly below the shared header", timeout: 10000 }
  ).toBeGreaterThanOrEqual(-2);
  const destination = await workspace.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const header = document.querySelector(".main-area > header.topbar");
    return { top: rect.top, headerBottom: header?.getBoundingClientRect().bottom || 0, viewportHeight: window.innerHeight };
  });
  expect(destination.top, "destination content must be brought into the viewport rather than leaving the header as the focus target").toBeLessThan(destination.viewportHeight);
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document, "unexpected horizontal page overflow").toBeLessThanOrEqual(dimensions.viewport + 1);
  const controls = await evaluateVisibleWorkflowControls(page, expectedText);
  for (const control of controls) {
    expect(control.width, `zero-width workflow control: ${control.label}`).toBeGreaterThan(0);
    expect(control.left, `workflow control left edge outside viewport: ${control.label}`).toBeGreaterThanOrEqual(-1);
    expect(control.right, `workflow control right edge outside viewport: ${control.label}`).toBeLessThanOrEqual(dimensions.viewport + 1);
    expect(control.scrollWidth, `clipped horizontal label: ${control.label}`).toBeLessThanOrEqual(control.clientWidth + 1);
    expect(control.scrollHeight, `clipped vertical label: ${control.label}`).toBeLessThanOrEqual(control.clientHeight + 1);
  }
}

async function assertStickyPortalNavigation(page) {
  const initial = await page.evaluate(() => {
    const roller = document.querySelector(".main-area > .desktop-webapp-navigation-roller");
    const nav = document.querySelector(".main-area > .page-back-next-navigation");
    if (!roller || !nav) return { missing: true };
    const rollerStyle = getComputedStyle(roller);
    const navStyle = getComputedStyle(nav);
    return {
      missing: false,
      rollerDisplay: rollerStyle.display,
      rollerPosition: rollerStyle.position,
      navPosition: navStyle.position,
      rollerTop: roller.getBoundingClientRect().top,
      rollerBottom: roller.getBoundingClientRect().bottom,
      rollerMarginBottom: parseFloat(rollerStyle.marginBottom || "0"),
      navTop: nav.getBoundingClientRect().top
    };
  });
  expect(initial.missing, "authenticated portal must render both label panel and Back/Next").toBe(false);
  expect(initial.rollerDisplay, "portal label panel must be visible on mobile and desktop").not.toBe("none");
  expect(initial.rollerPosition, "portal label panel must remain sticky").toBe("sticky");
  expect(initial.navPosition, "Back/Next must use sticky positioning, not a guessed fixed offset").toBe("sticky");
  expect(Math.abs(initial.navTop - (initial.rollerBottom + initial.rollerMarginBottom)),
    "Back/Next must sit immediately beneath the actual portal label panel").toBeLessThanOrEqual(3);

  await page.evaluate(() => {
    const main = document.querySelector(".app-shell .main-area");
    window.scrollTo(0, window.scrollY + (main?.getBoundingClientRect().top || 0));
  });
  await page.waitForTimeout(60);
  await page.evaluate(() => window.scrollBy(0, 260));
  await page.waitForTimeout(100);
  const scrolled = await page.evaluate(() => {
    const roller = document.querySelector(".main-area > .desktop-webapp-navigation-roller");
    const nav = document.querySelector(".main-area > .page-back-next-navigation");
    const rollerStyle = getComputedStyle(roller);
    return {
      rollerTop: roller.getBoundingClientRect().top,
      rollerBottom: roller.getBoundingClientRect().bottom,
      rollerMarginBottom: parseFloat(rollerStyle.marginBottom || "0"),
      navTop: nav.getBoundingClientRect().top,
      rollerPosition: rollerStyle.position,
      mainTop: roller.closest(".main-area").getBoundingClientRect().top,
      windowScrollY: window.scrollY,
      viewportWidth: window.innerWidth,
      sidebarDisplay: document.querySelector(".sidebar") ? getComputedStyle(document.querySelector(".sidebar")).display : "missing",
      sidebarTop: document.querySelector(".sidebar")?.getBoundingClientRect().top ?? null,
      sidebarHeight: document.querySelector(".sidebar")?.getBoundingClientRect().height ?? null,
      htmlOverflowX: getComputedStyle(document.documentElement).overflowX,
      bodyOverflowX: getComputedStyle(document.body).overflowX,
      rootOverflowX: getComputedStyle(document.querySelector("#root")).overflowX
    };
  });
  console.log("STICKY_NAV_DIAGNOSTIC", JSON.stringify(scrolled));
  expect(Math.abs(scrolled.rollerTop), "portal label panel must stay at the viewport top while scrolling").toBeLessThanOrEqual(3);
  expect(Math.abs(scrolled.navTop - (scrolled.rollerBottom + scrolled.rollerMarginBottom)),
    "Back/Next must remain directly below the portal label panel while scrolling").toBeLessThanOrEqual(3);
  await page.evaluate(() => window.scrollTo(0, 0));
}

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 }
]) {
  test(`authenticated fundraising and governance portal regression at ${viewport.name} size`, async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(10000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    const externalRequests = [];
    const fixtureFulfilledExternalRequests = new Set();
    const successfulExternalRequests = [];
    const uncaughtErrors = [];
    page.on("pageerror", error => uncaughtErrors.push(error.message));
    page.on("requestfinished", request => {
      const url = new URL(request.url());
      if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1" && !fixtureFulfilledExternalRequests.has(url.href)) successfulExternalRequests.push(url.href);
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return route.continue();
      externalRequests.push(url.href);
      return route.abort();
    });

    await page.route("**/opportunities*", route => {
      fixtureFulfilledExternalRequests.add(route.request().url());
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({count:2,items:[
        {id:"fixture-clean",title:'<a href="https://news.google.com/rss/articles/example">Tanzania Rangeland Funding &amp; Livestock</a>',description:'<p>Skip to main content</p><nav>Home Menu About Us Contact Us</nav><p>Official donor call for Tanzania pastoral communities and sustainable rangeland restoration.</p>',url:"https://donor.example/call",source_url:"https://donor.example",deadline_at:"2027-12-15",call_status:"open",verification_status:"Verified official call"},
        {id:"fixture-pending",title:"Unverified news lead",description:"Pending verification",url:"https://news.example/lead",source_url:"https://news.example",deadline_at:null,call_status:"open",verification_status:"Pending official-call verification"}
      ],hasMore:false,engineRuns:[],engineProvision:[]})});
    });
    await mockLoginContext(page);
    await page.goto("/?adminModule=Grant%20Intelligence%20%26%20Funding%20Opportunities");
    await page.locator('.auth-card input[type="email"]').fill(fixtureEmail);
    await page.locator('.auth-card input[type="password"]').fill(fixturePassword);
    await page.getByRole("button", { name: "Sign In Securely" }).click();
    // A sole-authority emulator administrator should retain the existing direct Administrator pathway;
    // this workflow performs no data-entry writes except confirming Trial for Documents.
    await expect(page.locator(".topbar h2")).toContainText(/Grant Intelligence.*Funding Opportunities/, { timeout: 45000 });
    await expandAllWorkspacePanes(page);

    await assertPortalAndNoOverflow(page, /Grant Intelligence.*Funding Opportunities/, viewport.width);
    await expect(page.getByText("Grant Application Pipeline", { exact: false })).toHaveCount(0);
    await expect(page.getByText("Record submitted and awarded grants", { exact: true })).toHaveCount(0);
    const cleanOpportunityCard = page.locator(".grant-intelligence-portal article").filter({ hasText: "Tanzania Rangeland Funding & Livestock" });
    await expect(cleanOpportunityCard.locator("summary > div:first-child > strong")).toBeVisible();
    await expect(cleanOpportunityCard.locator("summary p")).toContainText("Official donor call for Tanzania pastoral communities and sustainable rangeland restoration.");
    await expect(page.getByText(/Skip to main content|Home Menu|Contact Us/)).toHaveCount(0);
    const openCallCard = page.getByText("Open calls", { exact: true }).locator("..");
    await expect(openCallCard).toContainText("1");
    const pendingOpportunityCard = page.locator(".grant-intelligence-portal article").filter({ hasText: "Unverified news lead" });
    await expect(pendingOpportunityCard.locator("summary > div:first-child > strong")).toHaveText("Unverified news lead");

    await assertStickyPortalNavigation(page);

    // Exercise the real international time pad in the authenticated application shell.
    // It must live in shared Back/Next navigation, never inside the weather forecast panel.
    const pageNavigation = page.locator(".main-area > .page-back-next-navigation");
    const worldTimeToggle = pageNavigation.getByRole("button", { name: "World time" });
    await expect(worldTimeToggle, "World time toggle belongs in the shared Back/Next globalThis.navigator").toBeVisible();
    await expect(page.locator(".live-weather-content .page-back-next-time-pad"),
      "weather forecast must not own the international time popup").toHaveCount(0);
    await expect(page.locator("#irpa-international-time-pad")).toHaveCount(0);
    await worldTimeToggle.click();
    const timePad = page.getByRole("region", { name: "International time pad" });
    await expect(timePad).toBeVisible();
    await expect(pageNavigation.getByRole("button", { name: "Hide world time" })).toHaveAttribute("aria-expanded", "true");
    const expectedWorldCities = [
      "Dar es Salaam", "Nairobi", "Dubai", "London", "Geneva",
      "New York", "Singapore", "Tokyo", "Sydney"
    ];
    await expect(timePad.locator(".live-weather-time-city")).toHaveCount(expectedWorldCities.length);
    for (const city of expectedWorldCities) {
      await expect(timePad.locator(".live-weather-time-city").filter({ has: page.getByText(city, { exact: true }) }),
        `world clock for ${city} should render`).toHaveCount(1);
    }
    const initialDarTime = await timePad.locator(".live-weather-time-city").filter({
      has: page.getByText("Dar es Salaam", { exact: true })
    }).locator("span").textContent();
    await expect.poll(async () => timePad.locator(".live-weather-time-city").filter({
      has: page.getByText("Dar es Salaam", { exact: true })
    }).locator("span").textContent(), {
      timeout: 4000,
      message: "world clocks should refresh while the popup remains open"
    }).not.toBe(initialDarTime);
    const padBounds = await timePad.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
    });
    expect(padBounds.width, "world time pad must have visible width").toBeGreaterThan(0);
    expect(padBounds.left, "world time pad must not overflow the left viewport edge").toBeGreaterThanOrEqual(-1);
    expect(padBounds.right, "world time pad must not overflow the right viewport edge").toBeLessThanOrEqual(viewport.width + 1);
    await expect(page.locator(".live-weather-content .page-back-next-time-pad"),
      "opening world time must not insert popup content into weather forecast").toHaveCount(0);
    await timePad.getByRole("button", { name: "Close international time pad" }).click();
    await expect(timePad).toHaveCount(0);
    await expect(pageNavigation.getByRole("button", { name: "World time" })).toHaveAttribute("aria-expanded", "false");
    // The source registry lives inside a workspace pane; open the actual pane
    // controls before asserting on its nested interactive content.
    await expandAllWorkspacePanes(page);
    await expect(page.getByRole("heading", { name: "Corporate, climate and partnership sources" })).toBeVisible();
    const registryToggle = page.getByRole("button", { name: /Browse source registry/ });
    await expect(registryToggle).toHaveAttribute("aria-expanded", "false");
    await registryToggle.click();
    await expect(page.getByText(/23 of 23 source routes shown/)).toBeVisible();

    for (const [module, heading] of [
      ["Finance Portfolio", /Finance/],
      ["Meeting Room", /Meeting Room/],
      ["Documents", /Documents/],
      ["Resolutions", /Resolutions/],
      ["Voting", /Voting/],
      ["Decisions", /Decisions/],
      ["Grant Intelligence & Funding Opportunities", /Grant Intelligence.*Funding Opportunities/]
    ]) {
      await navigateModule(page, viewport.name, module);
      await assertPortalAndNoOverflow(page, heading, viewport.width);
    }

    // Exercise signing-workflow links where the connected-workflow strip is available; no records are created or signed.
    if (viewport.name !== "mobile") {
      await navigateModule(page, viewport.name, "Documents");
      await page.locator(".module-interlink-bar").getByRole("button", { name: "Signing Workspace" }).click();
      await expect(page.locator(".module-interlink-bar").getByRole("button", { name: "Signing Workspace", exact: true })).toHaveClass(/active/);
      await page.locator(".module-interlink-bar").getByRole("button", { name: "Post-Signature Work" }).click();
      await expect(page.locator(".module-interlink-bar").getByRole("button", { name: "Post-Signature Work", exact: true })).toHaveClass(/active/);
    }

    expect(uncaughtErrors, "uncaught JavaScript errors during portal navigation").toEqual([]);
    expect(successfulExternalRequests, "no external or production request may complete in the isolated fixture").toEqual([]);
    test.info().annotations.push({ type: "network-isolation", description: `Blocked ${externalRequests.length} attempted external request(s); none completed.` });
  });
}

// Every route rendered by the application shell is inspected at three viewport sizes.
// This is a read-only UI regression: the fixture blocks external traffic and creates no records.
function readRegisteredPortalModules() {
  const appSource = readFileSync(new URL("../../src/App.jsx", import.meta.url), "utf8");
  const navStart = appSource.indexOf("const NAV={");
  const navEnd = appSource.indexOf("};const PORTAL_CHILDREN=", navStart);
  const groupsStart = appSource.indexOf("const PORTAL_ROLLER_GROUPS=");
  const groupsEnd = appSource.indexOf(";\nfunction sortNavigationItems", groupsStart);
  if (navStart < 0 || navEnd <= navStart || groupsStart < 0 || groupsEnd <= groupsStart) {
    throw new Error("The application portal registry could not be resolved for browser coverage.");
  }

  // NAV is a literal object whose values are the app's top-level modules. The
  // portal roller registry supplies nested routes used by the same module model.
  const navModules = [...appSource.slice(navStart, navEnd).matchAll(/"([^"\\]+)"/g)]
    .map(match => match[1]);
  const groupsSource = appSource.slice(
    groupsStart + "const PORTAL_ROLLER_GROUPS=".length,
    groupsEnd
  );
  const groups = JSON.parse(groupsSource);
  if (!Array.isArray(groups) || groups.some(group =>
    !Array.isArray(group) || typeof group[0] !== "string" || !Array.isArray(group[1])
  )) {
    throw new Error("The application portal roller registry has an unsupported shape.");
  }
  const nestedModules = groups.flatMap(([parent, children]) => [parent, ...children]);
  const modules = [...new Set([...navModules, ...nestedModules])].filter(Boolean);
  if (!modules.includes("Dashboard") || modules.length < 20) {
    throw new Error("The application portal registry returned an incomplete route set.");
  }
  return modules;
}

const APP_PORTALS = readRegisteredPortalModules();

async function assertSharedReadability(page, module, width) {
  const title = page.locator(".topbar h2");
  await expect(title, `portal heading should render for ${module}`).toBeVisible({ timeout: 30000 });
  await expect(title).not.toHaveText("");
  const workspace = page.locator("[data-active-portal-content]:visible").first();
  await expect(workspace, `active portal content should render for ${module}`).toBeVisible({ timeout: 30000 });
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document, `horizontal overflow in ${module} at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);

  if (module !== "Dashboard") {
    const workspaceBackground = await page.locator(".content-area:not(.dashboard-content-area)")
      .evaluate(el => getComputedStyle(el).backgroundColor);
    expect(workspaceBackground, `shared Procurement-inspired workspace should be applied to ${module}`)
      .toBe("rgb(248, 250, 249)");
  }

  // Lazy-loaded portals may first render a visible shell while their actual workspace mounts.
  // Wait for real, visible portal copy rather than treating that transient shell as a readability failure.
  await expect.poll(async () => workspace.evaluate(root => {
    const candidates = [...root.querySelectorAll(
      ':is(.page, .grant-intelligence-portal) :is(h1, h2, h3, label, table th, p, li, legend, button, table td, [role="heading"])'
    )];
    return candidates.filter(el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.display !== "none" && style.visibility !== "hidden" && (el.textContent || "").trim();
    }).length;
  }), { timeout: 30000, message: `visible portal text should mount for ${module}` }).toBeGreaterThan(0);

  const samples = await workspace.evaluate(root => {
    const candidates = [...root.querySelectorAll(
      ':is(.page, .grant-intelligence-portal) :is(h1, h2, h3, label, table th, p, li, legend, button, table td, [role="heading"])'
    )];
    const visible = candidates.filter(el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0
        && style.display !== "none" && style.visibility !== "hidden"
        && Number(style.opacity || 1) > 0
        && (el.textContent || "").trim();
    });

    const parseColor = value => {
      const match = String(value || "").match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
      if (!match) return null;
      return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
        a: match[4] === undefined ? 1 : Number(match[4])
      };
    };
    const composite = (foreground, background) => {
      const alpha = foreground.a + background.a * (1 - foreground.a);
      if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (foreground.r * foreground.a + background.r * background.a * (1 - foreground.a)) / alpha,
        g: (foreground.g * foreground.a + background.g * background.a * (1 - foreground.a)) / alpha,
        b: (foreground.b * foreground.a + background.b * background.a * (1 - foreground.a)) / alpha,
        a: alpha
      };
    };
    const luminance = color => {
      const channels = [color.r, color.g, color.b].map(value => value / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const contrast = (foreground, background) => {
      const a = luminance(foreground), b = luminance(background);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const renderedBackgrounds = element => {
      const layers = [];
      let node = element;
      while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        const backgroundColor = parseColor(style.backgroundColor);
        const image = style.backgroundImage || "none";
        const gradientStops = image.includes("gradient")
          ? [...image.matchAll(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*[\d.]+)?\s*\)/gi)]
              .map(match => parseColor(match[0])).filter(Boolean)
          : [];
        if ((backgroundColor && backgroundColor.a > 0) || gradientStops.length) {
          layers.push({ backgroundColor, gradientStops });
        }
        node = node.parentElement;
      }

      // Paint the outer backdrop first, then each nearer element's background color
      // and image. Opaque controls override ancestor gradients; translucent layers
      // are composited instead of being treated as fully opaque colors.
      let backgrounds = [{ r: 255, g: 255, b: 255, a: 1 }];
      for (const layer of layers.reverse()) {
        if (layer.backgroundColor && layer.backgroundColor.a > 0) {
          backgrounds = backgrounds.map(background => composite(layer.backgroundColor, background));
        }
        if (layer.gradientStops.length) {
          backgrounds = backgrounds.flatMap(background =>
            layer.gradientStops.map(stop => composite(stop, background))
          );
        }
      }
      return backgrounds.filter(background => background.a > 0);
    };
    const rgbLabel = color => "rgb(" + [color.r, color.g, color.b].map(Math.round).join(", ") + ")";

    return visible.map(el => {
      const foreground = parseColor(getComputedStyle(el).color);
      const backgrounds = renderedBackgrounds(el);
      const ratios = foreground && backgrounds.length
        ? backgrounds.map(background => contrast(composite(foreground, background), background))
        : [];
      const ratio = ratios.length ? Math.min(...ratios) : null;
      return {
        tag: el.tagName,
        text: (el.textContent || "").trim().slice(0, 50),
        fg: foreground ? rgbLabel(foreground) : "unknown",
        bg: backgrounds.map(rgbLabel).join(" / ") || "unknown background",
        ratio
      };
    });
  });
  expect(samples.length, `portal should render visible text for readability checks in ${module}`).toBeGreaterThan(0);
  for (const sample of samples) {
    if (sample.ratio !== null) {
      expect(sample.ratio, `low text contrast in ${module}: ${sample.tag} "${sample.text}" (${sample.fg} on ${sample.bg})`)
        .toBeGreaterThanOrEqual(4.5);
    }
  }
}

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 }
]) {
  test(`all registered portal workspaces retain readability at ${viewport.name} size`, async ({ page }) => {
    test.setTimeout(240000);
    page.setDefaultTimeout(10000);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const externalRequests = [];
    const completedExternalRequests = [];
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("requestfinished", request => {
      const url = new URL(request.url());
      if (!["localhost", "127.0.0.1"].includes(url.hostname)) completedExternalRequests.push(url.href);
    });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
      externalRequests.push(url.href);
      return route.abort();
    });

    await mockLoginContext(page);
    await page.goto("/?adminModule=" + encodeURIComponent("Grant Intelligence & Funding Opportunities"));
    await page.locator('.auth-card input[type="email"]').fill(fixtureEmail);
    await page.locator('.auth-card input[type="password"]').fill(fixturePassword);
    await page.getByRole("button", { name: "Sign In Securely" }).click();
    await expect(page.locator(".topbar h2")).toContainText(/Grant Intelligence.*Funding Opportunities/, { timeout: 45000 });

    for (const module of APP_PORTALS) {
      await page.goto("/?adminModule=" + encodeURIComponent(module));
      await expect(page.locator(".topbar h2")).toBeVisible({ timeout: 30000 });
      await expect(page.locator("[data-active-portal-content]:visible").first()).toBeVisible({ timeout: 30000 });
      await expandAllWorkspacePanes(page);
      await assertSharedReadability(page, module, viewport.width);
    }

    expect(completedExternalRequests, "isolated browser test must not complete external/production requests").toEqual([]);
    expect(pageErrors, "no uncaught runtime errors across the portal sweep").toEqual([]);
    test.info().annotations.push({
      type: "coverage",
      description: `Inspected ${APP_PORTALS.length} portal routes at ${viewport.width}px; blocked ${externalRequests.length} external requests.`
    });
  });
}

const primaryAdminFixtureEmail = "irpa-primary-admin-fixture@example.test";
const primaryAdminFixturePassword = "FixtureOnly-Primary-Admin-2026!";

test("primary administrator custom claim signs in and reaches every registered portal without an adminProfiles record", async ({ page }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const completedExternalRequests = [];
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.on("requestfinished", request => {
    const url = new URL(request.url());
    if (!["localhost", "127.0.0.1"].includes(url.hostname)) completedExternalRequests.push(url.href);
  });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (["localhost", "127.0.0.1"].includes(url.hostname)) return route.continue();
    return route.abort();
  });

  await page.goto("/?adminModule=Dashboard");
  await page.locator('.auth-card input[type="email"]').fill(primaryAdminFixtureEmail);
  await page.locator('.auth-card input[type="password"]').fill(primaryAdminFixturePassword);
  await page.getByRole("button", { name: "Sign In Securely" }).click();
  await expect(page.locator(".topbar h2")).toContainText("Dashboard", { timeout: 45000 });
  await expect(page.locator(".auth-card")).toBeHidden();

  for (const module of APP_PORTALS) {
    await page.goto("/?adminModule=" + encodeURIComponent(module));
    const title = page.locator(".topbar h2");
    await expect(title, `primary administrator should reach the ${module} portal`).toBeVisible({ timeout: 30000 });
    await expect(title).not.toHaveText("");
    await expect(page.locator("[data-active-portal-content]:visible").first(),
      `active portal content should render for ${module}`).toBeVisible({ timeout: 30000 });
  }

  expect(completedExternalRequests, "primary-admin emulator fixture must not complete external/production requests").toEqual([]);
  expect(pageErrors, "primary-admin portal sweep must not produce uncaught runtime errors").toEqual([]);
});


// Documents pathway canary UI coverage uses the actual portal entry points.
async function signInDocumentsFixture(page) {
  await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(() => {
    globalThis.sessionStorage.setItem("irpaDataEnvironment","TRIAL");
    globalThis.sessionStorage.setItem("irpaDataEnvironmentTarget","Documents");
    globalThis.sessionStorage.setItem("irpaActualDataAccessVerified","false");
  });
  await mockLoginContext(page);
  await page.goto("/?adminModule=Documents");
  await page.locator('.auth-card input[type="email"]').fill(fixtureEmail);
  await page.locator('.auth-card input[type="password"]').fill(fixturePassword);
  await page.getByRole("button",{name:"Sign In Securely"}).click();
  await expect(page.locator(".topbar h2")).toContainText("Documents",{timeout:45000});
  await expect(page.locator(".document-lifecycle-module h2")).toHaveText("Documents Workspace",{timeout:45000});
  const fieldGate=page.locator("[data-irpa-field-gate]");
  if(await fieldGate.count()){
    await fieldGate.getByRole("radio",{name:/Documents, correspondence and files/}).check();
    await fieldGate.getByRole("radio",{name:/Trial data/}).check();
    await fieldGate.getByRole("button",{name:"Confirm environment and continue"}).click();
    await expect(fieldGate).toHaveCount(0);
  }
}

async function exerciseDocumentsV2Fallback(page, scenario) {
  const sharedCalls = [];
  const legacyCalls = [];
  await page.route("**/api/shared-documents/list", async route => route.fulfill({
    status:404,contentType:"application/json",
    body:JSON.stringify({ok:false,code:"SHARED_DOCUMENT_PATHWAY_NOT_IN_CANARY"})
  }));
  await page.route("**/api/shared-documents/upload", async route => {
    sharedCalls.push(route.request().postDataJSON());
    await route.fulfill({status:404,contentType:"application/json",
      body:JSON.stringify({ok:false,code:"SHARED_DOCUMENT_PATHWAY_NOT_IN_CANARY"})});
  });
  await page.route("**/api/document-lifecycle/list", async route => route.fulfill({
    status:200,contentType:"application/json",body:JSON.stringify({ok:true,documents:[]})
  }));
  await page.route("**/api/document-lifecycle/upload", async route => {
    legacyCalls.push(route.request().postDataJSON());
    await route.fulfill({status:201,contentType:"application/json",
      body:JSON.stringify({ok:true,documentId:"LIFE-BROWSER-FIXTURE",reference:"IRPA-DOC-BROWSER",status:"WORKING",requestId:"browser-fixture-request"})});
  });
  await signInDocumentsFixture(page);
  await expandAllWorkspacePanes(page);
  const moduleHeader=page.locator(".document-lifecycle-module > .panel");
  await moduleHeader.getByRole("button",{name:"Upload Document",exact:true}).click();
  const fieldGate=page.locator("[data-irpa-field-gate]");
  if(await fieldGate.count()){
    await expect(fieldGate).toBeVisible();
    await fieldGate.getByRole("radio",{name:/Documents, correspondence and files/}).check();
    await fieldGate.getByRole("radio",{name:/Trial data/}).check();
    await fieldGate.getByRole("button",{name:"Confirm environment and continue"}).click();
    await expect(fieldGate).toHaveCount(0);
  }
  await expect(page.locator(".shared-document-pathway")).toBeVisible({timeout:15000});
  const form=page.locator(".shared-document-pathway form");
  await form.locator("input").nth(0).fill("Documents pathway browser fixture");
  await form.locator("select").nth(0).selectOption(scenario.documentType);
  await form.locator("select").nth(1).selectOption(scenario.archiveCategory);
  await form.locator("select").nth(2).selectOption(scenario.classification);
  await form.locator('input[type="file"]').setInputFiles({
    name:"ZZ-TEST-DOC-browser.pdf",mimeType:"application/pdf",
    buffer:Buffer.from("%PDF-1.4\\n1 0 obj<</Type/Catalog>>endobj\\n%%EOF\\n")
  });
  await form.getByRole("button",{name:"Upload with shared pathway"}).click();
  await expect.poll(()=>sharedCalls.length,{timeout:20000}).toBe(1);
  await expect.poll(()=>legacyCalls.length,{timeout:20000}).toBe(1);
  expect(legacyCalls[0].documentType).toBe(scenario.documentType);
  expect(legacyCalls[0].archiveCategory).toBe(scenario.archiveCategory);
  expect(legacyCalls[0].classification).toBe(scenario.classification);
  expect(legacyCalls[0].recordOrigin).toBe("TRIAL");
}

test("Documents portal Document Lifecycle upload falls back to the legacy route for a non-canary identity",async({page})=>{
  await exerciseDocumentsV2Fallback(page,{documentType:"Other",archiveCategory:"Administrative Documents",classification:"Internal"});
});

test("Documents portal Research Archive selection falls back to the legacy route for a non-canary identity",async({page})=>{
  await exerciseDocumentsV2Fallback(page,{documentType:"Research Archive",archiveCategory:"Research Documents",classification:"Confidential"});
});

test("Policies and Strategic Plans portal uses its actual legacy controlled-upload entry point",async({page})=>{
  const legacyCalls=[];
  const sharedCalls=[];
  await page.route("**/api/shared-documents/upload",async route=>{
    sharedCalls.push(route.request().postDataJSON());
    await route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({ok:false,code:"SHARED_DOCUMENT_PATHWAY_NOT_IN_CANARY"})});
  });
  await page.route("**/api/document-lifecycle/list",async route=>route.fulfill({
    status:200,contentType:"application/json",body:JSON.stringify({ok:true,documents:[]})
  }));
  await page.route("**/api/document-lifecycle/upload",async route=>{
    legacyCalls.push(route.request().postDataJSON());
    await route.fulfill({status:201,contentType:"application/json",body:JSON.stringify({ok:true,documentId:"POLICY-BROWSER-FIXTURE",status:"WORKING"})});
  });
  await signInDocumentsFixture(page);
  await page.getByRole("button",{name:"Policies and Strategic Plan Portal",exact:true}).click();
  await expect(page.locator(".policies-strategic-plan-portal h2")).toHaveText("Policies and Strategic Plan Portal",{timeout:30000});
  await expandAllWorkspacePanes(page);
  const header=page.locator(".policies-strategic-plan-portal > .panel").first();
  await header.getByRole("button",{name:"Upload Document",exact:true}).click();
  const policyGate=page.locator("[data-irpa-field-gate]");
  if(await policyGate.count()){
    await policyGate.getByRole("radio",{name:/Documents, correspondence and files/}).check();
    await policyGate.getByRole("radio",{name:/Trial data/}).check();
    await policyGate.getByRole("button",{name:"Confirm environment and continue"}).click();
    await expect(policyGate).toHaveCount(0);
  }
  const form=page.locator(".policies-strategic-plan-portal form");
  await expect(form.getByRole("heading",{name:"Upload a Policy or Strategic Plan"})).toBeVisible();
  // Opening Upload Document mounts a new nested form pane after the portal's
  // initial expansion pass. Expand that new pane before interacting with it.
  await expandAllWorkspacePanes(page);
  await form.locator("#irpa-policy-kind").selectOption("Strategic Plan");
  await form.locator("#irpa-policy-title").selectOption("IRPA Strategic Plan");
  await form.locator("#irpa-policy-file").setInputFiles({
    name:"ZZ-TEST-POLICY-browser.pdf",mimeType:"application/pdf",
    buffer:Buffer.from("%PDF-1.4\\n1 0 obj<</Type/Catalog>>endobj\\n%%EOF\\n")
  });
  await form.getByRole("button",{name:"Upload Working Document"}).click();
  await expect.poll(()=>legacyCalls.length,{timeout:20000}).toBe(1);
  expect(sharedCalls).toHaveLength(0);
  expect(legacyCalls[0].documentType).toBe("Policy and Strategic Plan");
  expect(legacyCalls[0].archiveCategory).toBe("Policies and Strategic Plans");
  expect(legacyCalls[0].classification).toBe("Confidential");
});
