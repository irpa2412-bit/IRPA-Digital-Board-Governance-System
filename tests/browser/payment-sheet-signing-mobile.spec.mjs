import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
const blockedProductionRequests=[];
const blockedProductionSuffixes=[".workers.dev",".web.app",".firebaseapp.com",".firebaseio.com",".cloudfunctions.net"];
const blockedProductionHosts=new Set(["firestore.googleapis.com","identitytoolkit.googleapis.com","securetoken.googleapis.com","firebasestorage.googleapis.com"]);
const isProductionHost=host=>{
 const value=String(host||"").toLowerCase();
 return value==="api.cloudflare.com"||value==="mail.irpa.or.tz"||blockedProductionHosts.has(value)||blockedProductionSuffixes.some(suffix=>value.endsWith(suffix));
};
test.beforeEach(async({page})=>{
 blockedProductionRequests.length=0;
 await page.route("**/*",async route=>{
  const url=new URL(route.request().url());
  if(isProductionHost(url.hostname)){
   blockedProductionRequests.push(url.href);
   await route.abort("blockedbyclient");
   return;
  }
  await route.continue();
 });
});
test.afterEach(()=>{
 expect(blockedProductionRequests,"browser attempted to contact a production service").toEqual([]);
});
const gateway="**/api/payment-sheets/PAY-test1234";
const pdf="%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF";
const pdfHash=createHash("sha256").update(pdf).digest("hex");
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
 await page.route(gateway+"/signers/signer-one/open",async route=>{expect(route.request().headers().authorization).toBeUndefined();expect(route.request().postDataJSON().token).toBe("PAY-test1234.signer-one.test-token");return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,signer:{signerId:"signer-one",name:"Signer One",status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:125000,currency:"TZS",paymentMethod:"mobile_money",particularsMode:"assigner",particulars:{provider:"Test Mobile",mobileNumber:"+255700000001",registeredName:"Signer One"},particularsVersion:1,particularsReady:true,sessionToken:"PAY-test1234.signer-one.session-secret"}})});});
 await page.route(gateway+"/signers/signer-one/copy.pdf**",route=>{expect(route.request().headers()["x-payment-session"]).toBe("PAY-test1234.signer-one.session-secret");expect(route.request().headers().authorization).toBeUndefined();expect(new URL(route.request().url()).searchParams.has("session")).toBe(false);return route.fulfill({status:200,contentType:"application/pdf",body:pdf});});
 await page.route(gateway+"/signers/signer-one/sign",route=>{expect(route.request().headers().authorization).toBeUndefined();expect(route.request().headers()["x-payment-session"]).toBe("PAY-test1234.signer-one.session-secret");expect(route.request().postDataJSON().particularsVersion).toBe(1);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"SIGNED",signedAt:new Date().toISOString(),notificationStatus:"SENT"})});});
 const started=Date.now();
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=signer");
 await expect(page.getByText("Your assigned copy")).toBeVisible();
 const assignedPdfLink=page.getByRole("link",{name:"Open assigned PDF"});
 await expect(assignedPdfLink).toBeVisible();
 await expect(assignedPdfLink).toHaveAttribute("href",/^blob:/);
 await expect(assignedPdfLink).toHaveAttribute("target","_blank");
 await expect(assignedPdfLink).toHaveAttribute("rel","noopener noreferrer");
 const openedPdfPagePromise=page.context().waitForEvent("page");
 await assignedPdfLink.click();
 const openedPdfPage=await openedPdfPagePromise;
 expect(openedPdfPage.isClosed()).toBe(false);
 await openedPdfPage.close();
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("payee-bearer-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("payee-bearer-laptop.png"),fullPage:true});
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
 const dimensions=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
 expect(dimensions.document,JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
 expect(dimensions.body,JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport);
});


test("payee email link opens without requiring login even when the browser already has a signed-in account",async({page})=>{
 let openHeaders=null,copyHeaders=null;
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/PAY-test1234/signers/signer-one/open",async route=>{
  openHeaders=await route.request().allHeaders();
  expect(openHeaders.authorization).toBeUndefined();
  expect(route.request().postDataJSON().token).toBe("PAY-test1234.signer-one.test-token");
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,signer:{signerId:"signer-one",name:"Signer One",status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:125000,currency:"TZS",paymentMethod:"mobile_money",particularsMode:"assigner",particulars:{provider:"Test Mobile",mobileNumber:"+255700000001",registeredName:"Signer One"},particularsVersion:1,particularsReady:true,sessionToken:"PAY-test1234.signer-one.session-secret"}})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/signers/signer-one/copy.pdf",async route=>{
  copyHeaders=await route.request().allHeaders();
  expect(copyHeaders.authorization).toBeUndefined();
  expect(copyHeaders["x-payment-session"]).toBe("PAY-test1234.signer-one.session-secret");
  return route.fulfill({status:200,contentType:"application/pdf",body:pdf});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=signer-authenticated&sheet=PAY-test1234");
 await expect(page.getByText("Your assigned copy")).toBeVisible();
 await expect(page.getByLabel("Email address")).toHaveCount(0);
 await expect(page.getByLabel("Password")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("payee-already-authenticated-phone.png"),fullPage:true});
 await page.setViewportSize({width:1440,height:900});
 await page.screenshot({path:test.info().outputPath("payee-already-authenticated-laptop.png"),fullPage:true});
 expect(openHeaders).not.toBeNull();
 expect(copyHeaders).not.toBeNull();
});
