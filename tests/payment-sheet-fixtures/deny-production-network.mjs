import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";

if (process.env.IRPA_PAYMENT_SHEET_TEST_ISOLATION !== "1") {
  throw new Error("IRPA_PAYMENT_SHEET_TEST_ISOLATION must be explicitly enabled.");
}

const BLOCKED_SUFFIXES = [
  ".workers.dev",
  ".web.app",
  ".firebaseapp.com",
  ".firebaseio.com",
  ".cloudfunctions.net"
];
const BLOCKED_HOSTS = new Set([
  "workers.dev",
  "web.app",
  "firebaseapp.com",
  "firebaseio.com",
  "cloudfunctions.net",
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebasestorage.googleapis.com",
  "api.cloudflare.com",
  "mail.irpa.or.tz"
]);
const SMTP_PORTS = new Set([25, 465, 587, 2525]);

function isProductionHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  return BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix));
}

function rejectProductionTarget(hostname, port, transport) {
  if (isProductionHost(hostname) || SMTP_PORTS.has(Number(port))) {
    const error = new Error("IRPA_TEST_PRODUCTION_NETWORK_BLOCKED: " + transport + " to " + String(hostname || "unknown host") + ":" + String(port || ""));
    error.code = "IRPA_TEST_PRODUCTION_NETWORK_BLOCKED";
    throw error;
  }
}

function targetFromArgs(args) {
  const first = args[0];
  const second = args[1];
  if (typeof first === "number") return {hostname:typeof second === "string" ? second : "localhost",port:first};
  if (first instanceof URL) return {hostname:first.hostname,port:first.port || (first.protocol === "https:" ? 443 : 80)};
  if (typeof first === "string" && /^[a-z][a-z0-9+.-]*:\/\//i.test(first)) {
    const url = new URL(first);
    return {hostname:url.hostname,port:url.port || (url.protocol === "https:" ? 443 : 80)};
  }
  const options = first && typeof first === "object" ? first : second && typeof second === "object" ? second : {};
  return {
    hostname: options.hostname || options.host || "localhost",
    port: options.port || (options.protocol === "https:" ? 443 : 80)
  };
}

const originalFetch = globalThis.fetch;
if (typeof originalFetch === "function") {
  globalThis.fetch = function(input, init) {
    const raw = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    const url = new URL(raw);
    rejectProductionTarget(url.hostname, url.port || (url.protocol === "https:" ? 443 : 80), "fetch");
    return originalFetch.call(this, input, init);
  };
}

for (const module of [http, https]) {
  for (const method of ["request", "get"]) {
    const original = module[method];
    module[method] = function(...args) {
      const target = targetFromArgs(args);
      rejectProductionTarget(target.hostname, target.port, method.toUpperCase());
      return original.apply(this, args);
    };
  }
}

const originalNetConnect = net.connect;
net.connect = function(...args) {
  const target = targetFromArgs(args);
  rejectProductionTarget(target.hostname, target.port, "TCP");
  return originalNetConnect.apply(this, args);
};

const originalTlsConnect = tls.connect;
tls.connect = function(...args) {
  const target = targetFromArgs(args);
  rejectProductionTarget(target.hostname, target.port, "TLS");
  return originalTlsConnect.apply(this, args);
};

process.env.IRPA_PAYMENT_SHEET_TEST_ISOLATION_ACTIVE = "1";
