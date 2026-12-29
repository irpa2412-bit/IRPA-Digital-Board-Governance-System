import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  SIGNATURE_DECLARATION_OPTIONS,
  isExternalSignatureDeclaration,
  validateSignaturePrerequisiteDeclaration
} from "../src/authorization/signaturePrerequisiteDeclaration.mjs";

test("central organisational requests require an explicit completion declaration", () => {
  assert.deepEqual(SIGNATURE_DECLARATION_OPTIONS, ["Internal completion", "Requires external signature"]);
  assert.throws(() => validateSignaturePrerequisiteDeclaration({}), { code: "SIGNATURE_DECLARATION_REQUIRED", status: 422 });
});

test("internal completion stores no external signer details", () => {
  assert.deepEqual(validateSignaturePrerequisiteDeclaration({ type: "Internal completion" }), {
    type: "Internal completion",
    externalSignerName: null,
    externalSignerRole: null,
    externalSignerEmail: null
  });
});

test("external signature requires name, role and a valid email", () => {
  for (const declaration of [
    { type: "Requires external signature", externalSignerRole: "Signer", externalSignerEmail: "signer@example.org" },
    { type: "Requires external signature", externalSignerName: "Signer", externalSignerEmail: "signer@example.org" },
    { type: "Requires external signature", externalSignerName: "Signer", externalSignerRole: "Signer" }
  ]) assert.throws(() => validateSignaturePrerequisiteDeclaration(declaration), { code: "EXTERNAL_SIGNER_DETAILS_REQUIRED", status: 422 });
  assert.throws(() => validateSignaturePrerequisiteDeclaration({
    type: "Requires external signature",
    externalSignerName: "Signer",
    externalSignerRole: "Authorised representative",
    externalSignerEmail: "not-an-email"
  }), { code: "EXTERNAL_SIGNER_EMAIL_INVALID", status: 422 });
});

test("external declaration normalises email and retains signer details", () => {
  const declaration = validateSignaturePrerequisiteDeclaration({
    type: "Requires external signature",
    externalSignerName: "External Signer",
    externalSignerRole: "Authorised representative",
    externalSignerEmail: " SIGNER@EXAMPLE.ORG "
  });
  assert.equal(isExternalSignatureDeclaration(declaration.type), true);
  assert.equal(declaration.externalSignerEmail, "signer@example.org");
});

test("Authorization & Approvals UI has no legacy formal-signature checkbox", async () => {
  const source = await readFile(new URL("../src/pages/AuthorizationWorkflow.jsx", import.meta.url), "utf8");
  assert.match(source, /authorization-signature-declaration/);
  assert.doesNotMatch(source, /signatureRequired/);
  assert.match(source, /Awaiting external delivery activation/);
});
