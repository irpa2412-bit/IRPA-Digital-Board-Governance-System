  assert.equal(response.status, 503);
  assert.equal(f.records.size, 0);
  assert.equal(f.messages.length, 0);
});

test("Tier 2 delivery requires ED authorisation, sends a one-time link, signs, archives and downloads the PDF", async () => {
  const f = externalFormFixture();
  const createdResponse = await f.router(routeRequest("/external-forms/deliveries", "POST", {
    documentId: "rfq-123", documentType: "REQUEST_FOR_QUOTATION",
    assigneeName: "External Signer", assigneeEmail: "signer@example.org"
  }), f.env);
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(created.delivery.status, "Pending authorisation");
  assert.equal(created.requiresAuthorisation, true);
  assert.equal(Object.hasOwn(created.delivery, "tokenHash"), false);
  assert.equal(created.shareUrl, undefined, "unapproved recipient tokens must not be disclosed");

  const authorised = await f.router(routeRequest("/external-forms/deliveries/" + created.delivery.id + "/authorise", "POST", {}), f.env);
  assert.equal(authorised.status, 200);
  assert.ok((await authorised.clone().json()).shareUrl);
  assert.equal(f.messages.length, 1);
  assert.match(f.messages[0].text, /Pastoral Prosperity\n\nDear External Signer/);
  assert.match(f.messages[0].html, /href="https:\/\/gateway\.example\/external-forms\/sign\//);
  const link = new URL(f.messages[0].text.match(/https:\/\/[^\s]+/)[0]);
  const [, , , deliveryId, secret] = link.pathname.split("/");
  const opened = await f.router(routeRequest("/external-forms/open/" + deliveryId + "/" + secret), f.env);
  assert.equal(opened.status, 200);
  const submitted = await f.router(routeRequest("/external-forms/submit/" + deliveryId + "/" + secret, "POST", {
    fullName: "External Signer", declarationAccepted: true, signatureDataUrl: png1x1
  }), f.env);
  assert.equal(submitted.status, 200);
  assert.equal((await submitted.json()).status, "Signed");
  assert.equal(f.archived.length, 1);
  assert.equal(f.notified.length, 1);
  const download = await f.router(routeRequest("/external-forms/download/" + deliveryId + "/" + secret), f.env);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("content-type"), "application/pdf");
  const signedPdf = await PDFDocument.load(await download.arrayBuffer());
  assert.equal(signedPdf.getPageCount(), 3, "the source PDF page must be preserved before signature and audit pages");
  assert.equal(f.records.get(deliveryId).status, "Signed");