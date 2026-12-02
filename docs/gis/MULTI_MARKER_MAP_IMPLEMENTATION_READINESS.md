# GIS multi-marker map readiness

## Current source boundary

The current GIS Mapping Portal reads only `gisFieldEntries` through its existing authorized GIS-unit Firestore access. The map-preparation helper does not read `researchSubmissions` or `researchObservations`, and it does not copy or import records.

The helper applies the current project/date filters and partitions the records returned by the existing authorized GIS query into:

- **Eligible for marker plotting:** only records explicitly marked `recordOrigin: "PRODUCTION"`, not trial-marked, with numeric WGS 84 latitude/longitude within EPSG:4326 bounds.
- **Not plotted:** records with trial/unverified provenance, missing coordinates, non-numeric coordinates, or out-of-range coordinates. Every excluded item receives a reason.

The eligibility list contains only project, activity, location label, date and coordinates. It does not include creator identity or free-text notes.

## Remaining work after source confirmation

1. Review the production metadata-only source audit for `researchSubmissions`, `researchObservations` and `gisFieldEntries`.
2. Obtain explicit owner confirmation of the historical source and whether the map should use only `gisFieldEntries` or combine authorized records from another source through a reviewed adapter. Do not duplicate records.
3. Implement the multi-marker renderer over the confirmed source's authorized server query. Do not load unrestricted collections into the browser.
4. Add approved popup fields, project/date filters, optional project-boundary overlays, and the not-plotted reason register.
5. Add emulator tests for coordinate validation, trial-data exclusion, permission-denied reads, and marker/popup data minimization.

No historical source has been selected and no multi-marker map is claimed complete.
