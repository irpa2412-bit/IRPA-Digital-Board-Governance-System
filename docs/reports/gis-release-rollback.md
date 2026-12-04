# GIS release rollback reference

Traffic assignments are taken from the latest deployment rows showing 100% in `wrangler deployments list`. Creation timestamps are from `wrangler versions list`.

## irpa-digital-board-governance-frontend

| Traffic position | Version ID | Created (UTC) |
|---|---|---|
| Current 100% traffic | 9e718aef-f7e5-41a6-88a8-9221e43ad627 | 2026-12-04T06:33:47.503Z |
| Immediately preceding | 11931608-5620-4f8d-84bc-9edbfa5020ca | 2026-12-04T04:48:26.221Z |

Rollback command (to the immediately preceding version; not executed): `npx wrangler rollback 11931608-5620-4f8d-84bc-9edbfa5020ca --name irpa-digital-board-governance-frontend`

## irpa-google-drive-gateway

| Traffic position | Version ID | Created (UTC) |
|---|---|---|
| Current 100% traffic | eeae57bd-b6f7-47e8-b5eb-2322117d4409 | 2026-12-04T05:19:38.760Z |
| Immediately preceding | 97b962ef-7794-4ff3-a606-5be3c8757291 | 2026-12-04T05:18:52.552Z |

Rollback command (to the immediately preceding version; not executed): `npx wrangler rollback 97b962ef-7794-4ff3-a606-5be3c8757291 --name irpa-google-drive-gateway`
