import { defineConfig, mergeConfig } from "vite";
import baseConfig from "./vite.config.js";

// This config is used only by the contrast-audit workflow. Production source files
// are not edited; only their Vite-served module responses are transformed.
function contrastAuditAuthPlugin() {
  return {
    name: "irpa-contrast-audit-auth-fixture",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.split("?")[0].replaceAll("\\\\", "/");
      if (normalized.endsWith("/src/firebase/auth.js")) {
        const target = "return onAuthStateChanged(auth, callback);";
        if (!code.includes(target)) {
          throw new Error("Contrast audit could not locate observeAuthState in the Vite source module.");
        }
        return {
          code: code.replace(
            target,
            "window.__IRPA_CONTRAST_AUTH_OBSERVER__ = true; queueMicrotask(() => callback(window.__IRPA_CONTRAST_AUDIT__?.user || null)); return () => {};"
          ),
          map: null
        };
      }
      // App modules that read auth.currentUser directly need the same synthetic
      // identity as the observer. Do not override Firebase Auth's internal
      // currentUser property: Firebase SDK lifecycle methods require a real UserImpl.
      if (normalized.includes("/src/") && !normalized.endsWith("/src/firebase/config.js") && /\\bauth\\.currentUser\\b/.test(code)) {
        return {
          code: "window.__IRPA_CONTRAST_AUTH_CONSUMERS__ = true;\\n" + code.replace(
            /\\bauth\\.currentUser\\b/g,
            "(window.__IRPA_CONTRAST_AUDIT__?.user || auth.currentUser)"
          ),
          map: null
        };
      }
      return null;
    }
  };
}

export default defineConfig(({ mode }) => mergeConfig(baseConfig({ mode }), {
  plugins: [contrastAuditAuthPlugin()],
  optimizeDeps: {
    include: ["firebase/messaging", "xlsx", "jszip", "mammoth", "dompurify", "pptx-viewer"]
  },
  server: { host: "127.0.0.1", port: 4173, strictPort: true }
}));
