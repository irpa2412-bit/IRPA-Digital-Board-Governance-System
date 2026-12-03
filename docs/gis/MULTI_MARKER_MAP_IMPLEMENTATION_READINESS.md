# GIS multi-marker map readiness

## Source boundary

The portal reads and writes only the existing `gisFieldEntries` collection, through its existing authenticated Firestore query and create path. It does not read, copy, join or import `researchSubmissions`, `researchObservations`, spreadsheets or historical paper registers. Production contents and any historical source remain unverified; no production records were copied or imported.

## No-key GIS foundation in PR #1073

- GIS-owned component, utilities and stylesheet reside under `src/gis/`; the seven-portal shared component and stylesheet directories are not changed by the GIS implementation.
- Responsive record-entry and map layout with a dedicated how-to panel, labelled coordinate fields and examples.
- WGS 84 / EPSG:4326 validation, live unsaved draft marker, GPS capture and explicit save feedback.
- OpenStreetMap tile basemap with multiple selectable markers, zoom controls, project/date filters and fit-to-markers.
- Three-way view selector: Map (OpenStreetMap), Google Maps, and Earth. Google Maps and Earth views provide coordinate-based external links; neither embeds a Google map or 3D renderer.
- Google Maps link for the selected record and for the current filtered set. The filtered directions URL is bounded to nine waypoints on desktop and three on mobile, in addition to origin and destination.
- Google Earth Web deep link for the selected record using its WGS84 coordinate pair.
- Production markers are blue; TRIAL markers are orange and have a visibility toggle; synthetic SAMPLE points are separately labelled and cannot be saved or exported.
- Loaded, plotted and not-plotted counters plus exclusion reasons.
- Register rows can focus a valid record on the map.
- `Download for Google Earth (KML)` exports production records only and writes `recordOrigin=PRODUCTION` ExtendedData metadata.
- KML excludes recorder identity, email, field team and free-text notes by default. Explicit options allow notes and recorder/contact details to be included.
- Existing GIS module authorization and Firestore read/create restrictions are preserved; Firestore rules are not changed.
- A Firebase Emulator + Playwright workflow uses synthetic accounts and data and is intended to produce desktop/mobile screenshots. Its live CI result and artifacts must be checked before browser acceptance is claimed.

## Important implementation boundaries

- The public OpenStreetMap tile service requires network access and is subject to its usage policy. If tile requests fail, the GIS register, coordinate values and KML generation remain available.
- Google Maps and Earth links are external web links, not the Google Maps JavaScript API, an embedded Earth renderer or in-page 3D. Google Maps JavaScript and in-page 3D integration remain pending separate approval.
- The current rules do not define an append-only GIS export-audit collection. This branch deliberately does not add a client-only audit log or change Firestore rules. A proposed Cloudflare Worker + D1 server-side design is documented separately in `docs/gis/EXPORT_AUDIT_DESIGN.md` and is not implemented.
- The portal loads at most the newest 200 GIS entries, matching its existing query limit.
- Production plotting requires explicit `recordOrigin: PRODUCTION` and valid numeric WGS 84 coordinates. TRIAL records are visibly separate; unknown provenance and invalid coordinates are not plotted.

## Deferred items requiring separate approval or evidence

1. Review the privacy-preserving production metadata audit for `researchSubmissions`, `researchObservations` and `gisFieldEntries`.
2. Obtain owner confirmation before connecting any historical source or importing records.
3. Approve a durable append-only export-audit implementation, including a Cloudflare D1 resource, Worker route/binding, retention and administration controls.
4. Separately approve Google Maps JavaScript API / in-page 3D Maps integration, including a cost and key-restriction plan.
5. Verify the Firebase Emulator authorization and Playwright browser runs, KML XML validation, and desktop/mobile screenshot artifacts before accepting the browser workflow.
