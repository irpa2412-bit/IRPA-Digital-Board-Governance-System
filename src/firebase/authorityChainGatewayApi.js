import { auth } from "./config";
import { getGoogleDriveGatewayUrl } from "./gatewayUrl";

export async function requestAuthorityChainInquiry(payload) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before requesting cross-portal authority context.");
  const token = await user.getIdToken();
  if (!token) throw new Error("A verified Firebase ID token is required.");
  let sessionId = "";
  try { sessionId = String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId") || "").trim(); } catch {}
  const response = await fetch(getGoogleDriveGatewayUrl() + "/api/integration/authority-chain/inquiry", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      ...(sessionId ? { "x-irpa-access-session": sessionId } : {})
    },
    body: JSON.stringify({ ...payload, correlationId: payload.correlationId || crypto.randomUUID() })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) {
    const error = new Error(result.error || "Gateway authority-chain inquiry failed.");
    error.code = result.reasonCode || "AUTHORITY_CHAIN_FAILED";
    error.status = response.status;
    throw error;
  }
  return result.result;
}

async function appointmentGatewayRequest({ method = "GET", personUid = "", appointmentUid = "", body = null } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in before managing appointment records.");
  const token = await user.getIdToken();
  if (!token) throw new Error("A verified Firebase ID token is required.");
  let sessionId = "";
  try { sessionId = String(window.sessionStorage.getItem("irpaAccessAuthoritySessionId") || "").trim(); } catch {}
  const path = appointmentUid
    ? "/api/admin-profile/appointments/" + encodeURIComponent(appointmentUid) + "/revoke"
    : "/api/admin-profile/appointments";
  const url = getGoogleDriveGatewayUrl() + path + (method === "GET" && personUid ? "?personUid=" + encodeURIComponent(personUid) : "");
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
      ...(sessionId ? { "x-irpa-access-session": sessionId } : {})
    },
    ...(method !== "GET" ? { body: JSON.stringify(body || { personUid }) } : {})
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok !== true) {
    const error = new Error(result.error || "Gateway appointment request failed.");
    error.code = result.reasonCode || "APPOINTMENT_REQUEST_FAILED";
    error.status = response.status;
    throw error;
  }
  return result;
}

export async function getAdministrativeAppointments(personUid) {
  return appointmentGatewayRequest({ method: "GET", personUid });
}
export async function createAdministrativeAppointment(appointment) {
  return appointmentGatewayRequest({ method: "POST", body: appointment });
}
export async function revokeAdministrativeAppointment(personUid, appointmentUid) {
  return appointmentGatewayRequest({ method: "POST", personUid, appointmentUid, body: { personUid } });
}
