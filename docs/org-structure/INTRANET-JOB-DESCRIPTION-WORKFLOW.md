# IRPA DBGS — Secretariat Roles Assignment Workflow

## Authority model

- The Executive Director is IRPA's employer and issues employee employment appointments.
- The Executive Director approves and releases versioned job descriptions to the Administrator.
- The Administrator assigns released Secretariat administrative roles to active employees or delegates.
- Secretariat administrative role assignments do not require a Board resolution, appointment letter, written delegation or resolution reference.
- The Administrator cannot alter an approved job description, duties, reporting line, limits or role scope.
- Board-reserved offices and the Executive Director's office cannot be assigned through this portal.

## Operating sequence

1. **ED release:** The Executive Director selects an approved role description from the organisation's role catalogue and releases its versioned snapshot to the Administrator.
2. **Administrator assignment:** The Administrator selects an active Employee/Secretariat delegate, records an effective date and optional review/expiry date, and assigns the released role.
3. **Register projection:** The assignment is stored in roleAssignments and the active assignment projection is recorded on the employee/member register as assignedRoleEntries. Both records retain the assignment ID and actor.
4. **Personnel profile:** Administrative Profiles reads the register projection and displays the current Secretariat role assignments for the relevant person.
5. **Authorization & Approvals:** Reviewer and implementer selection is derived from current, non-expired assignedRoleEntries for the approved reviewer/implementer role whitelist. Each new authorization request records the specific reviewer assignment ID; the assignment is checked again when the reviewer acts.
6. **Separate approval delegation:** The approver selector continues to use current ED-issued Gateway delegation records. A Secretariat role assignment does not create an approver delegation or substitute for ED approval authority.
7. **End of assignment:** The Administrator can end an assignment. The assignment record is retained with the end actor/time and its employee-register projection is marked ENDED.

## Assignment boundaries

- Assignment is not an employment appointment.
- Assignment does not grant Firebase custom claims, admin mode, bank-signatory status, signing authority, or Finance/Procurement approval powers.
- A role may only be assigned after the Executive Director has released its current version.
- The role snapshot, role ID and release version are immutable within an assignment.
- The Administrator cannot assign reserved Board or Executive Director roles.
- The assignment record identifies the assigned person by authenticated UID and personnel-register source record.
- Profile owners cannot edit their assignedRoleEntries projection through self-service profile updates.
- The old jobDescriptionWorkflows records remain historical; they are not rewritten as part of this workflow.

## Portal coordination

| Portal | Read/write relationship |
|---|---|
| Roles Assignment | ED releases descriptions; Administrator assigns/ends Secretariat roles. |
| Administrative Profiles & Archives | Displays assigned role entries from the same personnel-register projection. |
| Authorization & Approvals | Uses active assignment entries for reviewer/implementer eligibility and rechecks the reviewer assignment at action time. |
| ED Approver Authorisation in Administrative Profiles | Remains a separate ED-controlled delegation register for named approvers and initiators. |

## Technical controls

- Identity source: Firebase Authentication and active Employee/Member registers.
- Job descriptions: jobDescriptionReleases.
- Assignment history: roleAssignments.
- Personnel projection: employees/{id}.assignedRoleEntries or members/{id}.assignedRoleEntries.
- Firestore rules permit ED-only job-description release, Administrator-only role assignment/end, active identity validation, release-version matching, no client deletion and no permission-claim activation.
- Production and staging Firestore rule sources carry matching role-assignment controls. A source change or PR merge does not publish either ruleset.
- The portal uses the existing Firebase/Firestore stack. No email delivery or external workflow SaaS is required.
- Role Assignment Portal and Authorization & Approvals use fluid grid layouts, mobile single-column layouts, wrap-safe content, horizontally constrained controls and visible keyboard focus.

## Acceptance criteria

- ED can release a versioned job description without selecting a position-holder or entering appointment/delegation/resolution references.
- Administrator can assign that released role to an active employee/delegate without a Board resolution.
- Administrator cannot alter the released role snapshot or assign a reserved office.
- Personnel register projection and the assignment history record are written together.
- Administrative Profiles displays the active assignment projection.
- Authorization reviewer selection is based on active assigned reviewer roles; an expired/ended assignment cannot pass the reviewer transition check.
- Approver selection remains driven by the current ED delegation endpoint and self-approval remains prohibited.
- Ending an assignment preserves history and marks the personnel projection ended.
- Emulator tests, workflow tests, portal-protection checks and the app build must pass before merge.
- Firestore publication, Gateway deployment and production release remain separately gated; no deployment is implied by this implementation.
