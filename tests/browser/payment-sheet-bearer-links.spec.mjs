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

async function expectEveryPdfPage(page){
 const root=page.getByRole("region",{name:"Complete signed payment sheet"});
 await expect(root).toBeVisible();
 await expect(page.getByText("Page 1 of 2")).toBeVisible();
 await expect(page.getByText("Page 2 of 2")).toBeVisible();
 await expect.poll(()=>root.locator('canvas[data-rendered="true"]').count(),{timeout:20000}).toBe(2);
}

test("authoriser bearer invitation opens without login, survives refresh, renders every page and submits decisions on phone and laptop",async({page})=>{
 const pdf=await signedPdfFixture();
 await page.setViewportSize({width:390,height:844});
 let openCount=0,sessionToken="",openHeaders=null,openBody=null,refreshHeaders=null,decisionHeaders=null,decisionBody=null;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openCount++;sessionToken="PAY-test1234.authoriser.session-"+openCount;
  openHeaders=route.request().headers();openBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",status:"AWAITING_AUTHORISATION",sessionToken,sessionExpiresAt:null,rows:[firstRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash,"cache-control":"no-store"},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{
  refreshHeaders=route.request().headers();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",rows:[firstRow,secondRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  decisionHeaders=route.request().headers();decisionBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"PARTIALLY_AUTHORISED",allDecided:false,requesterNotificationStatus:"SENT"})});

test("forwarded authoriser invitation cannot open confidential rows without sign-in",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let requestHeaders=null,requestBody=null,rowReads=0,decisionWrites=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  requestHeaders=route.request().headers();requestBody=route.request().postDataJSON();
  await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});
 main
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 fix/payment-bearer-full-document-lifecycle-20261228
 await expect(page.locator('[data-payment-sheet-authoriser-page="true"]')).toBeVisible();
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential payment sheet"})).toBeVisible();
 await expect(page.getByText("Payee One")).toBeVisible();
 await expectEveryPdfPage(page);
 expect(openHeaders?.authorization).toBeUndefined();
 expect(openBody?.token).toBe("PAY-test1234."+"a".repeat(64));
 await expect(page.getByLabel("Decision for Payee One")).toBeVisible();
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await expectEveryPdfPage(page);
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-laptop.png"),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.reload();
 await expectEveryPdfPage(page);
 expect(openCount).toBe(2,"refresh reopens the same invitation and renews its item session");
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-refresh.png"),fullPage:true});
 await page.getByRole("button",{name:"Refresh signed payee rows"}).click();
 await expect(page.getByText("Payee Two")).toBeVisible();
 expect(refreshHeaders?.authorization).toBeUndefined();
 expect(refreshHeaders?.["x-payment-session"]).toBe(sessionToken);
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 await page.getByLabel("Decision for Payee Two").selectOption("REJECTED");
 await page.getByLabel("Rejection reason for Payee Two").fill("The supporting particulars need correction.");
 const canvas=page.getByLabel("Draw authoriser signature");
 const bounds=await canvas.boundingBox();
 expect(bounds).toBeTruthy();
 await page.mouse.move(bounds.x+35,bounds.y+90);
 await page.mouse.down();
 await page.mouse.move(bounds.x+110,bounds.y+65,{steps:8});
 await page.mouse.move(bounds.x+180,bounds.y+100,{steps:8});
 await page.mouse.move(bounds.x+250,bounds.y+60,{steps:8});
 await page.mouse.up();
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByText("Decisions recorded. Refresh signed payee rows to review any later signatures.")).toBeVisible();
 expect(decisionHeaders?.authorization).toBeUndefined();
 expect(decisionHeaders?.["x-payment-session"]).toBe(sessionToken);
 expect(decisionBody?.signature?.type).toBe("drawn");
 expect(decisionBody?.signature?.value).toMatch(/^data:image\/png;base64,/);
 expect(decisionBody?.decisions).toEqual([
  {signerId:"row-one",decision:"AUTHORISED",reason:""},
  {signerId:"row-two",decision:"REJECTED",reason:"The supporting particulars need correction."}
 ]);
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-decisions.png"),fullPage:true});
});

test("authoriser bearer session displays live delegation rejection from the Gateway",async({page})=>{
 const pdf=await signedPdfFixture();
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",sessionToken:"PAY-test1234.authoriser.session-secret",sessionExpiresAt:null,rows:[firstRow]})}));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",route=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED",error:"The assigned authoriser is no longer delegated."})}));
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 const canvas=page.getByLabel("Draw authoriser signature"),bounds=await canvas.boundingBox();
 await page.mouse.move(bounds.x+35,bounds.y+90);await page.mouse.down();await page.mouse.move(bounds.x+140,bounds.y+60,{steps:6});await page.mouse.up();
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByRole("alert")).toContainText("The assigned authoriser is no longer delegated.");
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
});

test("authoriser bearer invitation remains usable until decision and is closed after decision",async({page})=>{
 const pdf=await signedPdfFixture();
 let decided=false,openCount=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openCount++;
  if(decided){await route.fulfill({status:410,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_AUTHORISER_LINK_REDEEMED",error:"This authoriser invitation has already been decided."})});return;}
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",sessionToken:"PAY-test1234.authoriser.session-"+openCount,sessionExpiresAt:null,rows:[firstRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/document.pdf",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":pdf.hash},body:pdf.bytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  decided=true;
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"AUTHORISED",allDecided:true,requesterNotificationStatus:"SENT"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 const canvas=page.getByLabel("Draw authoriser signature"),bounds=await canvas.boundingBox();
 await page.mouse.move(bounds.x+35,bounds.y+90);await page.mouse.down();await page.mouse.move(bounds.x+140,bounds.y+60,{steps:6});await page.mouse.up();
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByText("All payee rows have a recorded decision. This invitation session is closed.")).toBeVisible();
 await page.reload();
 await expect(page.getByRole("alert")).toContainText("already been decided");
 expect(openCount).toBe(2);
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);

 await expect(page.getByRole("alert")).toContainText("Authentication is required.");
 expect(requestHeaders?.authorization).toBeUndefined();
 expect(requestBody?.token).toBe("PAY-test1234."+"a".repeat(64));
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
 await expect(page.getByLabel("Decision for Payee One")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-login-required-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-login-required-laptop.png"),fullPage:true});
});

test("an authoriser payment session alone cannot expose signed rows or submit decisions",async({page})=>{
 let rowReads=0,decisionWrites=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",route=>route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})}));
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByRole("alert")).toContainText("Authentication is required.");
 expect(rowReads).toBe(0);
 expect(decisionWrites).toBe(0);
 await expect(page.getByText("Payee One")).toHaveCount(0);
});

test("replayed authoriser bearer invitation is still blocked before sign-in",async({page})=>{
 let openAuthorization=null;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openAuthorization=route.request().headers().authorization;
  await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByRole("alert")).toContainText("Authentication is required.");
 expect(openAuthorization).toBeUndefined();
 await expect(page.getByText("Payee One")).toHaveCount(0);
 main
});
