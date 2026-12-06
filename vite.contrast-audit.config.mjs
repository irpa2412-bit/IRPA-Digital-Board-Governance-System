import { defineConfig, mergeConfig } from "vite";
import baseConfig from "./vite.config.js";

// This config is used only by the contrast-audit workflow. It substitutes the
// auth observer in Vite's served module response; src/firebase/auth.js is never edited.
function contrastAuditAuthPlugin() {
  return {
    name: "irpa-contrast-audit-auth-fixture",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.split("?")[0].replaceAll("\\\\", "/");
      if (normalized.endsWith("/src/firebase/config.js")) {
        const target = "export const auth=getAuth(app);";
        if (!code.includes(target)) {
          throw new Error("Contrast audit could not locate the Firebase auth instance export.");
        }
        return {
          code: code.replace(
            target,
            'export const auth=getAuth(app); if (typeof window !== "undefined") { try { Object.defineProperty(auth, "currentUser", { configurable: true, get: () => window.__IRPA_CONTRAST_AUDIT__?.user || null }); window.__IRPA_CONTRAST_AUTH_INSTANCE__ = auth.currentUser === window.__IRPA_CONTRAST_AUDIT__?.user; } catch (e) { window.__IRPA_CONTRAST_AUTH_INSTANCE__ = false; } }'
          ),
          map: null
        };
      }
      if (!normalized.endsWith("/src/firebase/auth.js")) return null;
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
  };
}

export default defineConfig(({ mode }) => mergeConfig(baseConfig({ mode }), {
  plugins: [contrastAuditAuthPlugin()],
  optimizeDeps: {
    include: ["firebase/messaging", "xlsx", "jszip", "mammoth", "dompurify", "pptx-viewer"]
  },
  server: { host: "127.0.0.1", port: 4173, strictPort: true }
}));
