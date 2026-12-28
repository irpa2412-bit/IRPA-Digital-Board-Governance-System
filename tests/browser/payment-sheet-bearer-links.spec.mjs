import {test,expect} from "playwright/test";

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
 await expect(pane.getByRole("alert")).toContainText("PAYMENT_SHEET_AUTHORISER_REQUIRED");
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
 await expect(pane.getByRole("alert")).toContainText("The assigned authoriser is no longer delegated.");
 expect(requests).toBeGreaterThan(0);
 await expect(pane.getByTestId("payment-sheet-authorisation-empty-reason")).toBeVisible();
});
