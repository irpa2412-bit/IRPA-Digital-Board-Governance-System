# IRPA Digital Board Governance System

React/Vite application for the digital governance, authorization, finance and employee-management workspace of Improvement of Rangeland in Pastoral Areas (IRPA).

## Current structure

- Dark IRPA governance interface
- Governance / Finance / Evidence / System navigation
- Administrator and authorized-user access control
- Dashboard
- Invitations
- Members & Personnel / Employees
- Meetings and integrated proceedings workspace
- Resolutions
- Voting
- Employee Payments
- Generic governance registers for the remaining planned modules

## Application architecture

- React 19 + Vite
- Firebase Authentication
- Firestore
- Email/password authentication
- Google sign-in configuration
- Administrator email-link sign-in
- Role-aware application access
- Firestore security rules
- Controlled invitations
- Meeting-linked governance records
- Anonymous voting records with separate participation controls
- Immutable audit records

## Governance workflow

The intended governance chain is:

**Meeting → Proceedings → Resolution → Voting → Decision → Action → Accountability**

The repository currently contains the Meeting, Resolution and Voting foundations. The remaining workflow integrations are deliberately being completed only after the repository and application foundation has been cleaned and verified.

## Repository hygiene

The repository contains only the active production source tree and required Firebase/Vite configuration. Historical ZIP archives, obsolete nested source trees and temporary public test artifacts are not part of the active application.

## Run locally

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

## Firebase deployment
<!-- Production deployment trigger: 2026-09-22 admin authorization synchronization -->

```bash
firebase deploy
```

Before production use, verify Firebase Authentication providers, authorized domains, Firestore rules, and the initial `adminProfiles/{uid}` administrator record in the Firebase Console.

<!-- Induction gateway migration deployment trigger: 2026-09-23 -->

<!-- Sign-in cleanup deployment trigger: 2026-09-23 -->

<!-- Induction questions consolidated deployment trigger: 2026-09-23 -->

<!-- Gateway pathway/data audit deployment trigger: 2026-09-23 -->


## PDF Upload and E-Signature Module

The controlled repair branch contains the isolated PDF upload/e-signature implementation under `drive-gateway/src/`. Run `cd drive-gateway && npm install && npm test` for the 18-case CI suite. The module remains isolated until adapter and Worker-route integration is explicitly approved.
<!-- Production deployment trigger: meeting register and participant selector repair, 2026-10-14 -->
Staging acceptance re-run 2026-10-24.


## Institutional document letterhead

The single replaceable A4 letterhead source is `public/assets/letterhead.svg`. Document renderers should consume this shared asset rather than maintaining type-specific copies. The current branch asset is a **review draft**, not approved production stationery.

To replace it with official artwork after approval:

1. Obtain the final approved IRPA letterhead artwork (preferably SVG or a high-resolution transparent PNG) and record its source filename and SHA-256 under `docs/letterhead-source/`.
2. Preserve the approved logo proportions and institutional contact lines; do not redraw or approximate the emblem.
3. Replace `public/assets/letterhead.svg` with the approved artwork, retaining the same asset path so every document renderer continues to use one replaceable source.
4. Render and visually inspect A4 previews for Cash Receipt, Purchase Order, Payment Voucher, and the remaining document types. Check logo/text overlap, watermark contrast, footer placement, and print margins.
5. Run document-rendering tests and obtain written Executive Director approval before enabling production issuance or running the storage-reference migration.

Never run the real migration or issue production documents using a new letterhead until the explicit approval phrase `LETTERHEAD APPROVED` has been received.
