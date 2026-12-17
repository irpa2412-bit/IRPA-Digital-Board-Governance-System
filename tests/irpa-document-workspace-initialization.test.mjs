import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Regression guard for the temporal-dead-zone failure during authenticated workspace mount.
const source = await readFile(
  new URL("../src/documents/IrpaDocumentIssueWorkspace.jsx", import.meta.url),
  "utf8",
);

test("governanceRequest is initialized before the workspace derives its locked state", () => {
  const stateDeclaration = source.indexOf(
    "const [governanceRequest,setGovernanceRequest]=useState(null)",
  );
  const derivedRead = source.indexOf(
    "const governanceFieldsLocked=requiresAuthorisation&&Boolean(governanceRequest",
  );

  assert.notEqual(
    stateDeclaration,
    -1,
    "governanceRequest state declaration must exist",
  );
  assert.notEqual(
    derivedRead,
    -1,
    "governanceFieldsLocked derivation must exist",
  );
  assert.ok(
    stateDeclaration < derivedRead,
    "governanceRequest must be initialized before it is read",
  );
});

test("INVOICE and Cash Receipt remain configured as issuable finance forms", async () => {
  const types = await readFile(
    new URL("../src/documents/irpaDocumentTypes.mjs", import.meta.url),
    "utf8",
  );

  assert.match(types, /INVOICE:/);
  assert.match(types, /CASH_RECEIPT:/);
});
