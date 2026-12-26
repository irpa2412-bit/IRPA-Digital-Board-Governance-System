import test from "node:test";
import assert from "node:assert/strict";
import { validateProductionBindings } from "../../scripts/productionBindingValidation.mjs";

const baseBindings = [
  { name: "DRIVE_KV", type: "kv_namespace", namespace_id: "ccdbffa662ac48bfbdf7f4b1f62ca941" },
  { name: "FIREBASE_SERVICE_ACCOUNT", type: "secrets_store_secret", store_id: "27d6d55c4704412bba09a56d1a999435", secret_name: "FIREBASE_SERVICE_ACCOUNT" },
  { name: "ESIGN_DO", type: "durable_object_namespace", class_name: "EsignRecordDurableObject" },
  { name: "EXTERNAL_FORM_DO", type: "durable_object_namespace", class_name: "ExternalFormDeliveryDurableObject" },
  { name: "PAYMENT_SHEET_PROCESSOR", type: "durable_object_namespace", class_name: "PaymentSheetProcessingDurableObject" },
  { name: "SMTP_PASSWORD", type: "secret_text" },
  { name: "SMTP_USERNAME", type: "plain_text" },
  { name: "GIT_SHA", type: "plain_text" }
];

test("accepts every declared production resource, including existing external-form and payment-sheet Durable Objects", () => {
  assert.equal(validateProductionBindings(baseBindings), true);
});

test("rejects an unmanaged production Durable Object instead of silently dropping it", () => {
  assert.throws(
    () => validateProductionBindings([...baseBindings, { name: "UNMANAGED_DO", type: "durable_object_namespace", class_name: "UnexpectedDO" }]),
    /unmanaged production resource binding "UNMANAGED_DO"/
  );
});

test("rejects a declared Durable Object binding that targets the wrong class", () => {
  const wrongClass = baseBindings.map(binding =>
    binding.name === "EXTERNAL_FORM_DO" ? { ...binding, class_name: "WrongClass" } : binding
  );
  assert.throws(() => validateProductionBindings(wrongClass), /EXTERNAL_FORM_DO.*ExternalFormDeliveryDurableObject/);
});

test("rejects duplicate managed resource bindings", () => {
  assert.throws(
    () => validateProductionBindings([...baseBindings, { ...baseBindings.find(binding => binding.name === "ESIGN_DO") }]),
    /more than one ESIGN_DO binding/
  );
});

test("rejects missing or non-secret SMTP password binding", () => {
  assert.throws(
    () => validateProductionBindings(baseBindings.filter(binding => binding.name !== "SMTP_PASSWORD")),
    /exactly one SMTP_PASSWORD secret binding/
  );
  assert.throws(
    () => validateProductionBindings(baseBindings.map(binding =>
      binding.name === "SMTP_PASSWORD" ? { ...binding, type: "plain_text" } : binding
    )),
    /exactly one SMTP_PASSWORD secret binding/
  );
});

test("rejects a Firestore Secrets Store binding that points to another store or secret", () => {
  const wrongStore = baseBindings.map(binding =>
    binding.name === "FIREBASE_SERVICE_ACCOUNT" ? { ...binding, store_id: "00000000000000000000000000000000" } : binding
  );
  assert.throws(() => validateProductionBindings(wrongStore), /different store or secret/);
});
