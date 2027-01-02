/* global sessionStorage */
import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {mockAccessAuthoritySession} from "./helpers/mock-access-authority-session.mjs";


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
   id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"AWAITING_AUTHORISATION",requesterIdentity:{name:"Test Requester",title:"Programme Officer"},
   rows:[
    {signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z",canDecide:true},
    {signerId:"row-two",signerName:"Payee Two",amount:120000,currency:"TZS",signedAt:"2026-12-28T06:05:00.000Z",canDecide:true}
   ]
  }];
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{displayName:"Test Authoriser",appointmentTitle:"ED Delegate",authorityRole:"ED Delegate",capacity:"DELEGATE"},tasks})});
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
 await expect(pane.getByLabel("Decision for Payee One")).toHaveValue("");
 await expect(pane.getByLabel("Decision for Payee Two")).toHaveValue("REJECTED");
 await expect(pane).toContainText("Only one signed payee row may be selected at a time.");
 await pane.getByLabel("Rejection reason for Payee Two").fill("Supporting particulars need correction.");
 await pane.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await expect(pane.getByLabel("Decision for Payee Two")).toHaveValue("");
 await expect(pane.getByLabel("Decision for Payee One")).toHaveValue("AUTHORISED");
 await page.getByRole("button",{name:"Confirm my saved signature"}).click();
 await expect(page.getByRole("dialog",{name:"Confirm saved authoriser signature"})).toBeVisible();
 await page.getByRole("button",{name:"Confirm saved signature"}).click();
 await expect(pane.getByText("Signature confirmed for this decision.")).toBeVisible();
 await page.getByRole("button",{name:"Review decision"}).click();
 const finalReview=pane.getByRole("region",{name:"Final authorisation review"});
 await expect(finalReview).toBeVisible();
 await expect(finalReview).toContainText("Requester: Test Requester · Programme Officer");
 await expect(finalReview).toContainText("Authoriser: Test Authoriser · ED Delegate (DELEGATE)");
 await expect(finalReview.getByText("Payee row: Payee One")).toBeVisible();
 await expect(finalReview.getByText("Decision: AUTHORISED")).toBeVisible();
 await page.getByRole("button",{name:"Confirm and record decision"}).click();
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
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>{
  expect(route.request().headers()["x-irpa-access-session"]).toBe("fixture-access-session-executive-director");
  return route.fulfill({
  status:200,
  headers:{"content-type":"application/pdf","cache-control":"no-store","x-document-sha256":hash,"access-control-expose-headers":"x-document-sha256"},
  body:bytes
  });
 });
}

