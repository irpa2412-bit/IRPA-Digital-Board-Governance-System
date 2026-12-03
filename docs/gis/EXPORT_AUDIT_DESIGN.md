# GIS KML export audit — proposed server-side design

**Status:** design only; not implemented. No Cloudflare resources, Google Cloud resources, secrets, Firebase rules, or production data have been changed for this proposal.

## Objective

Record a durable, append-only audit event for every successful GIS KML export. The event must be written by a trusted server-side component after it has independently verified the caller's identity, GIS authorization, export filter, and exported record set. A browser-only write is not an acceptable audit trail.

## Proposed architecture (Cloudflare-first, no Firebase Functions)

1. The GIS page requests an export from a dedicated authenticated Cloudflare Worker endpoint rather than creating the KML entirely in the browser.
2. The Worker verifies the Firebase ID token signature, issuer, audience, expiry, and subject using Google's published Firebase token signing keys. It must reject missing, expired, malformed, or wrong-project tokens.
3. The Worker uses the caller's Firebase ID token to query the existing Firestore `gisFieldEntries` collection. Firestore Security Rules remain the authority for whether that user can read the records. The Worker must apply the requested project/date/origin filter server-side and enforce the same production-only export default.
4. The Worker creates the KML from the records it actually returned. It excludes notes and contact fields unless the user explicitly opts in and the policy permits those fields.
5. After successful KML generation, the Worker inserts one audit row into a Cloudflare D1 audit database. The browser cannot access D1 directly; the Worker binding is the only application write path.
6. The Worker returns the KML response only after the audit insert succeeds. If audit persistence fails, the export request fails closed and no KML is returned.

## Proposed audit event

| Field | Purpose |
|---|---|
| `eventId` | Server-generated UUID, unique primary key |
| `actorUid` | Firebase UID from the verified token subject |
| `actorEmail` | Verified token email when present; omit if unavailable |
| `occurredAt` | Server-generated UTC timestamp |
| `recordCount` | Number of records actually included in the KML |
| `filter` | Canonical JSON: project, from/to dates, origin policy, and optional-field choices |
| `recordSetSha256` | SHA-256 digest of sorted exported document IDs, to support later verification without storing record contents |
| `exportFormat` | Fixed value `KML` |
| `requestId` | Server-generated correlation identifier |

The audit should not contain free-text notes, contact details from the records, KML contents, or user-supplied actor identities.

## Append-only controls

- The D1 database is not exposed to browsers.
- The Worker exposes only an insert operation; there are no update or delete routes.
- Add SQLite triggers that reject UPDATE and DELETE operations on the audit table.
- Use a unique `eventId`, server-generated timestamps, and an idempotency key to prevent duplicate events on retry.
- Restrict Worker bindings and deployment access; document retention, backup, and administrator access.
- Log audit-write failures separately without logging private KML contents.

## Required approvals and dependencies

Before implementation, IRPA must approve:

1. Creation of one Cloudflare D1 database and binding it to the existing approved Worker (or a dedicated GIS export Worker).
2. The Worker route and its production/staging hostname exposure.
3. A narrowly scoped Firebase token verification and Firestore-read design. This proposal uses the user's Firebase ID token for Firestore reads and does not require a Google service-account private key.
4. The D1 audit schema, retention period, backup policy, and who may administer the database.
5. Whether verified actor email is retained, or whether UID alone is sufficient.
6. Whether the Worker may export TRIAL records in a separate explicitly labelled export. Default remains PRODUCTION only.

No Firebase Functions, Blaze upgrade, Google Cloud API key, service-account key, or Firestore rules change is proposed in this design. The Worker must still be reviewed for token verification, authorization, rate limits, and failure handling before it can be considered secure.

## Current state

The existing browser KML generator is not an audited server-side export. This design is not active, and it must not be represented as implemented until the endpoint, D1 persistence, access controls, tests, and operational recovery are approved and verified.
