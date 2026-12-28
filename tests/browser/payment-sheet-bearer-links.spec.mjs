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
  }]:[];
  await route.fulfill({status:200,contentType:"application/json",headers:{"cache-control":"no-store"},body:JSON.stringify({ok:true,authority:{authorityRole:"ED Delegate",capacity:"DELEGATE"},tasks})});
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
