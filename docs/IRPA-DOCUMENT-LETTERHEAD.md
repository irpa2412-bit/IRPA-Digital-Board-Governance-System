# Shared IRPA document letterhead

All 13 IRPA document types render their PDF header from the single static asset:

- Source file: `public/assets/letterhead.svg`
- Production URL: `/assets/letterhead.svg`

The checked-in SVG is an intentionally neutral placeholder. To replace it, upload the approved institutional letterhead artwork, convert it to an SVG (or update the PDF renderer to support the chosen raster format), and replace this one file. Keep the filename and URL unchanged so all document types receive the replacement together. Run the IRPA document release tests and production PDF smoke test after replacement. Do not place personal signatures or an Executive Director stamp in this shared letterhead asset.
