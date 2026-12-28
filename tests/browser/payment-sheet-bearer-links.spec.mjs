import {test,expect} from "playwright/test";

test("forwarded authoriser invitation cannot open confidential rows without sign-in",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let requestHeaders=null,requestBody=null,rowReads=0,decisionWrites=0;
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/open",async route=>{
  requestHeaders=route.request().headers();requestBody=route.request().postDataJSON();
  await route.fulfill({status:401,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:false,code:"AUTH_REQUIRED",error:"Authentication is required."})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/authoriser/rows",async route=>{rowReads++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.route("**/api/payment-sheets/PAY-test1234/authorisation",async route=>{decisionWrites++;await route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({ok:false,code:"AUTH_REQUIRED"})});});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=authoriser");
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
});