test("fresh authoriser email link requires sign-in, records the access declaration, then opens only its linked signed document",async({page})=>{
 await mockAccessAuthoritySession(page);
 let declarationAccepted=false,openCalls=0,declarationRequest=null;
 await installSignedAuthoriserPdf(page);
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  const headers=await route.request().allHeaders();
  expect(headers.authorization).toMatch(/^Bearer\s+/i);
  expect(headers["x-payment-session"]).toBeUndefined();
  expect(headers["x-irpa-access-session"]).toBe("fixture-access-session-executive-director");
  openCalls+=1;
  if(!declarationAccepted)return route.fulfill({status:428,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ACCESS_DECLARATION_REQUIRED",error:"Access-category declaration required."})});
  return route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{capacity:"DELEGATE"},task:{id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"IN_PROGRESS",rows:[{signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"}]}})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/access-declaration",async route=>{
  const headers=await route.request().allHeaders();
  expect(headers.authorization).toMatch(/^Bearer\s+/i);
  expect(headers["x-irpa-access-session"]).toBe("fixture-access-session-executive-director");
  declarationRequest={headers,body:route.request().postDataJSON()};
  declarationAccepted=true;
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,accepted:true,acceptedAt:"2026-12-28T07:00:00.000Z"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-fresh&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 const fixture=await page.evaluate(()=>window.__paymentSheetFixtureIdentity);
 await expect(page.getByRole("button",{name:"Login",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Login",exact:true}).click();
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 await page.getByLabel("IRPA registered email").fill(fixture.email);
 await page.getByLabel("Password",{exact:true}).fill(fixture.password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Confidential access declaration"})).toBeVisible();
 await expect.poll(()=>openCalls).toBeGreaterThan(0);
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
 await mockAccessAuthoritySession(page);
 let openAuthorization="";
 await installSignedAuthoriserPdf(page);
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  const headers=await route.request().allHeaders();
  openAuthorization=headers.authorization||"";
  expect(headers["x-irpa-access-session"]).toBe("fixture-access-session-executive-director");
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
 await mockAccessAuthoritySession(page);
 let observedAuthorization="";
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  const headers=await route.request().allHeaders();
  observedAuthorization=headers.authorization||"";
  expect(headers["x-irpa-access-session"]).toBe("fixture-access-session-executive-director");
  return route.fulfill({status:403,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH",error:"This Payment Sheet is not assigned to the signed-in account."})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-forwarded&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 const fixture=await page.evaluate(()=>window.__paymentSheetFixtureIdentity);
 await expect(page.getByRole("button",{name:"Login",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Login",exact:true}).click();
 await page.getByLabel("IRPA registered email").fill(fixture.email);
 await page.getByLabel("Password",{exact:true}).fill(fixture.password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential Payment Sheet"})).toBeVisible();
 await expect(page.getByRole("alert")).toContainText("different assigned authoriser account");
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
 await expect(page.getByText("PLEASE LOGIN TO IRPA-DBGS BEFORE OPENING THIS LINK",{exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"Login",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Login",exact:true}).click();
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 await expect(page.getByLabel("Password",{exact:true})).toBeVisible();
 expect(openRequests).toBe(0);
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
 await expect(page.getByLabel("Decision for Payee One")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-login-required-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-login-required-laptop.png"),fullPage:true});
});

test("a legacy authoriser payment session alone cannot expose signed rows or submit decisions",async({page})=>{
 let openRequests=0,rowReads=0,decisionWrites=0;
 await page.addInitScript(()=>window.sessionStorage.setItem("irpaPaymentSession","legacy-bearer-session"));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{openRequests++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByText("PLEASE LOGIN TO IRPA-DBGS BEFORE OPENING THIS LINK",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Login",exact:true}).click();
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 expect(openRequests).toBe(0);
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
});

test("replayed authoriser bearer invitation still requires authenticated sign-in",async({page})=>{
 let openRequests=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{openRequests++;await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser&emailSignToken=irpa-payment-authoriser.PAY-test1234."+"a".repeat(64));
 await expect(page.getByText("PLEASE LOGIN TO IRPA-DBGS BEFORE OPENING THIS LINK",{exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Login",exact:true}).click();
 await expect(page.getByLabel("IRPA registered email")).toBeVisible();
 expect(openRequests).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
});


test("an existing Finance Manager session is upgraded to the verified Executive Director authority for the ED invitation",async({page})=>{
 await mockAccessAuthoritySession(page,{initialAuthorityRole:"Finance Manager"});
 await page.addInitScript(()=>sessionStorage.setItem("irpaAccessAuthoritySessionId","fixture-access-session-finance-manager"));
 let openAuthorization="";
 await installSignedAuthoriserPdf(page);
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  const headers=await route.request().allHeaders();
  openAuthorization=headers["x-irpa-access-session"]||"";
  return route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{capacity:"OFFICE_HOLDER"},task:{id:"PAY-test1234",title:"Field allowance",period:"December 2026",status:"IN_PROGRESS",rows:[{signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"}]}})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser-signed-in&sheet=PAY-test1234&emailSignToken=irpa-payment-authoriser.PAY-test1234");
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential Payment Sheet"})).toBeVisible();
 await expect.poll(()=>openAuthorization,{message:"The authoriser open request must be made with the freshly verified Executive Director session."}).toBe("fixture-access-session-executive-director");
 await expect(page.getByText("Payee One",{exact:true})).toBeVisible();
});
