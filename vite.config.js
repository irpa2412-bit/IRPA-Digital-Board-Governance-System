import { defineConfig } from "vite";
import { resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import react from "@vitejs/plugin-react";

const STAGING_PROJECT_ID = "irpa-dbg-staging-a73ec";
const STAGING_GATEWAY_URL = "https://irpa-google-drive-gateway-staging.irpa-governance.workers.dev";
const PRODUCTION_GATEWAY_URL = "https://irpa-google-drive-gateway.irpa-governance.workers.dev";

export default defineConfig(({ mode }) => {
  const stagingBuild = mode === "staging" ||
    process.env.VITE_IRPA_ENVIRONMENT === "staging" ||
    process.env.VITE_FIREBASE_PROJECT_ID === STAGING_PROJECT_ID;
  const configuredGatewayUrl = String(process.env.VITE_GOOGLE_DRIVE_GATEWAY_URL || "").trim();
  const authenticatedBrowserFixture = process.env.VITE_USE_FIREBASE_EMULATORS === "true";
  const assetBuildId = String(process.env.GITHUB_SHA || process.env.VITE_BUILD_COMMIT || process.env.VITE_BUILD_STAMP || "local")
    .replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12);
  const fixtureInputs = authenticatedBrowserFixture
    ? {
        input: {
          main: resolve(process.cwd(), "index.html"),
          signatureTypePaletteHarness: resolve(process.cwd(), "tests/browser/signature-type-palette-harness.html"),
          structuredPaymentSheetHarness: resolve(process.cwd(), "tests/browser/structured-payment-sheet-harness.html"),
          fundraisingRegistryHarness: resolve(process.cwd(), "tests/browser/fundraising-registry-harness.html"),
          paymentSheetSigningHarness: resolve(process.cwd(), "tests/browser/payment-sheet-signing-harness.html")
        }
      }
    : {};

  if (stagingBuild && !configuredGatewayUrl) {
    throw new Error("Refusing staging build: VITE_GOOGLE_DRIVE_GATEWAY_URL is required.");
  }
  if (stagingBuild && configuredGatewayUrl !== STAGING_GATEWAY_URL) {
    throw new Error("Refusing staging build: VITE_GOOGLE_DRIVE_GATEWAY_URL must point to the isolated staging gateway.");
  }

  return {
    define: {
      "import.meta.env.VITE_IRPA_STAGING_BUILD": JSON.stringify(String(stagingBuild)),
      "import.meta.env.VITE_BUILD_STAMP": JSON.stringify(process.env.GITHUB_SHA || process.env.VITE_BUILD_STAMP || "local"),
      "import.meta.env.VITE_IRPA_DEFAULT_GATEWAY_URL": JSON.stringify(stagingBuild ? STAGING_GATEWAY_URL : PRODUCTION_GATEWAY_URL),
      "__IRPA_STAGING_BUILD__": JSON.stringify(stagingBuild),
      "__IRPA_DEFAULT_GATEWAY_URL__": JSON.stringify(stagingBuild ? STAGING_GATEWAY_URL : PRODUCTION_GATEWAY_URL)
    },
    plugins: [react(), {
      name: "irpa-isolated-gateway-fixture",
      configurePreviewServer(server) {
        if (!authenticatedBrowserFixture) return;
        server.middlewares.use((req, res, next) => {
          const requestUrl = new URL(req.url || "/", "http://127.0.0.1");
          if (!requestUrl.pathname.startsWith("/__irpa_gateway/")) return next();
          const path = requestUrl.pathname.slice("/__irpa_gateway".length);
          const send = (status, body) => {
            res.statusCode = status;
            res.setHeader("content-type", "application/json");
            res.setHeader("cache-control", "no-store");
            res.end(JSON.stringify(body));
          };
          if (path === "/api/auth/password-attempt-state" || path === "/api/auth/password-attempt-clear") {
            if (req.method !== "POST") return send(405, { ok: false, error: "Method not allowed." });
            return send(200, { ok: true, allowed: true, attemptsRemaining: 3, stage: "FIRST" });
          }
          if (path === "/api/invitations/session-state") {
            if (req.method !== "POST") return send(405, { ok: false, error: "Method not allowed." });
            return send(401, { ok: false, error: "No invitation session in isolated browser fixture." });
          }
          // The general authenticated governance fixture is not an ED/delegate
          // authoriser or an active Member/Employee payment-sheet requester.
          // Return the real deny-state contract instead of a misleading 501
          // "fixture missing" response when Signature Platform mounts.
          if (path === "/api/payment-sheets/palette-access") {
            return send(403, { ok: false, allowed: false, error: "An active IRPA Member or Employee register identity is required to initiate a Payment Sheet.", code: "PAYMENT_SHEET_PALETTE_ACCESS_REQUIRED" });
          }
          if (path === "/api/payment-sheets/authorisation-tasks" || (path.startsWith("/api/payment-sheets/") && path.endsWith("/authoriser/open"))) {
            return send(403, { ok: false, error: "No authorisation items are assigned to this account: only the current Executive Director or an active ED delegate can decide signed Payment Sheet rows.", code: "PAYMENT_SHEET_AUTHORITY_REQUIRED" });
          }
          if (path !== "/api/finance/portfolio/access") {
            return send(501, { ok: false, error: "No local Gateway fixture is registered for this route.", code: "LOCAL_GATEWAY_FIXTURE_NOT_FOUND" });
          }
          if (req.method !== "GET") return send(405, { ok: false, error: "Method not allowed." });
          const token = String(req.headers.authorization || "").replace(/^Bearer\\s+/i, "");
          let claims = {};
          try {
            const payload = token.split(".")[1] || "";
            claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
          } catch {}
          const uid = String(claims.user_id || claims.sub || "").trim();
          const email = String(claims.email || "").trim().toLowerCase();
          if (!uid || !email) return send(401, { ok: false, allowed: false, error: "Authentication is required." });
          const identity = email.replace(/[^a-z0-9]/g, "");
          if (identity.includes("executivedirector")) {
            return send(200, { ok: true, allowed: true, financeStaff: false, readOnly: true, roles: ["Executive Director"], registerSources: ["employees"], identityResolution: "ISOLATED_TEST_FIXTURE" });
          }
          if (identity.includes("internaloversight")) {
            return send(200, { ok: true, allowed: true, financeStaff: false, readOnly: true, roles: ["Director Internal Oversight"], registerSources: ["employees"], identityResolution: "ISOLATED_TEST_FIXTURE" });
          }
          if (identity.includes("finance") || identity.includes("account")) {
            return send(200, { ok: true, allowed: true, financeStaff: true, readOnly: false, roles: ["Finance Officer"], registerSources: ["employees"], identityResolution: "ISOLATED_TEST_FIXTURE" });
          }
          return send(403, { ok: false, allowed: false, financeStaff: false, error: "The isolated test identity has no Finance register role.", code: "FINANCE_REGISTER_ROLE_REQUIRED" });
        });
      }
    }, {
      name: "irpa-commit-keyed-service-worker",
      closeBundle() {
        const workerPath = resolve(process.cwd(), "dist/sw.js");
        const source = readFileSync(workerPath, "utf8");
        if (!source.includes("__IRPA_BUILD_COMMIT__")) throw new Error("Service worker build-key placeholder is missing.");
        writeFileSync(workerPath, source.replaceAll("__IRPA_BUILD_COMMIT__", assetBuildId));
      }
    }],
    resolve: {
      alias: {
        "firebase/storage": "/src/firebase/signatureStorage.js"
      }
    },
    // Prebundle the PDF.js worker in the isolated authenticated browser fixture.
    // This prevents Vite from optimizing it on first page load and reloading the
    // browser context while the payment-sheet raster-mask assertions are running.
    optimizeDeps: authenticatedBrowserFixture ? {
      include: [
        "firebase/functions",
        "firebase/messaging",
        "livekit-client",
        "xlsx",
        "jszip",
        "mammoth",
        "dompurify",
        "pptx-viewer",
        "pdfjs-dist/build/pdf.worker.min.mjs"
      ]
    } : undefined,
    build: {
      minify: process.env.VITE_DIAGNOSTIC_UNMINIFIED === "true" ? false : "esbuild",
      sourcemap: process.env.VITE_DIAGNOSTIC_UNMINIFIED === "true",
      rollupOptions: {
        ...fixtureInputs,
        output: {
          entryFileNames: `assets/[name]-${assetBuildId}-[hash].js`,
          chunkFileNames: `assets/[name]-${assetBuildId}-[hash].js`,
          assetFileNames: `assets/[name]-${assetBuildId}-[hash][extname]`
        }
      }
    },
    server: { port: 5173 },
// The authenticated browser fixture must never proxy to a production or staging Gateway.
    // Payment/document routes are fulfilled by Playwright fixtures; the Finance access route
    // is served by the local-only middleware above. Unknown Gateway paths fail closed.
    preview: authenticatedBrowserFixture ? {} : undefined
  };
});
