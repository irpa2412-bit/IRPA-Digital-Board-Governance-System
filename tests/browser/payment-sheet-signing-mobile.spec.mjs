import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
import {mkdirSync} from "node:fs";
import {buildPaymentSheetEmail} from "../../drive-gateway/src/paymentSheetEmail.mjs";
mkdirSync("artifacts",{recursive:true});
const gateway="**/api/payment-sheets/PAY-test1234";
const gatewayCors={"access-control-allow-origin":"http://127.0.0.1:4175","access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"authorization, content-type, x-payment-session","access-control-expose-headers":"x-document-sha256","vary":"Origin"};
const pdf="%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF";
const pdfHash=createHash("sha256").update(pdf).digest("hex");
const responsiveViewport=async page=>page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
test("IRPA signer invitation email is readable on phone and desktop",async({page})=>{
 const email=buildPaymentSheetEmail({kind:"signer",link:"https://irpa.example.org/?emailSignToken=synthetic"});
 await page.setViewportSize({width:390,height:844});
 await page.setContent(email.html);
 await expect(page.getByText("Your payment-sheet signature is requested")).toBeVisible();
 let size=await responsiveViewport(page);
 expect(size.document).toBeLessThanOrEqual(size.viewport);expect(size.body).toBeLessThanOrEqual(size.viewport);
 await page.screenshot({path:"artifacts/payment-sheet-invitation-email-phone.png",fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 size=await responsiveViewport(page);
 expect(size.document).toBeLessThanOrEqual(size.viewport);expect(size.body).toBeLessThanOrEqual(size.viewport);
 await page.screenshot({path:"artifacts/payment-sheet-invitation-email-desktop.png",fullPage:true});
});
test("IRPA one-time-code email is readable on phone and desktop and contains no sign-in link",async({page})=>{
 const email=buildPaymentSheetEmail({kind:"signer-code",code:"482917",expiresInMinutes:10});
 await page.setViewportSize({width:390,height:844});
 await page.setContent(email.html);
 await expect(page.getByText("482917")).toBeVisible();
 await expect(page.locator("a")).toHaveCount(0);
 let size=await responsiveViewport(page);
 expect(size.document).toBeLessThanOrEqual(size.viewport);expect(size.body).toBeLessThanOrEqual(size.viewport);
 await page.screenshot({path:"artifacts/payment-sheet-email-code-phone.png",fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 size=await responsiveViewport(page);
 expect(size.document).toBeLessThanOrEqual(size.viewport);expect(size.body).toBeLessThanOrEqual(size.viewport);
 await page.screenshot({path:"artifacts/payment-sheet-email-code-desktop.png",fullPage:true});
});

test("payment signer raster reveals only shared fields and the assigned signer's own row",async({page})=>{
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=mask-probe");
 await expect.poll(()=>page.evaluate(()=>typeof window.__paymentSheetMaskPixelProbe)).toBe("function");
 const pixels=await page.evaluate(()=>window.__paymentSheetMaskPixelProbe());
 expect(pixels.shared).toEqual([0,204,68,255]);
 expect(pixels.ownRow).toEqual([34,85,238,255]);
 expect(pixels.ownSignature).toEqual([187,34,221,255]);
 expect(pixels.otherSignerRow).toEqual([0,0,0,255]);
 expect(pixels.unmarkedField).toEqual([0,0,0,255]);
 expect(pixels.pageCorner).toEqual([0,0,0,255]);
});

test("actual PDF.js source rendering is raster-masked before Gateway PDF creation",async({page})=>{
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=mask-probe");
 await expect.poll(()=>page.evaluate(()=>typeof window.__paymentSheetRenderedPdfMaskProbe)).toBe("function");
 const pixels=await page.evaluate(()=>window.__paymentSheetRenderedPdfMaskProbe());
 expect(pixels.width).toBe(200);expect(pixels.height).toBe(200);
 const near=(actual,expected,tolerance=8)=>actual.slice(0,3).every((value,index)=>Math.abs(value-expected[index])<=tolerance)&&actual[3]===255;
 expect(near(pixels.shared,[0,204,51])).toBe(true);
 expect(near(pixels.ownRow,[33,84,237])).toBe(true);
 expect(near(pixels.ownSignature,[186,33,222])).toBe(true);
 expect(pixels.otherSignerRow).toEqual([0,0,0,255]);
 expect(pixels.unmarkedField).toEqual([0,0,0,255]);
 expect(pixels.pageCorner).toEqual([0,0,0,255]);
});

test("owner collection page fits a phone viewport and keeps rows readable",async({page})=>{
 page.on("console",message=>console.log("[PAYMENT_SHEET_OWNER_CONSOLE]",message.type(),message.text()));
 page.on("pageerror",error=>console.log("[PAYMENT_SHEET_OWNER_PAGEERROR]",error.message));
 page.on("requestfailed",request=>console.log("[PAYMENT_SHEET_OWNER_REQUEST_FAILED]",request.url(),request.failure()?.errorText));
 page.on("response",response=>{if(response.url().includes("/api/payment-sheets/"))console.log("[PAYMENT_SHEET_OWNER_RESPONSE]",response.status(),response.url());});
 await page.setViewportSize({width:360,height:800});
 const ownerAssetSessionHeaders=[];
 await page.route(/\/api\/payment-sheets\/PAY-test1234\/(?:collection|source\.pdf|compiled\.pdf|requester-signed\/s1\.pdf|requester-payment-details\/s1\.pdf)(?:\?.*)?$/,async route=>{
  const cors={"access-control-allow-origin":"*","access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"authorization, x-payment-session, content-type","access-control-expose-headers":"x-document-sha256"};
  if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers:cors});
  const url=new URL(route.request().url());
  if(url.pathname.endsWith("/requester-signed/s1.pdf")||url.pathname.endsWith("/requester-payment-details/s1.pdf"))return route.fulfill({status:200,contentType:"application/pdf",headers:cors,body:pdf});
  if(url.pathname.endsWith("/collection")){
   expect(url.searchParams.has("session")).toBe(false);
   return route.fulfill({status:200,contentType:"application/json",headers:cors,body:JSON.stringify({ok:true,id:"PAY-test1234",title:"Field payments",period:"December 2026",status:"IN_PROGRESS",sessionToken:"owner-session",sourceHash:pdfHash,compiledSheetHash:pdfHash,rows:[{signerId:"s1",signerName:"Signer One",status:"SIGNED",signedAt:"2026-12-25T10:00:00Z"},{signerId:"s2",signerName:"Signer Two",status:"PENDING",signedAt:null},{signerId:"s3",signerName:"Signer Three",status:"PENDING",signedAt:null}]})});
  }
  ownerAssetSessionHeaders.push(route.request().headers()["x-payment-session"]||"");
  return route.fulfill({status:200,contentType:"application/pdf",headers:{...cors,"x-document-sha256":pdfHash},body:pdf});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=owner");
 await expect(page.getByText("Signer One")).toBeVisible();
 await expect(page.getByText("Signer Three")).toBeVisible();
 await expect(page.locator("tbody tr")).toHaveCount(3);
 await expect(page.locator("tbody tr").nth(0).locator("td").nth(1)).toHaveText("Signed");
 await expect(page.locator("tbody tr").nth(1).locator("td").nth(1)).toHaveText("Pending");
 await expect(page.locator("tbody tr").nth(2).locator("td").nth(1)).toHaveText("Pending");
 const signedDownloadPromise=page.waitForEvent("download");
 await page.getByRole("button",{name:"Download signed document"}).click();
 expect((await signedDownloadPromise).suggestedFilename()).toBe("IRPA-signed-payment-document.pdf");
 const detailsDownloadPromise=page.waitForEvent("download");
 await page.getByRole("button",{name:"Download Gateway payment details"}).click();
 expect((await detailsDownloadPromise).suggestedFilename()).toBe("IRPA-payment-particulars.pdf");
 await expect.poll(()=>ownerAssetSessionHeaders.includes("owner-session")).toBe(true);
 const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 expect(dimensions.document,JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
 expect(dimensions.body,JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
});
test("signer page fits a phone viewport and completes a signing interaction in under 60 seconds",async({page})=>{
 page.on("console",message=>console.log("[PAYMENT_SHEET_SIGNER_CONSOLE]",message.type(),message.text()));
 page.on("pageerror",error=>console.log("[PAYMENT_SHEET_SIGNER_PAGEERROR]",error.message));
 page.on("requestfailed",request=>console.log("[PAYMENT_SHEET_SIGNER_REQUEST_FAILED]",request.url(),request.failure()?.errorText));
 page.on("response",response=>{if(response.url().includes("/api/payment-sheets/"))console.log("[PAYMENT_SHEET_SIGNER_RESPONSE]",response.status(),response.url());});
 test.setTimeout(65000);
 await page.setViewportSize({width:360,height:800});
 await page.route(gateway+"/signers/signer-one/open",route=>{
  expect(route.request().headers().authorization).toBeUndefined();
  return route.fulfill({status:200,contentType:"application/json",headers:gatewayCors,body:JSON.stringify({ok:true,requiresCode:true,maskedEmail:"p•••@example.invalid",codeExpiresAt:new Date(Date.now()+600000).toISOString(),attemptsRemaining:5})});
 });
 await page.route(gateway+"/signers/signer-one/verify-code",route=>{
  expect(route.request().headers().authorization).toBeUndefined();
  expect(route.request().postDataJSON().code).toBe("123456");
  return route.fulfill({status:200,contentType:"application/json",headers:gatewayCors,body:JSON.stringify({ok:true,id:"PAY-test1234",signer:{signerId:"signer-one",name:"Signer One",status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:125000,currency:"TZS",paymentMethod:"mobile_money",particularsMode:"assigner",particulars:{provider:"Test Mobile",mobileNumber:"+255700000001",registeredName:"Signer One"},particularsVersion:1,particularsReady:true,sessionToken:"PAY-test1234.signer-one.session-secret"}})});
 });
 await page.route(gateway+"/signers/signer-one/copy.pdf**",route=>{expect(route.request().headers()["x-payment-session"]).toBe("PAY-test1234.signer-one.session-secret");expect(new URL(route.request().url()).searchParams.has("session")).toBe(false);return route.fulfill({status:200,contentType:"application/pdf",headers:{...gatewayCors,"x-document-sha256":pdfHash},body:pdf});});
 await page.route(gateway+"/signers/signer-one/session",route=>route.fulfill({status:200,contentType:"application/json",headers:gatewayCors,body:JSON.stringify({ok:true,signer:{signerId:"signer-one",name:"Signer One",status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:125000,currency:"TZS",paymentMethod:"mobile_money",particularsMode:"assigner",particulars:{provider:"Test Mobile",mobileNumber:"+255700000001",registeredName:"Signer One"},particularsVersion:1,particularsReady:true,sessionToken:"PAY-test1234.signer-one.session-secret"}})}));
 await page.route(gateway+"/signers/signer-one/sign",route=>{expect(route.request().postDataJSON().particularsVersion).toBe(1);return route.fulfill({status:200,contentType:"application/json",headers:gatewayCors,body:JSON.stringify({ok:true,status:"SIGNED",signedAt:new Date().toISOString(),notificationStatus:"SENT"})});});
 const started=Date.now();
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=signer");
 await expect(page.getByText("Verify your invited email")).toBeVisible();
 await expect(page.getByLabel("One-time email code")).toBeVisible();
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
 await expect(page.getByText(/No account, password or IRPA profile is required/)).toBeVisible();
 await page.getByLabel("One-time email code").fill("123456");
 await page.getByRole("button",{name:"Verify code and open your payment row"}).click();
 await expect(page.getByText("Your assigned copy")).toBeVisible();
 await page.screenshot({path:"artifacts/payment-sheet-signer-phone.png",fullPage:true});
 await page.setViewportSize({width:1365,height:900});
 await page.screenshot({path:"artifacts/payment-sheet-signer-desktop.png",fullPage:true});
 await page.setViewportSize({width:360,height:800});
 await page.getByRole("button",{name:"Draw or type signature"}).click();
 await page.getByRole("button",{name:"Type",exact:true}).click();
 await page.getByLabel("Type your signature").fill("Synthetic Signer");
 await page.getByRole("button",{name:"Confirm Signature"}).click();
 await page.getByLabel("I confirm that these payment particulars are correct.").check();
 await page.getByLabel("I consent to sign this payment sheet electronically.").check();
 await page.getByRole("button",{name:"Sign this payment sheet"}).click();
 await expect(page.getByText("Your signature has been recorded.")).toBeVisible({timeout:15000});
 await expect(page.getByTitle("Your masked payment-sheet copy")).toHaveCount(0);
 const signingMs=Date.now()-started;console.log("[PAYMENT_SHEET_SIGNING_TIME_MS] "+signingMs);
 expect(signingMs).toBeLessThan(60000);
 const phoneDimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 expect(phoneDimensions.document,JSON.stringify(phoneDimensions)).toBeLessThanOrEqual(phoneDimensions.viewport);
 expect(phoneDimensions.body,JSON.stringify(phoneDimensions)).toBeLessThanOrEqual(phoneDimensions.viewport);
 await page.setViewportSize({width:1365,height:900});
 await expect(page.getByText("Your assigned copy")).toBeVisible();
 const desktopDimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 expect(desktopDimensions.document,JSON.stringify(desktopDimensions)).toBeLessThanOrEqual(desktopDimensions.viewport);
 expect(desktopDimensions.body,JSON.stringify(desktopDimensions)).toBeLessThanOrEqual(desktopDimensions.viewport);

});
