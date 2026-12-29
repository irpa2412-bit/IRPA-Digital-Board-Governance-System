# Production Firestore rules rollback baseline

**Project:** `irpa-digital-board-governance`  
**Resource:** `projects/irpa-digital-board-governance/releases/cloud.firestore`  
**Recorded ruleset ID:** `2e97b587-5e1b-4987-b670-edf0fcb3f0a8`  
**Status:** Recorded baseline reference; content comparison pending owner-supplied console export.

## Handling

- Treat the recorded ruleset ID as the rollback baseline reference until the owner supplies the console-published rules text and the reviewer completes a content diff.
- Do not assume that this identifier proves the current live release still points to this ruleset; current live readback and ruleset content have not been independently verified.
- Preserve the exact owner-pasted console rules as the comparison source when supplied. Compare against the repository's reviewed `firestore.rules` without publishing either version.
- Report additions, removals, changed conditions, access scope, affected collections and potential lockout/privilege-expansion effects.
- Any production rules publication remains subject to D6: measure expression count on main; the owner publishes through the Firebase console after reviewer diff review.
- No ruleset deletion, release update, console action or rollback is performed by this record.

## Comparison status

**NOT STARTED — awaiting the owner to paste the console-published rules.** No comparison is inferred from the ruleset ID alone.
