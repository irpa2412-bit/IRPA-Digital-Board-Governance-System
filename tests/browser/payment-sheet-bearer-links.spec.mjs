import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";

 fix/payment-bearer-full-document-lifecycle-20261228
const firstRow={signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"};
const secondRow={signerId:"row-two",signerName:"Payee Two",amount:120000,currency:"TZS",signedAt:"2026-12-28T06:05:00.000Z"};

async function signedPdfFixture(){
 const pdf=await PDFDocument.create({updateMetadata:false});
 pdf.addPage([612,792]).drawText("COMPLETE SIGNED PAYMENT SHEET",{x:42,y:720});
 pdf.addPage([612,792]).drawText("PAYEE PARTICULARS AND SIGNATURE",{x:42,y:720});
 const bytes=Buffer.from(await pdf.save({useObjectStreams:false,updateMetadata:false}));
 return {bytes,hash:createHash("sha256").update(bytes).digest("hex")};
}
async function drawSignature(page){
 const canvas=page.getByLabel("Draw authoriser signature"),bounds=await canvas.boundingBox();
 expect(bounds).toBeTruthy();
 await page.mouse.move(bounds.x+35,bounds.y+90);await page.mouse.down();
 await page.mouse.move(bounds.x+110,bounds.y+65,{steps:8});
 await page.mouse.move(bounds.x+180,bounds.y+100,{steps:8});
 await page.mouse.up();
}

test("authenticated assigned authoriser reviews signed rows and records row decisions on phone and laptop",async({page})=>{
 const pdf=await signedPdfFixture();await page.setViewportSize({width:390,height:844});
 let openHeaders=null,openBody=null,refreshHeaders=null,decisionHeaders=null,decisionBody=null;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openHeaders=route.request().headers();openBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",status:"AWAITING_AUTHORISATION",sessionToken:"PAY-test1234.authoriser.session-1",rows:[firstRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{
  refreshHeaders=route.request().headers();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",rows:[firstRow,secondRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  decisionHeaders=route.request().headers();decisionBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"PARTIALLY_AUTHORISED",allDecided:false,requesterNotificationStatus:"SENT"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser&auth=1");
 await expect(page.locator('[data-payment-sheet-authoriser-page="true"]')).toBeVisible();
 await expect(page.getByText("Payee One")).toBeVisible();
 await expect(page.getByText("Page 1 of 2")).toBeVisible();
 await expect(page.getByText("Page 2 of 2")).toBeVisible();
 expect(openHeaders?.authorization).toMatch(/^Bearer /);
 expect(openBody?.token).toBe("PAY-test1234."+"a".repeat(64));
 await page.screenshot({path:test.info().outputPath("authoriser-authenticated-phone.png"),fullPage:true});


test("Payment Sheet authorisation inbox sends an authenticated identity token and never a bearer session",async({page})=>{
 let observed=null;
 await page.route("**/api/payment-sheets/authorisation-tasks",async route=>{
  observed=await route.request().allHeaders();
  await route.fulfill({status:403,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_AUTHORISER_REQUIRED",error:"Only the current Executive Director or active ED delegate may view pending authorisations."})});
 });
 await page.goto("/tests/browser/signature-type-palette-harness.html?paneOnly=true");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane).toBeVisible();
 await expect(pane.getByRole("heading",{name:"Pending signer-row authorisations"})).toBeVisible();
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("only the current Executive Director or an active ED delegate");
 await expect.poll(()=>observed).not.toBeNull();
 expect(observed.authorization).toMatch(/^Bearer\s+/i);
 expect(observed["x-payment-session"]).toBeUndefined();
 expect(observed["x-payment-authoriser-session"]).toBeUndefined();
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("only the current Executive Director or an active ED delegate");
});

test("a signed-in authoriser whose current ED delegation is revoked cannot load or decide rows",async({page})=>{
 let requests=0;
 await page.route("**/api/payment-sheets/authorisation-tasks",async route=>{
  requests+=1;
  expect(route.request().headers().authorization).toMatch(/^Bearer\s+/i);
  await route.fulfill({status:403,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_AUTHORISER_REQUIRED",error:"The assigned authoriser is no longer delegated."})});
 });
 await page.goto("/tests/browser/signature-type-palette-harness.html?paneOnly=true");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane).toBeVisible();
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("only the current Executive Director or an active ED delegate");
 expect(requests).toBeGreaterThan(0);
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toBeVisible();
});

test("a selected signed-in authoriser confirms a signature and decides one payee row at a time",async({page})=>{
 let decisionRequest=null;
 await page.route("**/api/payment-sheets/authorisation-tasks",async route=>{
  const tasks=decisionRequest?[]:[{
   id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"AWAITING_AUTHORISATION",
   rows:[
    {signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"},
    {signerId:"row-two",signerName:"Payee Two",amount:120000,currency:"TZS",signedAt:"2026-12-28T06:05:00.000Z"}
   ]
  }];
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{authorityRole:"ED Delegate",capacity:"DELEGATE"},tasks})});
 });
 const reviewPdf=await PDFDocument.create({updateMetadata:false});
 reviewPdf.addPage([612,792]).drawText("Complete signed Payment Sheet review copy",{x:40,y:740,size:14});
 const reviewPdfBytes=Buffer.from(await reviewPdf.save({useObjectStreams:false,updateMetadata:false}));
 const reviewPdfHash=createHash("sha256").update(reviewPdfBytes).digest("hex");
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",async route=>{
  await route.fulfill({status:200,headers:{"content-type":"application/pdf","cache-control":"no-store","x-document-sha256":reviewPdfHash,"access-control-expose-headers":"x-document-sha256"},body:reviewPdfBytes});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  const headers=await route.request().allHeaders();
  decisionRequest={headers,body:route.request().postDataJSON()};
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,status:"IN_PROGRESS",allDecided:false,requesterNotificationStatus:"SENT"})});
 });
 await page.goto("/tests/browser/signature-type-palette-harness.html?paneOnly=true");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane.getByText("Payee One")).toBeVisible();
 await expect(pane.getByText("Payee Two")).toBeVisible();
 await expect(page.locator('iframe[title="Complete signed Payment Sheet PAY-test1234"]')).toBeVisible();
 await pane.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await pane.getByLabel("Decision for Payee Two").selectOption("REJECTED");
 await pane.getByLabel("Rejection reason for Payee Two").fill("Supporting particulars need correction.");
 await page.getByRole("button",{name:"Submit selected decision"}).click();
 await expect(pane.getByRole("alert")).toContainText("one signed payee row at a time");
 expect(decisionRequest).toBeNull();
 await pane.getByLabel("Decision for Payee Two").selectOption("");
 await page.getByRole("button",{name:"Draw my signature"}).click();
 const canvas=page.getByLabel("Draw signature"),bounds=await canvas.boundingBox();
 expect(bounds).toBeTruthy();
 await page.mouse.move(bounds.x+20,bounds.y+bounds.height/2);
 await page.mouse.down();
 await page.mouse.move(bounds.x+100,bounds.y+bounds.height/2-18,{steps:5});
 await page.mouse.move(bounds.x+190,bounds.y+bounds.height/2+6,{steps:5});
 await page.mouse.up();
 await page.getByRole("button",{name:"Confirm Signature"}).click();
 await expect(pane.getByText("Signature confirmed for this decision.")).toBeVisible();
 await page.getByRole("button",{name:"Submit selected decision"}).click();
 await expect.poll(()=>decisionRequest).not.toBeNull();
 expect(decisionRequest.headers.authorization).toMatch(/^Bearer\s+/i);
 expect(decisionRequest.headers["x-payment-session"]).toBeUndefined();
 expect(decisionRequest.body.decisions).toHaveLength(1);
 expect(decisionRequest.body.decisions[0].signerId).toBe("row-one");
 expect(decisionRequest.body.signature).toEqual(expect.objectContaining({type:"drawn"}));
 expect(decisionRequest.body.signature.value).toMatch(/^data:image\/png;base64,/);
 await expect(pane.getByText("The selected signer-row decision was recorded.")).toBeVisible();
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("No signed signer rows");
});


