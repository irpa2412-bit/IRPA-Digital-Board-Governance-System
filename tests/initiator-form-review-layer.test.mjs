import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../src/authorization/InitiatorFormReview.jsx", import.meta.url), "utf8");

test("initiator review dialog stays above global navigation and is not collapsed as a workspace pane", () => {
  assert.match(source, /role="dialog" aria-modal="true"/);
  assert.match(source, /zIndex:14000/);
  assert.match(source, /className="panel" data-irpa-no-collapse="true"/);
});
