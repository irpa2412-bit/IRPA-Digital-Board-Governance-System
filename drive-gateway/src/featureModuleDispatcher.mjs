import { handleWordSigningRoute } from "./word-signing/router.mjs";
import { handleElectronicStampRoute } from "./electronic-stamp/router.mjs";

const MODULES = [
  { prefix: "/api/word-signing", flag: "WORD_SIGNING_MODULE_ENABLED", handle: handleWordSigningRoute },
  { prefix: "/api/electronic-stamp", flag: "ELECTRONIC_STAMP_MODULE_ENABLED", handle: handleElectronicStampRoute }
];

export async function dispatchFeatureModule(request, env, pathname = new URL(request.url).pathname) {
  const module = MODULES.find(item => pathname === item.prefix || pathname.startsWith(item.prefix + "/"));
  if (!module) return null;
  if (env[module.flag] !== "true") return new Response(null, { status: 404 });
  try {
    return await module.handle(request, env);
  } catch (error) {
    return Response.json({
      error: "FEATURE_MODULE_ERROR",
      module: module.prefix,
      message: String(error?.message || "Module request failed").slice(0, 240)
    }, { status: 500 });
  }
}

export function featureModuleRoutePrefixes() {
  return MODULES.map(({ prefix }) => prefix);
}
