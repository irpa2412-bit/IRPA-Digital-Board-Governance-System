import {test,expect} from "playwright/test";
import {createHash} from "node:crypto";
import {PDFDocument} from "pdf-lib";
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

test("requester can upload a payment PDF, generate masked copies and send parallel requests",async({page})=>{
 await page.setViewportSize({width:1280,height:1800});
 const sourceDocument=await PDFDocument.create();
 const sourcePage=sourceDocument.addPage([612,792]);
 sourcePage.drawText("IRPA CONFIDENTIAL PAYMENT SOURCE",{x:40,y:740,size:16});
 sourcePage.drawText("Shared title period currency headings declaration and private signer data",{x:40,y:700,size:10});
 const sourceBytes=Buffer.from(await sourceDocument.save());
 const previewDocument=await PDFDocument.create();
 previewDocument.addPage([612,792]).drawText("Synthetic masked preview",{x:40,y:740,size:14});
 const previewBytes=Buffer.from(await previewDocument.save());
 const previewHash=createHash("sha256").update(previewBytes).digest("hex");
 const signerEmail="signer@example.org";
 const signerId="email-"+createHash("sha256").update(signerEmail).digest("hex");
 let preparedBody="",prepareCount=0,sendCount=0;
 await page.route("**/api/payment-sheets/prepare",async route=>{
  prepareCount++;preparedBody=route.request().postDataBuffer().toString("latin1");
  expect(preparedBody).toContain(`name="page:${signerId}:1"`);
  expect(preparedBody).toContain("requester-source.pdf");
  return route.fulfill({status:201,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",status:"PREPARED",signers:[{signerId,copyHash:previewHash,pageCount:1}]})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/requester-preview/**",route=>route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":previewHash,"cache-control":"no-store"},body:previewBytes}));
 await page.route("**/api/payment-sheets/PAY-test1234/send",async route=>{
  sendCount++;
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",status:"INVITATIONS_SENT",signingMode:"PARALLEL",signers:[{signerId,status:"SENT"}],ownerCollectionLinkStatus:"SENT"})});
 });
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=requester&portal=Signature%20Platform");
 await page.getByRole("checkbox",{name:/Prepare Confidential Payment Sheet/}).check();
 await page.locator('[data-confidential-payment-sheet-entry] input[type="file"]').setInputFiles({name:"confidential-payment.pdf",mimeType:"application/pdf",buffer:sourceBytes});
 await expect(page.getByText("Selected PDF: confidential-payment.pdf")).toBeVisible();
 await page.getByLabel("Email for collecting signatures (document owner)").fill("collection@example.org");
 await page.getByLabel("Confirm owner collection email").fill("collection@example.org");
 await page.getByLabel("Signer name").fill("Signer One");
 await page.getByLabel("Signer email").fill(signerEmail);
 await page.getByRole("button",{name:"Add signer"}).click();
 await page.getByLabel(/I confirm that this is an authorised confidential payment document/).check();
 const palette=page.locator('[data-payment-sheet-palette="true"]');
 await expect(palette.locator("canvas")).toBeVisible();
  await expect(palette.getByText("Page 1/1")).toBeVisible({timeout:15000});
 const sendButton=page.getByTestId("payment-sheet-send-requests");
 await expect(sendButton).toBeVisible();
 await expect(sendButton).toBeEnabled();
 await sendButton.click();
 await expect(page.getByRole("alert")).toContainText("Prepare and review the signer copies before dispatch.");
 await palette.getByLabel("Payment sheet title").fill("Synthetic field payment");
 await palette.getByRole("textbox",{name:"Payment period"}).fill("December 2026");
 await palette.getByLabel("Amount").fill("50000");
 await palette.getByLabel("Payment method").selectOption("bank_account");
 const canvas=palette.locator("canvas"),box=await canvas.boundingBox();
 const dragRegion=async(category,x,y,width,height)=>{
  await palette.getByLabel("Region type").selectOption(category);
  if(category==="row"||category==="signature")await palette.locator(".payment-assignment-grid select").nth(1).selectOption(signerId);
  await page.mouse.move(box.x+box.width*x,box.y+box.height*y);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*(x+width),box.y+box.height*(y+height),{steps:3});
  await page.mouse.up();
 };
 await dragRegion("title",.04,.04,.18,.035);
 await dragRegion("period",.04,.11,.18,.035);
 await dragRegion("currency",.04,.18,.12,.035);
 await dragRegion("headings",.04,.25,.48,.045);
 await dragRegion("declaration",.04,.33,.48,.045);
 await dragRegion("row",.04,.46,.58,.05);
 await dragRegion("signature",.74,.46,.18,.05);
 await palette.getByRole("button",{name:"Generate signer-specific copies"}).click();
 try{
   await expect(palette.getByAltText("Masked page 1 for Signer One")).toBeVisible({timeout:15000});
  }catch(error){
   const alerts=await palette.locator('[role="alert"]').allTextContents();
   throw new Error("Masked-copy generation failed. Palette error: "+alerts.join(" | ")+"; "+error.message);
  }
 await palette.getByLabel(/I reviewed every masked PNG page for this signer/).check();
 await palette.getByRole("button",{name:"Submit reviewed copies for Gateway validation"}).click();
 await expect(palette.getByText("Gateway created and stored the masked PDFs:")).toBeVisible({timeout:15000});
 expect(prepareCount).toBe(1);
 await expect(sendButton).toBeEnabled();
 await sendButton.click();
 await expect(page.getByText("All signature requests and the owner collection link were accepted by the mail transport.")).toBeVisible();
 expect(sendCount).toBe(1);
 expect(preparedBody).toContain(".png");
});

test("owner collection page fits a phone viewport and keeps rows readable",async({page})=>{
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
 test.setTimeout(65000);
 await page.setViewportSize({width:360,height:800});
 await page.route(gateway+"/signers/signer-one/open",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,signer:{signerId:"signer-one",name:"Signer One",status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:125000,currency:"TZS",paymentMethod:"mobile_money",particularsMode:"assigner",particulars:{provider:"Test Mobile",mobileNumber:"+255700000001",registeredName:"Signer One"},particularsVersion:1,particularsReady:true,sessionToken:"PAY-test1234.signer-one.session-secret"}})}));
 await page.route(gateway+"/signers/signer-one/copy.pdf**",route=>{expect(route.request().headers()["x-payment-session"]).toBe("PAY-test1234.signer-one.session-secret");expect(new URL(route.request().url()).searchParams.has("session")).toBe(false);return route.fulfill({status:200,contentType:"application/pdf",body:pdf});});
 await page.route(gateway+"/signers/signer-one/sign",route=>{expect(route.request().postDataJSON().particularsVersion).toBe(1);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"SIGNED",signedAt:new Date().toISOString(),notificationStatus:"SENT"})});});
 const started=Date.now();
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=signer");
 await expect(page.getByText("Your assigned copy")).toBeVisible();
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
