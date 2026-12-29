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
  const independentVisualAudit = process.env.VITE_IRPA_VISUAL_AUDIT === "true";
  if (independentVisualAudit && !authenticatedBrowserFixture) throw new Error("Independent visual audit requires Firebase emulator mode.");
  if (independentVisualAudit && !/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(configuredGatewayUrl)) throw new Error("Independent visual audit refuses any non-localhost Gateway target.");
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
    // The authenticated browser fixture uses a same-origin local proxy to the
    // production Gateway. This avoids changing the production CORS allowlist.
    preview: authenticatedBrowserFixture && !independentVisualAudit ? {
      proxy: {
        "/__irpa_gateway": {
          target: PRODUCTION_GATEWAY_URL,
          changeOrigin: true,
          rewrite: path => path.startsWith("/__irpa_gateway") ? path.slice("/__irpa_gateway".length) : path
        }
      }
    } : undefined
  };
});
