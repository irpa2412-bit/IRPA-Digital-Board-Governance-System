import { normalizeGatewayAuthority } from "../signatureAuthority.mjs";

async function deny(context, user, reasonCode, message) {
  const event = {
    userUid: String(user?.uid || ""),
    action: "STAMP_AUTHORIZATION_DENIED",
    reasonCode,
    timestamp: context.clock().toISOString()
  };
  await context.audit.write("stamp-denied-" + context.id(), event);
  return Response.json({ ok: false, error: message, code: reasonCode }, { status: 403 });
}

export async function handleElectronicStampRoute(request, context) {
  if (!context || typeof context.authenticate !== "function" ||
      typeof context.verifyExecutiveDirector !== "function" ||
      typeof context.verifyStampSessionAuthority !== "function") {
    return Response.json({ ok: false, error: "Electronic stamp authorization context is unavailable." }, { status: 503 });
  }
  const user = await context.authenticate(request);
  const sessionId = String(request.headers.get("x-irpa-session-id") || "").trim();
  if (!sessionId) return deny(context, user, "STAMP_ED_AUTHORITY_REQUIRED", "Select your access authority first.");
  const sessionAuthority = await context.verifyStampSessionAuthority(user, sessionId);
  if (normalizeGatewayAuthority(sessionAuthority?.authorityRole) !== "executive director") {
    return deny(context, user, "STAMP_ED_AUTHORITY_REQUIRED", "Select your access authority first.");
  }
  let resolution;
  try {
    resolution = await context.verifyExecutiveDirector(user);
  } catch {
    return deny(context, user, "STAMP_ED_ROLE_REQUIRED", "No Executive Director role resolved for this account.");
  }
  if (normalizeGatewayAuthority(resolution?.authorityRole) !== "executive director") {
    return deny(context, user, "STAMP_ED_ROLE_REQUIRED", "No Executive Director role resolved for this account.");
  }
  return Response.json({ ok: false, error: "Electronic stamp module is not installed." }, { status: 501 });
}
