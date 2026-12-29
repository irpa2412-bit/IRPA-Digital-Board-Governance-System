const managed = new Map([
  ["DRIVE_KV", { type: "kv_namespace" }],
  ["ESIGN_DO", { type: "durable_object_namespace", className: "EsignRecordDurableObject" }],
  ["EXTERNAL_FORM_DO", { type: "durable_object_namespace", className: "ExternalFormDeliveryDurableObject" }],
  ["PAYMENT_SHEET_PROCESSOR", { type: "durable_object_namespace", className: "PaymentSheetProcessingDurableObject" }],
  ["FIREBASE_SERVICE_ACCOUNT", {
    type: "secrets_store_secret",
    storeId: "27d6d55c4704412bba09a56d1a999435",
    secretName: "FIREBASE_SERVICE_ACCOUNT"
  }]
]);

const resourceTypes = new Set([
  "kv_namespace", "durable_object_namespace", "r2_bucket", "d1", "service",
  "ai", "ai_search", "analytics_engine", "browser", "hyperdrive", "queue",
  "dispatch_namespace", "workflow", "secrets_store", "vectorize", "vpc_service"
]);
const variableTypes = new Set(["plain_text", "secret_text"]);

/**
 * Validate the existing production Worker bindings against the complete
 * resource set intentionally declared by the controlled Wrangler config.
 * Never reads or returns secret values.
 */
export function validateProductionBindings(bindings) {
  if (!Array.isArray(bindings)) {
    throw new Error("Safety stop: production Worker bindings response is not an array.");
  }

  const smtpPasswordBindings = bindings.filter(binding => binding?.name === "SMTP_PASSWORD");
  if (smtpPasswordBindings.length !== 1 || smtpPasswordBindings[0]?.type !== "secret_text") {
    throw new Error("Safety stop: production Gateway requires exactly one SMTP_PASSWORD secret binding; the secret value is never read or printed.");
  }

  const smtpUsernameBindings = bindings.filter(binding => binding?.name === "SMTP_USERNAME");
  if (smtpUsernameBindings.length > 1 || smtpUsernameBindings.some(binding => !variableTypes.has(String(binding?.type || "")))) {
    throw new Error("Safety stop: production SMTP_USERNAME binding is duplicated or has an unsupported type.");
  }

  for (const [name] of managed) {
    const matches = bindings.filter(binding => binding?.name === name);
    if (matches.length > 1) {
      throw new Error(`Safety stop: production Worker contains more than one ${name} binding.`);
    }
  }

  for (const binding of bindings) {
    const name = String(binding?.name || "");
    const type = String(binding?.type || "");
    const expected = managed.get(name);
    if (expected) {
      if (type !== expected.type) {
        throw new Error(`Safety stop: binding "${name}" has type "${type}", expected "${expected.type}".`);
      }
      if (expected.className && String(binding?.class_name || "") !== expected.className) {
        throw new Error(`Safety stop: binding "${name}" must target class "${expected.className}".`);
      }
      if (expected.storeId &&
          (String(binding?.store_id || "") !== expected.storeId ||
           String(binding?.secret_name || "") !== expected.secretName)) {
        throw new Error("Safety stop: existing production Firestore Secrets Store binding points to a different store or secret.");
      }
      continue;
    }
    if (resourceTypes.has(type)) {
      throw new Error(`Safety stop: unmanaged production resource binding "${name}" of type "${type}" would not be reproduced by this release.`);
    }
    if (!variableTypes.has(type)) {
      throw new Error(`Safety stop: unmanaged production binding "${name}" has unsupported type "${type}".`);
    }
  }

  return true;
}
