import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("grant opportunity and concept-note forms offer the shared IRPA draft outputs", async () => {
  const grant = await read("src/pages/GrantIntelligencePortal.jsx");
  assert.match(grant, /import IrpaFormOutputActions from "\.\.\/documents\/IrpaFormOutputActions\.jsx"/);
  assert.match(grant, /title="Funding Opportunity Registration"/);
  assert.match(grant, /title="IRPA Grant Concept Note"/);
  assert.match(grant, /title="Grant Assistant Draft"/);
  assert.match(grant, /status="DRAFT — NOT SUBMITTED"/);
  assert.match(grant, /Official call URL/);
  assert.match(grant, /Official eligibility and donor requirements/);
  assert.match(grant, /Concept note draft/);
});

test("research study, dataset, knowledge and output registration forms offer the shared IRPA draft outputs", async () => {
  const research = await read("src/pages/ResearchStatisticsKnowledgePortal.jsx");
  assert.match(research, /import IrpaFormOutputActions from"\.\.\/documents\/IrpaFormOutputActions\.jsx"/);
  for (const title of [
    "Research Study Registration",
    "Research Dataset Registration",
    "Knowledge Repository Entry",
    "Research Output Registration"
  ]) assert.ok(research.includes('title="' + title + '"'), "missing standard output for " + title);
  assert.equal((research.match(/<IrpaFormOutputActions\b/g) || []).length, 4);
  assert.match(research, /DRAFT — NOT REGISTERED/);
});

test("restricted payment-sheet and raw field-observation pathways are not converted into unrestricted workbook exports", async () => {
  const paymentSheet = await read("src/pages/PaymentSheetRequesterPage.jsx");
  const fieldStudio = await read("src/components/ResearchDataCollectionStudio.jsx");
  assert.doesNotMatch(paymentSheet, /IrpaFormOutputActions/);
  assert.doesNotMatch(fieldStudio, /IrpaFormOutputActions/);
});
