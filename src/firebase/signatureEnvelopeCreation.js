import { saveSignatureWorkflowDraft } from "./signaturePlatform";

/**
 * Create a Signature Portal draft through the authenticated Gateway.
 * The Gateway service identity commits the envelope, source-document link,
 * and audit event atomically; the browser never writes these authoritative
 * records directly.
 */
export async function createSignatureEnvelopeViaGateway(args) {
  return saveSignatureWorkflowDraft(args);
}
