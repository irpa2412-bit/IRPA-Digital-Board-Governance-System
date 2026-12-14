# Generated ED / BS capability classification

Generated from `config/role-separation-capabilities.json` by `scripts/generate-role-separation-matrix.mjs`. The test suite fails if a declared capability is missing a classification or source mapping.

| Capability | Classification | Source |
|---|---|---|
| access-authority-gate | both | src/App.jsx:AuthorityCapacityGate |
| authorized-access-categories-card | both | src/App.jsx:LoginCategoryBadges |
| ed-management-portals | ED-only | src/App.jsx:memberModules |
| bs-governance-portals | BS-only | src/App.jsx:memberModules |
| institutional-stamp-profile | ED-only | drive-gateway/src/stampProfileRoutes.mjs |
| institutional-document-stamp | ED-only | drive-gateway/src/stampRoutes.mjs |
| board-instruction-and-reporting-routes | unclear | drive-gateway/src/router.mjs |
| meeting-chair-secretary-administrator | unclear | src/pages/MeetingRoom.jsx |
| finance-executive-approval | ED-only | src/pages/FinancePortfolio.jsx |
| administrative-profiles-archives | both | src/App.jsx;firestore.rules |
| governance-archive-read | both | firestore.rules |
| finance-archive-read | ED-only | firestore.rules |
| procurement-archive-read | ED-only | firestore.rules |
| job-description-amendment | ED-only | firestore.rules;src/pages/JobDescriptionWorkflowPortal.jsx |
| generic-signing-and-email-link | unclear | drive-gateway/src/index.js;drive-gateway/src/signing.mjs |
| my-documents-signature-queues | unclear | drive-gateway/src/signatureWorkflowVisibility.mjs |
| dashboard-reports-actions-counts | unclear | src/App.jsx |
