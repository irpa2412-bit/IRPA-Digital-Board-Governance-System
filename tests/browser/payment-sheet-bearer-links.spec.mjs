import {test,expect} from "playwright/test";

const firstRow={signerId:"row-one",signerName:"Payee One",amount:90000,currency:"TZS",signedAt:"2026-12-28T06:00:00.000Z"};
const secondRow={signerId:"row-two",signerName:"Payee Two",amount:120000,currency:"TZS",signedAt:"2026-12-28T06:05:00.000Z"};

test("authoriser bearer invitation opens without login, refreshes signed rows and submits a drawn signature on phone and laptop",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let openHeaders=null,openBody=null,refreshHeaders=null,decisionHeaders=null,decisionBody=null;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openHeaders=route.request().headers();openBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",status:"AWAITING_AUTHORISATION",sessionToken:"PAY-test1234.authoriser.session-secret",rows:[firstRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{
  refreshHeaders=route.request().headers();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",rows:[firstRow,secondRow]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{
  decisionHeaders=route.request().headers();decisionBody=route.request().postDataJSON();
  await route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"PARTIALLY_AUTHORISED",allDecided:false,requesterNotificationStatus:"SENT"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.locator('[data-payment-sheet-authoriser-page="true"]')).toBeVisible();
 await expect(page.getByRole("heading",{name:"Authoriser review — confidential payment sheet"})).toBeVisible();
 await expect(page.getByText("Payee One")).toBeVisible();
 expect(openHeaders?.authorization).toBeUndefined();
 expect(openBody?.token).toBe("PAY-test1234."+"a".repeat(64));
 await expect(page.getByLabel("Decision for Payee One")).toBeVisible();
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("authoriser-bearer-laptop.png"),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await page.getByRole("button",{name:"Refresh signed payee rows"}).click();
 await expect(page.getByText("Payee Two")).toBeVisible();
 expect(refreshHeaders?.authorization).toBeUndefined();
 expect(refreshHeaders?.["x-payment-session"]).toBe("PAY-test1234.authoriser.session-secret");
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
 expect(decisionHeaders?.["x-payment-session"]).toBe("PAY-test1234.authoriser.session-secret");
 expect(decisionBody?.signature?.type).toBe("drawn");
 expect(decisionBody?.signature?.value).toMatch(/^data:image\/png;base64,/);
 expect(decisionBody?.decisions).toEqual([
  {signerId:"row-one",decision:"AUTHORISED",reason:""},
  {signerId:"row-two",decision:"REJECTED",reason:"The supporting particulars need correction."}
 ]);
});

test("authoriser bearer session displays live delegation rejection from the Gateway",async({page})=>{
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field allowances",period:"December 2026",sessionToken:"PAY-test1234.authoriser.session-secret",rows:[firstRow]})}));
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",route=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED",error:"The assigned authoriser is no longer delegated."})}));
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByText("Payee One")).toBeVisible();
 await page.getByLabel("Decision for Payee One").selectOption("AUTHORISED");
 const canvas=page.getByLabel("Draw authoriser signature"),bounds=await canvas.boundingBox();
 await page.mouse.move(bounds.x+35,bounds.y+90);await page.mouse.down();await page.mouse.move(bounds.x+140,bounds.y+60,{steps:6});await page.mouse.up();
 await page.getByRole("button",{name:"Submit authorisation decisions"}).click();
 await expect(page.getByRole("alert")).toContainText("The assigned authoriser is no longer delegated.");
});

test("replayed authoriser bearer invitation is rejected without exposing signed payee rows or requiring login",async({page})=>{
 let openAuthorization=null;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  openAuthorization=route.request().headers().authorization;
  await route.fulfill({status:410,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_AUTHORISER_LINK_REDEEMED",error:"This authoriser invitation has already been redeemed, replaced or revoked."})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
 await expect(page.getByRole("alert")).toContainText("already been redeemed");
 expect(openAuthorization).toBeUndefined();
 await expect(page.getByText("Payee One")).toHaveCount(0);
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
});
