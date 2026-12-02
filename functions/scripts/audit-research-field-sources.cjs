const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldPath } = require("firebase-admin/firestore");

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "irpa-digital-board-governance";
initializeApp({ projectId });
const db = getFirestore();

const CONSENT_KEYS = /consent|assent|permission_to_participate|participant_agreement/i;
const RESTRICTION_KEYS = /clearance|clearedForSharing|sharingStatus|classification|restricted|restriction|embargo|confidential|custodian|accessScope|accessLevel|privacy|recordOrigin|trialData|isTrial|status/i;

function coordinatePair(value) {
  if (!value || typeof value !== "object") return false;
  const latitude = Number(value.latitude ?? value.lat);
  const longitude = Number(value.longitude ?? value.lng ?? value.lon);
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

function gpsValuePresent(value) {
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return Boolean(value && typeof value === "object" && Object.keys(value).length);
}

function safeFieldName(value) {
  const key = String(value || "");
  return /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(key) ? key : "[non-schema field key omitted]";
}

function inspectCollection(name) {
  return db.collection(name);
}

async function auditCollection(name) {
  const collection = inspectCollection(name);
  const fieldNames = new Set();
  const nestedValueFieldNames = new Set();
  const consentFields = new Map();
  const restrictionFields = new Map();
  let recordCount = 0;
  let gpsMetadataCount = 0;
  let validCoordinateCount = 0;
  let consentCapturedTrue = 0;
  let consentCapturedFalse = 0;
  let consentCapturedMissing = 0;
  let lastDocumentId = null;

  while (true) {
    let query = collection.orderBy(FieldPath.documentId()).limit(500);
    if (lastDocumentId) query = query.startAfter(lastDocumentId);
    const page = await query.get();
    if (page.empty) break;

    for (const snapshot of page.docs) {
      recordCount += 1;
      const data = snapshot.data() || {};
      Object.keys(data).forEach(key => fieldNames.add(safeFieldName(key)));
      const values = data.values && typeof data.values === "object" && !Array.isArray(data.values) ? data.values : {};
      Object.keys(values).forEach(key => nestedValueFieldNames.add(safeFieldName(key)));

      for (const key of Object.keys(data)) {
        if (CONSENT_KEYS.test(key)) consentFields.set(safeFieldName(key), (consentFields.get(safeFieldName(key)) || 0) + 1);
        if (RESTRICTION_KEYS.test(key)) restrictionFields.set(safeFieldName(key), (restrictionFields.get(safeFieldName(key)) || 0) + 1);
      }
      for (const key of Object.keys(values)) {
        if (CONSENT_KEYS.test(key)) consentFields.set("values." + safeFieldName(key), (consentFields.get("values." + safeFieldName(key)) || 0) + 1);
        if (RESTRICTION_KEYS.test(key)) restrictionFields.set("values." + safeFieldName(key), (restrictionFields.get("values." + safeFieldName(key)) || 0) + 1);
      }

      const consentPresent = Object.keys(data).some(key => CONSENT_KEYS.test(key)) ||
        Object.keys(values).some(key => CONSENT_KEYS.test(key));
      if (typeof data.consentCaptured === "boolean") {
        if (data.consentCaptured) consentCapturedTrue += 1;
        else consentCapturedFalse += 1;
      } else if (!consentPresent) consentCapturedMissing += 1;

      const gpsFlag = coordinatePair(data) || coordinatePair(values) || data.gpsCaptured === true || gpsValuePresent(values.__gps) ||
        gpsValuePresent(data.gps) || gpsValuePresent(data.gpsCoordinates);
      if (gpsFlag) gpsMetadataCount += 1;

      let validCoordinates = coordinatePair(data) || coordinatePair(data.gps) ||
        coordinatePair(data.gpsCoordinates) || coordinatePair(values) ||
        coordinatePair(values.gps) || coordinatePair(values.gpsCoordinates);
      if (!validCoordinates && typeof values.__gps === "string") {
        const match = values.__gps.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (match) validCoordinates = coordinatePair({ latitude: Number(match[1]), longitude: Number(match[2]) });
      }
      if (validCoordinates) validCoordinateCount += 1;
    }

    lastDocumentId = page.docs[page.docs.length - 1].id;
    if (page.size < 500) break;
  }

  return {
    collection: name,
    recordCount,
    topLevelFieldNames: [...fieldNames].sort(),
    valuesFieldNames: [...nestedValueFieldNames].sort(),
    gpsMetadataCount,
    validCoordinateCount,
    consentCapturedTrue,
    consentCapturedFalse,
    consentCapturedMissing,
    consentFieldPresenceCounts: Object.fromEntries([...consentFields.entries()].sort(([a],[b]) => a.localeCompare(b))),
    restrictionFieldPresenceCounts: Object.fromEntries([...restrictionFields.entries()].sort(([a],[b]) => a.localeCompare(b)))
  };
}

(async () => {
  const report = {
    projectId,
    generatedAt: new Date().toISOString(),
    privacy: "Aggregate metadata only. No document IDs, names, emails, phone numbers, field values, or free-text content are emitted.",
    collections: await Promise.all(["researchSubmissions", "researchObservations", "gisFieldEntries"].map(auditCollection))
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
})().catch(error => {
  process.stderr.write("Metadata-only research field-source audit failed (Firestore read error code: " + String(error?.code || "unknown") + ").\\n");
  process.exitCode = 1;
});
