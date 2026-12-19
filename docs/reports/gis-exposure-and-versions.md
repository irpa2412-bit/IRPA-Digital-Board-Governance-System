# GIS production exposure and Worker versions

## Exposure result: no unauthenticated GIS route returned HTTP 200.

## Unauthenticated production probes

| Method | Route | HTTP | Response excerpt |
|---|---|---:|---|
| GET | /api/gis/layers | 401 | {"error":"Authentication required."} |
| GET | /api/gis/legacy-field-entries | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers/exposure-probe/features | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers/exposure-probe/features | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers/exposure-probe | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers/exposure-probe | 401 | {"error":"Authentication required."} |
| GET | /api/gis/layers/exposure-probe/file | 401 | {"error":"Authentication required."} |
| GET | /api/gis/capture | 401 | {"error":"Authentication required."} |

Expected: 401 or 403 for every route. Any 200 is an exposure finding; other statuses are quoted above.

## Frontend Worker versions
[
  {
    "id": "ea9c217a-c7ac-42ef-bf68-8ac25c9e8cff",
    "number": 796,
    "metadata": {
      "created_on": "2026-12-02T05:08:44.128647Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "a307b912-f978-41a3-992b-d8eb620fe331",
    "number": 797,
    "metadata": {
      "created_on": "2026-12-02T05:18:40.675882Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "4b131d74-88a4-4ae3-b63d-397834be85ad",
    "number": 798,
    "metadata": {
      "created_on": "2026-12-02T05:42:12.100314Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "fd9da1f9-3e88-4602-9335-60a0b7830b5b",
    "number": 799,
    "metadata": {
      "created_on": "2026-12-02T06:18:23.692945Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "760356ca-8455-4099-87ad-b49502d71310",
    "number": 800,
    "metadata": {
      "created_on": "2026-12-02T06:37:15.431738Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "2e80a545-2dff-4e0a-bafb-a46c58aeae99",
    "number": 801,
    "metadata": {
      "created_on": "2026-12-02T07:30:21.944875Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "db6b9ee1-af8d-4ee3-a57e-376633b152ed",
    "number": 802,
    "metadata": {
      "created_on": "2026-12-03T03:41:40.606671Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "ebf1b1e8-9767-4dba-8c61-e48ecb5db7a0",
    "number": 803,
    "metadata": {
      "created_on": "2026-12-04T03:52:04.284284Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "11931608-5620-4f8d-84bc-9edbfa5020ca",
    "number": 804,
    "metadata": {
      "created_on": "2026-12-04T04:48:26.221053Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "9e718aef-f7e5-41a6-88a8-9221e43ad627",
    "number": 805,
    "metadata": {
      "created_on": "2026-12-04T06:33:47.50304Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": true
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  }
]

## Gateway Worker versions
[
  {
    "id": "27e84be2-5fa9-42fd-b372-c5709484a7bf",
    "number": 387,
    "metadata": {
      "created_on": "2026-12-02T03:58:42.261662Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "e8a7d81d-b641-4671-b2c6-8d1654e685a0",
    "number": 388,
    "metadata": {
      "created_on": "2026-12-02T04:00:26.684506Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "70a26663-daf9-44e4-b194-6679700a5358",
    "number": 389,
    "metadata": {
      "created_on": "2026-12-02T05:08:19.059148Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "4aa25931-4e21-475f-b8c9-28447492b428",
    "number": 390,
    "metadata": {
      "created_on": "2026-12-02T05:09:56.583458Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "39ac0917-d045-4628-8650-09e88d62c06e",
    "number": 391,
    "metadata": {
      "created_on": "2026-12-02T06:37:31.813626Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "1860d182-ffbe-4d0c-9501-08911a2d43e5",
    "number": 392,
    "metadata": {
      "created_on": "2026-12-02T06:38:17.704137Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "a043079f-73e5-4d82-b360-55b3362e8e2d",
    "number": 393,
    "metadata": {
      "created_on": "2026-12-04T04:48:25.084092Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "eef0d46e-1a4c-49b4-ad92-65ce6dc4b96b",
    "number": 394,
    "metadata": {
      "created_on": "2026-12-04T04:50:07.995645Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "97b962ef-7794-4ff3-a606-5be3c8757291",
    "number": 395,
    "metadata": {
      "created_on": "2026-12-04T05:18:52.552241Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  },
  {
    "id": "eeae57bd-b6f7-47e8-b5eb-2322117d4409",
    "number": 396,
    "metadata": {
      "created_on": "2026-12-04T05:19:38.760668Z",
      "source": "wrangler",
      "author_id": "871d80f9b43cbc0346abfc4d4f479cc2",
      "author_email": "irpa2412@gmail.com",
      "has_preview": false
    },
    "annotations": {
      "workers/triggered_by": "version_upload"
    }
  }
]
