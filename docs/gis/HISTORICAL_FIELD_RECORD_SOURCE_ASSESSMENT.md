# Historical field-record source assessment

## What the checked-in application writes

This is a source-code assessment only. It does not prove that the corresponding production collections contain records, that the records are historical IRPA field registers, or that any GPS values are valid. The manual production audit workflow provides aggregate counts and field-name metadata without returning record values or personal data.

### `researchSubmissions`

The instrument-driven field collection form writes:

- `instrumentId`
- `instrumentTitle`
- `instrumentVersion`
- `values` (structured responses; the form uses `values.__gps` for its GPS entry and `values.__consent` for the consent checkbox)
- `consentCaptured`
- `collectionMode` (`ONLINE` or `OFFLINE`)
- `collectedAt`
- `gpsCaptured`
- `recordType`
- `recordOrigin`

The instrument schema supports GPS, dates, text, numeric and other structured variable types. The current UI describes GPS as an integration point and stores the entered `__gps` value as a response string; it is not evidence of automatic device GPS capture.

### `researchObservations`

The dataset import/manual-entry path writes:

- `datasetId`
- `datasetName`
- `values` (one imported CSV/JSON row or manually entered JSON object)
- optional `sourceFile`
- `recordType`
- `recordOrigin`

The inspected write path does not add explicit consent fields to observations. The source dataset/instrument and associated governance metadata must therefore be examined before treating these observations as consent-cleared or suitable for mapping.

### `gisFieldEntries` — an existing separate GIS register

The current GIS Mapping Portal reads and writes a distinct `gisFieldEntries` collection. Its write path includes:

- `project`
- `activity`
- `locationName`
- `latitude`, `longitude`
- `accuracyMeters`
- `recordedAt`
- `fieldTeam`
- `notes`
- `createdByUid`, `createdByEmail`, `createdByName`, `createdByRole`
- `recordOrigin`, `trialData`, `isTrial`, `status`
- `createdAt`, `updatedAt`

This is the current GIS-specific operational register in the application. It is a strong candidate for direct GIS plotting, but its live production contents and relationship to older paper/historical field registers are not verified.

## Consent, restriction and provenance controls

The repository Firestore rules include research clearance checks requiring fields such as `clearedForSharing`, `sharingStatus`, `classification`, `clearanceApprovedByUid`, `clearanceApprovedAt`, `custodianUid` and `custodianName` for research-record reads. Research submission writes also record `consentCaptured`. GIS entries carry trial/production provenance markers and creator metadata. The metadata-only production audit counts field presence and GPS/consent/restriction flags; it does not emit values or identities.

## Production metadata audit

After PR #1065 is merged, run **Actions → Privacy-preserving production research field-source audit**:

- Branch: `main`
- Input `confirm_research_field_source_audit`: exactly `AUDIT FIELD SOURCES`

The workflow audits `researchSubmissions`, `researchObservations` and `gisFieldEntries` and reports collection counts, top-level/nested field names, GPS metadata count, valid-coordinate count, consent-field counts and restriction/provenance-field presence counts. It emits no document IDs, names, emails, phone numbers, field values or free text.

## Provisional recommendation — confirmation required

- `researchSubmissions` appears to be the instrument-based field data collection source.
- `researchObservations` appears to be the dataset-analysis/import source.
- `gisFieldEntries` is the current GIS portal's separate coordinate register.

Do not copy records between collections. Do not connect the multi-marker map to a source until the production audit has been reviewed and the owner has explicitly confirmed the source and scope. If the historical register is stored outside these collections (for example, controlled spreadsheets or archived paper registers), that source must be identified separately before import or mapping.
