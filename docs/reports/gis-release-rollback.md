# GIS release rollback reference

Collected from the read-only Cloudflare versions-list workflow. No rollback was executed.

## Frontend Worker
- Worker: irpa-digital-board-governance-frontend
- Version immediately before 9e718aef-f7e5-41a6-88a8-9221e43ad627: NOT SHOWN BY WRANGLER VERSIONS LIST
- Exact command: npx wrangler@4 rollback NOT SHOWN BY WRANGLER VERSIONS LIST --name irpa-digital-board-governance-frontend --yes

## Gateway Worker
- Worker: irpa-google-drive-gateway
- Latest version shown by versions list: NOT SHOWN BY WRANGLER VERSIONS LIST
- Exact command: npx wrangler@4 rollback NOT SHOWN BY WRANGLER VERSIONS LIST --name irpa-google-drive-gateway --yes

If an ID is not shown, use Cloudflare API GET /accounts/{account_id}/workers/scripts/{script_name}/deployments to identify the preceding deployment. Do not execute rollback until the ID is verified.
