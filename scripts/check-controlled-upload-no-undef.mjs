import { readFile } from "node:fs/promises";
const worker = await readFile(new URL("../drive-gateway/src/index.js", import.meta.url), "utf8");
const frontend = await readFile(new URL("../src/firebase/signatureStorage.js", import.meta.url), "utf8");
function functionSource(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) throw new Error("Required upload function not found: " + signature);
  const end = source.indexOf("\nasync function ", start + signature.length);
  if (end < 0) throw new Error("Could not bound upload function: " + signature);
  return source.slice(start, end);
}
for (const signature of [
  "async function upload(request, env) {",
  "async function uploadControlledDocument(request, env) {",
  "async function controlledDocumentUploadPolicyCheck(request, env) {"
]) {
  const body = functionSource(worker, signature);
  if (/\badminToken\b/.test(body)) throw new Error("no-undef build check: adminToken is out of scope in " + signature);
  if (!/getInstitutionalProfileForUser\(env, claims, claims\.token\)/.test(body)) throw new Error("no-undef build check: upload identity lookup must use claims.token in " + signature);
}
const registrationNumber = functionSource(worker, "async function sendRegistrationNumber(request, env) {");
if (/\badminToken\b/.test(registrationNumber) || !/claims\.token/.test(registrationNumber)) {
  throw new Error("no-undef build check: registration-number profile reads must use claims.token");
}
if (/\badminToken\b/.test(frontend)) throw new Error("no-undef build check: frontend signatureStorage must not reference adminToken");
