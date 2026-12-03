# GIS multi-marker map readiness

## Source boundary

The portal reads and writes only the existing gisFieldEntries collection, through its existing authenticated Firestore query and create path. It does not read, copy, join or import researchSubmissions, researchObservations, spreadsheets or historical paper registers. Production contents and any historical source remain unverified; no production records were copied or imported.

## No-key foundation delivered on the GIS feature branch

- Responsive record-entry and map layout with numbered instructions, labelled coordinate fields and examples.
- WGS 84 / EPSG:4326 validation, live unsaved draft marker, GPS capture and explicit save feedback.
- OpenStreetMap tile basemap with multiple selectable markers, zoom controls, project/date filters and fit-to-markers.
- Production markers are blue; TRIAL markers are orange and have a visibility toggle; synthetic SAMPLE points are separately labelled and cannot be saved or exported.
- Loaded, plotted and not-plotted counters plus exclusion reasons.
- Register rows can focus a valid record on the map.
- Production-only KML export excludes recorder identity, email, field team and free-text notes.
- Satellite and Google Earth buttons open external websites. There is no embedded Google Maps JavaScript API, Google 3D Maps or Google Cloud dependency in this phase.
- Existing GIS module authorization and Firestore read/create restrictions are preserved; Firestore rules are not changed.

## Important implementation boundaries

- The public OpenStreetMap tile service requires network access and is subject to its usage policy. If tile requests fail, the GIS register, coordinate values and KML generation remain available.
- Satellite/Earth buttons are external links, not in-page view switching or an embedded 3D Earth renderer. Google Maps JavaScript and in-page 3D integration remain pending separate approval.
- The current rules do not define an append-only GIS export-audit collection. This branch deliberately does not add a client-only audit log or change Firestore rules. Durable export audit requires a separately reviewed server-side design and explicit security-rules approval.
- The portal loads at most the newest 200 GIS entries, matching its existing query limit.
- Production plotting requires explicit recordOrigin PRODUCTION and valid numeric WGS 84 coordinates. TRIAL records are visibly separate; unknown provenance and invalid coordinates are not plotted.

## Deferred items requiring separate approval or evidence

1. Review the privacy-preserving production metadata audit for researchSubmissions, researchObservations and gisFieldEntries.
2. Obtain owner confirmation before connecting any historical source or importing records.
3. Approve a durable append-only export-audit design and corresponding security-rules/server implementation.
4. Separately approve Google Maps JavaScript API / in-page 3D Maps integration, including a cost and key-restriction plan.
5. Run authenticated browser acceptance and capture desktop/mobile evidence in a controlled test environment. A code-level regression test does not establish a live production screenshot or recording.
