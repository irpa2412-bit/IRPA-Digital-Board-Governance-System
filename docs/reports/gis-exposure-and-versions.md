No unauthenticated access observed

# GIS exposure and Cloudflare Worker versions

Production gateway: https://irpa-google-drive-gateway.irpa-governance.workers.dev

| Check | Result |
|---|---|
| Unauthenticated GET /api/gis/layers | HTTP 401 |
| Unauthenticated GET /api/gis/legacy-field-entries | HTTP 401 |
| Unauthenticated GET /api/gis/layers/test/features | HTTP 401 |

Frontend Worker versions (irpa-digital-board-governance-frontend):

```text
npm warn deprecated node-domexception@1.0.0: Use your platform's native DOMException instead

 ⛅️ wrangler 4.171.0
────────────────────
Version ID:  ea9c217a-c7ac-42ef-bf68-8ac25c9e8cff
Created:     2026-12-02T05:08:44.128Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  a307b912-f978-41a3-992b-d8eb620fe331
Created:     2026-12-02T05:18:40.675Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  4b131d74-88a4-4ae3-b63d-397834be85ad
Created:     2026-12-02T05:42:12.100Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  fd9da1f9-3e88-4602-9335-60a0b7830b5b
Created:     2026-12-02T06:18:23.692Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  760356ca-8455-4099-87ad-b49502d71310
Created:     2026-12-02T06:37:15.431Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  2e80a545-2dff-4e0a-bafb-a46c58aeae99
Created:     2026-12-02T07:30:21.944Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  db6b9ee1-af8d-4ee3-a57e-376633b152ed
Created:     2026-12-03T03:41:40.606Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  ebf1b1e8-9767-4dba-8c61-e48ecb5db7a0
Created:     2026-12-04T03:52:04.284Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  11931608-5620-4f8d-84bc-9edbfa5020ca
Created:     2026-12-04T04:48:26.221Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  9e718aef-f7e5-41a6-88a8-9221e43ad627
Created:     2026-12-04T06:33:47.503Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -


```

Frontend Wrangler exit code: 0

Gateway Worker versions (irpa-google-drive-gateway):

```text

 ⛅️ wrangler 4.171.0
────────────────────
Version ID:  27e84be2-5fa9-42fd-b372-c5709484a7bf
Created:     2026-12-02T03:58:42.261Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  e8a7d81d-b641-4671-b2c6-8d1654e685a0
Created:     2026-12-02T04:00:26.684Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  70a26663-daf9-44e4-b194-6679700a5358
Created:     2026-12-02T05:08:19.059Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  4aa25931-4e21-475f-b8c9-28447492b428
Created:     2026-12-02T05:09:56.583Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  39ac0917-d045-4628-8650-09e88d62c06e
Created:     2026-12-02T06:37:31.813Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  1860d182-ffbe-4d0c-9501-08911a2d43e5
Created:     2026-12-02T06:38:17.704Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  a043079f-73e5-4d82-b360-55b3362e8e2d
Created:     2026-12-04T04:48:25.084Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  eef0d46e-1a4c-49b4-ad92-65ce6dc4b96b
Created:     2026-12-04T04:50:07.995Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  97b962ef-7794-4ff3-a606-5be3c8757291
Created:     2026-12-04T05:18:52.552Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -

Version ID:  eeae57bd-b6f7-47e8-b5eb-2322117d4409
Created:     2026-12-04T05:19:38.760Z
Author:      irpa2412@gmail.com
Source:      Unknown (version_upload)
Tag:         -
Message:     -


```

Gateway Wrangler exit code: 0