async function installSignedAuthoriserPdf(page){
 const document=await PDFDocument.create({updateMetadata:false});
 document.addPage([612,792]).drawText("Complete signed confidential Payment Sheet",{x:40,y:740,size:14});
 const bytes=Buffer.from(await document.save({useObjectStreams:false,updateMetadata:false}));
 const hash=createHash("sha256").update(bytes).digest("hex");
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({
  status:200,
  headers:{"content-type":"application/pdf","cache-control":"no-store","x-document-sha256":hash,"access-control-expose-headers":"x-document-sha256"},
  body:bytes
 }));
}

test("fresh authoriser email link requires sign-in, records the access declaration, then opens only its linked signed document",async({page})=>{
 let declarationAccepted=false,openCalls=0,declarationRequest=null;
 await installSignedAuthoriserPdf(page);
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  const headers=await route.request().allHeaders();
  expect(headers.authorization).toMatch(/^Bearer\s+/i);
  expect(headers["x-payment-session"]).toBeUndefined();
  openCalls+=1;
  if(!declarationAccepted)return route.fulfill({status:428,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED",error:"Access-category declaration required."})});
  return route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{capacity:"DELEGATE"},task:{id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"IN_PROGRESS",rows:[{signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"}]}})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/access-declaration",async route=>{
  const headers=await route.request().allHeaders();
  expect(headers.authorization).toMatch(/^Bearer\s+/i);
  declarationRequest={headers,body:route.request().postDataJSON()};
  declarationAccepted=true;
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,accepted:true,acceptedAt:"2026-12-28T07:00:00.000Z"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-fresh&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 const fixture=await page.evaluate(()=>window.__paymentSheetFixtureIdentity);
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 await page.getByLabel("IRPA registered email").fill(fixture.email);
 await page.getByLabel("Password",{exact:true}).fill(fixture.password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Confidential access declaration"})).toBeVisible();
 await expect(page.getByText("Payee One",{exact:true}),"no document details are visible before the access declaration").toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-access-gate-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-access-gate-laptop.png"),fullPage:true});
 await page.getByRole("button",{name:"Accept and open this Payment Sheet"}).click();
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential Payment Sheet"})).toBeVisible();
 await expect(page.getByText("Payee One",{exact:true})).toBeVisible();
 await expect(page.locator('iframe[title="Complete signed confidential Payment Sheet"]')).toBeVisible();
 await expect(page.getByText("IRPA Digital Governance Workspace",{exact:true})).toHaveCount(0,"the invitation route must not detour through the dashboard");
 expect(declarationRequest).not.toBeNull();
 expect(declarationRequest.body).toEqual(expect.objectContaining({accepted:true,version:"IRPA-PAYMENT-SHEET-AUTHORISER-ACCESS-1.0"}));
 expect(openCalls).toBeGreaterThanOrEqual(2);
 expect(page.url()).toContain("mode=authoriser-fresh");
});

test("already signed-in authoriser returns to the emailed document without another login prompt",async({page})=>{
 let openAuthorization="";
 await installSignedAuthoriserPdf(page);
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openAuthorization=(await route.request().allHeaders()).authorization||"";
  return route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{capacity:"OFFICE_HOLDER"},task:{id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"IN_PROGRESS",rows:[{signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"}]}})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-signed-in&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential Payment Sheet"})).toBeVisible();
 await expect(page.getByLabel("IRPA registered email")).toHaveCount(0);
 await expect(page.getByLabel("Password",{exact:true})).toHaveCount(0);
 await expect(page.getByText("Payee One",{exact:true})).toBeVisible();
 await expect(page.locator('iframe[title="Complete signed confidential Payment Sheet"]')).toBeVisible();
 await page.screenshot({path:test.info().outputPath("authoriser-direct-open-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-direct-open-laptop.png"),fullPage:true});
 expect(openAuthorization).toMatch(/^Bearer\s+/i);
});

test("forwarded authoriser link refuses a different signed-in user without disclosing the document",async({page})=>{
 let observedAuthorization="";
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  observedAuthorization=(await route.request().allHeaders()).authorization||"";
  return route.fulfill({status:403,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH",error:"This Payment Sheet is not assigned to the signed-in account."})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-forwarded&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 const fixture=await page.evaluate(()=>window.__paymentSheetFixtureIdentity);
 await page.getByLabel("IRPA registered email").fill(fixture.email);
 await page.getByLabel("Password",{exact:true}).fill(fixture.password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential Payment Sheet"})).toBeVisible();
 await expect(page.getByRole("alert")).toContainText("not assigned to the signed-in account");
 await expect(page.getByText("Payee One",{exact:true})).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-forwarded-refused-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-forwarded-refused-laptop.png"),fullPage:true});
 expect(observedAuthorization).toMatch(/^Bearer\s+/i);
});

test("forwarded authoriser invitation cannot open confidential rows without sign-in",async({page})=>{
 let openRequests=0,rowReads=0,decisionWrites=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{openRequests++;await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 await expect(page.getByLabel("Password",{exact:true})).toBeVisible();
 expect(openRequests).toBe(0);
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
 await expect(page.getByLabel("Decision for Payee One")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-login-required-phone.png"),fullPage:true});
 main
 await page.setViewportSize({width:1440,height:900});
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.screenshot({path:test.info().outputPath("authoriser-authenticated-laptop.png"),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:"Refresh signed payee rows and document"}).click();
 await expect(page.getByText("Payee Two")).toBeVisible();
 expect(refreshHeaders?.authorization).toMatch(/^Bearer /);
 expect(refreshHeaders?.["x-payment-session"]).toBe("PAY-test1234.authoriser.session-1");
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await page.getByLabel("Decision for Payee Two").selectOption("REJECTED");
 await page.getByLabel("Rejection reason for Payee Two").fill("The supporting particulars need correction.");
 await drawSignature(page);
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByText("Decisions recorded. Refresh signed payee rows to review any later signatures.")).toBeVisible();
 expect(decisionHeaders?.authorization).toMatch(/^Bearer /);
 expect(decisionHeaders?.["x-payment-session"]).toBe("PAY-test1234.authoriser.session-1");
 expect(decisionBody?.signature?.type).toBe("drawn");
 expect(decisionBody?.decisions).toEqual([
  {signerId:"row-one",decision:"AUTHORISED",reason:""},
  {signerId:"row-two",decision:"REJECTED",reason:"The supporting particulars need correction."}
 ]);
});

 fix/payment-bearer-full-document-lifecycle-20261228
test("a forwarded authoriser invitation without sign-in exposes no payment rows or document",async({page})=>{
 let openCalls=0,rowReads=0,decisionWrites=0;
 await page.route("**/api/payment-sheets/PAY-test1234/**",async route=>{
  const url=route.request().url();
  if(url.endsWith("/authoriser/open"))openCalls++;
  if(url.endsWith("/authoriser/rows"))rowReads++;
  if(url.endsWith("/authorisation"))decisionWrites++;
  await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.locator('[data-payment-sheet-authoriser-login="true"]')).toBeVisible();
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 await expect(page.getByLabel("Password")).toBeVisible();

test("a legacy authoriser payment session alone cannot expose signed rows or submit decisions",async({page})=>{
 let openRequests=0,rowReads=0,decisionWrites=0;
 await page.addInitScript(()=>sessionStorage.setItem("irpaPaymentSession","legacy-bearer-session"));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{openRequests++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 expect(openRequests).toBe(0);
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 main
 await expect(page.getByText("Payee One")).toHaveCount(0);
 expect(openCalls).toBe(0);expect(rowReads).toBe(0);expect(decisionWrites).toBe(0);
});

test("Gateway rejects a signed-in authoriser immediately after ED delegation is revoked",async({page})=>{
 const pdf=await signedPdfFixture();
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",sessionToken:"PAY-test1234.authoriser.session-2",rows:[firstRow]})}));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",route=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED",error:"The assigned authoriser is no longer delegated."})}));
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser&auth=1");
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await drawSignature(page);
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByRole("alert")).toContainText("The assigned authoriser is no longer delegated.");
});

 fix/payment-bearer-full-document-lifecycle-20261228
test("a redeemed authoriser invitation cannot be replayed even by a signed-in account",async({page})=>{
 const pdf=await signedPdfFixture();let openCount=0,decided=false;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openCount++;
  if(decided){await route.fulfill({status:410,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_AUTHORISER_LINK_REDEEMED",error:"This authoriser invitation has already been decided."})});return;}
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",sessionToken:"PAY-test1234.authoriser.session-3",rows:[firstRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  decided=true;await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"AUTHORISED",allDecided:true,requesterNotificationStatus:"SENT"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser&auth=1");
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await drawSignature(page);
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByText("All payee rows have a recorded decision. This invitation session is closed.")).toBeVisible();
 await page.reload();
 await expect(page.getByRole("alert")).toContainText("already been redeemed");
 expect(openCount).toBe(2);

test("replayed authoriser bearer invitation still requires authenticated sign-in",async({page})=>{
 let openRequests=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{openRequests++;await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser&emailSignToken=irpa-payment-authoriser.PAY-test1234."+"a".repeat(64));
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 expect(openRequests).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
 main
});
