# IRPA GIS coordinate reference system

## Canonical coordinate reference system

All coordinates stored, imported, validated, searched, and plotted by the IRPA GIS unit use **WGS 84 (EPSG:4326)**.

- Authority: EPSG
- Code: 4326
- Coordinate representation: decimal degrees
- Axis order in IRPA application fields and records: latitude, longitude
- Latitude range: -90 through +90 degrees
- Longitude range: -180 through +180 degrees
- GPS accuracy: metres; this is metadata and is not part of the coordinate pair.

## Data contract

GIS field records store numeric `latitude` and `longitude` values. The application validates both values before writing a record. Imports must identify their source CRS; non-EPSG:4326 data must be transformed to EPSG:4326 before it is accepted. Unknown or missing source CRS must not be silently assumed.

## Provenance

Each field record must preserve its original source, import batch or capture method, recorder UID, and actual/trial environment marker. Imported historical records must not be represented as newly captured production GPS observations.

## Limitations

This declaration establishes the application's coordinate standard. It does not prove that existing historical records are already WGS 84. Their source metadata must be inspected before import.
