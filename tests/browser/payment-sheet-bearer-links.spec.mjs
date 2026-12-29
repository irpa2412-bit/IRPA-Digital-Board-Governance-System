import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";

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
});
