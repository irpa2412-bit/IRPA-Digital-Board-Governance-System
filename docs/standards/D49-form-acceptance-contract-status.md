# D49 system-form acceptance contracts — status

**Status: NOT BUILT / NOT VERIFIED.** These twelve assertions describe target D49 functionality. They are preserved as acceptance criteria, but they are not part of the existing system-form regression baseline because the referenced runtime behavior has not yet been implemented.

Run the target contracts manually with:

`npm run contract:system-forms-d49`

A non-zero result is a report of outstanding acceptance requirements, not a passing baseline. Do not mark the suite passed, convert assertions to skipped tests, or remove its assertions to obtain a green CI run. When the corresponding runtime feature is implemented in its own scoped PR, wire the applicable contracts into that feature's changed-area acceptance checks.

## Outstanding acceptance requirements

| Contract | Required behavior | Status |
|---|---|---|
| D49-F01 | Every executable staff, document and organisational form has the exact prerequisite declaration policy | NOT BUILT |
| D49-F02 | Staff form UI displays both exact declaration choices before review and submission | NOT BUILT |
| D49-F03 | Controlled-document UI displays both exact declaration choices before issue or send | NOT BUILT |
| D49-F04 | External declaration requires signer name, role and email | NOT BUILT |
| D49-F05 | Staff Gateway rejects a missing declaration before persisting a request | NOT BUILT |
| D49-F06 | Finance-owned Funds Availability fields are not applicant-editable | NOT BUILT |
| D49-F07 | Later-stage fields are visible from the start but editable only by their owning stage | NOT BUILT |
| D49-F08 | Authorising office and eligible officer are bound to the request route | NOT BUILT |
| D49-F09 | Initiator review is required before submission | PARTIAL — controlled-document path separately repaired/under review in PR #1529; broader form families remain NOT VERIFIED |
| D49-F10 | Successful authorisation leads to signed-document completion and issuance | NOT BUILT |
| D49-F11 | Completed issued forms are filed in the requester's My Documents | NOT BUILT |
| D49-F12 | Requester receives a completion notification after issuance | NOT BUILT |

## Boundary

This status document does not grant activation or deployment authority. It does not change the D38 Data Environment Gate, Finance authority boundaries, Firestore rules, feature flags, production data, or any workflow/deployment setting.
