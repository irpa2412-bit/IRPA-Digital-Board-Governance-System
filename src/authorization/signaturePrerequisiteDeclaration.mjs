export const SIGNATURE_DECLARATION_OPTIONS = Object.freeze([
  "Internal completion",
  "Requires external signature"
]);

const clean = value => String(value ?? "").trim();
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code, status: 422 });
};

export const isExternalSignatureDeclaration = value =>
  clean(value) === "Requires external signature";

export function validateSignaturePrerequisiteDeclaration(value) {
  const source = value && typeof value === "object" && !Array.isArray(value)
    ? value : { type: value };
  const type = clean(source.type || source.value || source.signatureDeclaration);
  if (!type) fail("SIGNATURE_DECLARATION_REQUIRED", "Choose Internal completion or Requires external signature before submitting this form.");
  if (!SIGNATURE_DECLARATION_OPTIONS.includes(type))
    fail("SIGNATURE_DECLARATION_INVALID", "The selected completion / signature route is not supported.");
  if (!isExternalSignatureDeclaration(type)) {
    return Object.freeze({
      type,
      externalSignerName: null,
      externalSignerRole: null,
      externalSignerEmail: null
    });
  }
  const externalSignerName = clean(source.externalSignerName);
  const externalSignerRole = clean(source.externalSignerRole);
  const externalSignerEmail = clean(source.externalSignerEmail).toLowerCase();
  if (!externalSignerName || !externalSignerRole || !externalSignerEmail)
    fail("EXTERNAL_SIGNER_DETAILS_REQUIRED", "External signature requires the signer's name, role and email address.");
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(externalSignerEmail))
    fail("EXTERNAL_SIGNER_EMAIL_INVALID", "Enter a valid external signer email address.");
  return Object.freeze({ type, externalSignerName, externalSignerRole, externalSignerEmail });
}
