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
  if(preparedBody.includes('"dataMode":"ACTUAL"'))return route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,code:"PAYMENT_SHEET_ACTUAL_DATA_GATE_CLOSED",error:"ACTUAL data access is closed. This payment sheet was not saved as TRIAL."})});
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
 await page.getByLabel("Confirm owner's collection email").fill("collection@example.org");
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
 const canvas=palette.locator("canvas");
 const dragRegion=async(category,x,y,width,height)=>{
  await palette.getByLabel("Region type").selectOption(category);
  if(category==="row"||category==="signature")await palette.locator(".payment-assignment-grid select").nth(1).selectOption(signerId);
  await canvas.scrollIntoViewIfNeeded();
  const box=await canvas.boundingBox();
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
 await palette.getByLabel("Data mode").selectOption("ACTUAL");
 await expect(palette.getByText(/ACTUAL submission is rejected by Gateway/)).toBeVisible();
 const actualConfirm=palette.getByLabel(/I confirm this sheet contains actual IRPA data/);
 await actualConfirm.check();
 await palette.getByRole("button",{name:"Submit reviewed copies for Gateway validation"}).click();
 await expect(palette.getByRole("alert")).toContainText("ACTUAL data access is closed");
 await expect(palette.getByText("Gateway created and stored the masked PDFs:")).toHaveCount(0);
 expect(preparedBody).toContain('"dataMode":"ACTUAL"');
 await palette.getByLabel("Data mode").selectOption("TRIAL");
 await palette.getByRole("button",{name:"Submit reviewed copies for Gateway validation"}).click();
 await expect(palette.getByText("Gateway created and stored the masked PDFs:")).toBeVisible({timeout:15000});
 expect(prepareCount).toBe(2);
 expect(preparedBody).toContain('"dataMode":"TRIAL"');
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
 await page.screenshot({path:test.info().outputPath("owner-collection-three-signer-statuses.png"),fullPage:true});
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


test("D74 three-signer confidential payment slice produces isolated copies, signer particulars and owner evidence",async({page})=>{
 const signers=[
  {name:"Synthetic Aster",email:"owner@example.org",amount:"50123",bank:"100000000001",method:"bank_account"},
  {name:"Synthetic Beryl",email:"synthetic-beryl@example.test",amount:"62456",bank:"200000000002",method:"mobile_money"},
  {name:"Synthetic Cedar",email:"synthetic-cedar@example.test",amount:"73987",bank:"300000000003",method:"bank_account"}
 ].map(s=>({...s,uid:"email-"+createHash("sha256").update(s.email).digest("hex")}));
 const ownerEmail="owner@example.org";
 const sourceDocument=await PDFDocument.create();
 const sourcePage=sourceDocument.addPage([612,792]);
 sourcePage.drawText("Synthetic shared payment title",{x:40,y:760,size:12});
 sourcePage.drawText("Synthetic period December 2026",{x:40,y:730,size:10});
 sourcePage.drawText("Currency TZS",{x:40,y:700,size:10});
 sourcePage.drawText("Signer | Amount | Bank account",{x:40,y:665,size:10});
 sourcePage.drawText("Confidential payment declaration",{x:40,y:640,size:10});
 const rowY=[600,480,360];
 signers.forEach((s,i)=>sourcePage.drawText(s.name+" | "+s.amount+" TZS | "+s.bank,{x:40,y:rowY[i],size:12}));
 const sourceBytes=Buffer.from(await sourceDocument.save({useObjectStreams:false}));
 const previewPdfs=new Map(),previewHashes=new Map();
 for(let i=0;i<signers.length;i++){
  const s=signers[i],doc=await PDFDocument.create(),p=doc.addPage([612,792]);
  p.drawText("Confidential masked copy for "+s.name,{x:40,y:760,size:12});
  p.drawText(s.name+" | "+s.amount+" TZS | "+s.bank,{x:40,y:rowY[i],size:12});
  const bytes=Buffer.from(await doc.save({useObjectStreams:false}));
  previewPdfs.set(s.uid,bytes);previewHashes.set(s.uid,createHash("sha256").update(bytes).digest("hex"));
 }
 const signerPayload=signers.map(s=>({signerId:s.uid,copyHash:previewHashes.get(s.uid),pageCount:1}));
 let prepareCount=0,sendCount=0,preparedBody="";
 await page.route("**/api/payment-sheets/prepare",async route=>{
  prepareCount++;preparedBody=route.request().postDataBuffer().toString("latin1");
  return route.fulfill({status:201,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",status:"PREPARED",signers:signerPayload})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/requester-preview/**",async route=>{
  const id=new URL(route.request().url()).pathname.split("/").at(-1).replace(/\.pdf$/,"");
  const bytes=previewPdfs.get(id);if(!bytes)return route.fulfill({status:404,body:"missing"});
  return route.fulfill({status:200,contentType:"application/pdf",headers:{"x-document-sha256":previewHashes.get(id),"cache-control":"no-store"},body:bytes});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/send",async route=>{
  sendCount++;
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,id:"PAY-test1234",status:"INVITATIONS_SENT",signingMode:"PARALLEL",signers:signers.map(s=>({signerId:s.uid,status:"SENT"})),ownerCollectionLinkStatus:"SENT"})});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=requester&portal=Signature%20Platform&ownerSignerUid="+encodeURIComponent(signers[0].uid));
 await page.getByRole("checkbox",{name:/Prepare Confidential Payment Sheet/}).check();
 await page.locator('[data-confidential-payment-sheet-entry] input[type="file"]').setInputFiles({name:"synthetic-confidential-payment.pdf",mimeType:"application/pdf",buffer:sourceBytes});
 await page.getByLabel("Email for collecting signatures (document owner)").fill(ownerEmail);
 await page.getByLabel("Confirm owner's collection email").fill(ownerEmail);
 for(const s of signers){
  await page.getByLabel("Signer name").fill(s.name);
  await page.getByLabel("Signer email").fill(s.email);
  await page.getByRole("button",{name:"Add signer"}).click();
 }
 await page.getByLabel(/I confirm that this is an authorised confidential payment document/).check();
 const palette=page.locator('[data-payment-sheet-palette="true"]');
 await expect(palette.locator("canvas")).toBeVisible();
 await expect(palette.getByText("Page 1/1")).toBeVisible({timeout:20000});
 for(let i=0;i<signers.length;i++){
  await palette.getByLabel("Amount").nth(i).fill(signers[i].amount);
  await palette.getByLabel("Payment method").nth(i).selectOption(signers[i].method);
 }
 await palette.getByRole("button",{name:"Generate signer-specific copies"}).click();
 await expect(palette.getByTestId("payment-sheet-missing-regions")).toContainText("Mark Synthetic Aster's payment row on page 1.");
 const canvas=palette.getByTestId("payment-sheet-source-canvas");
 expect(await canvas.count()).toBe(1);
 await expect(canvas).toBeVisible();
 const markingInstructions=palette.getByTestId("payment-sheet-marking-instructions");
 const dragRegion=async(category,x,y,width,height,signer)=>{
  await palette.getByLabel("Region type").selectOption(category);
  if(signer)await palette.getByLabel("Signer",{exact:true}).selectOption(signer.uid);
  await canvas.scrollIntoViewIfNeeded();
  const box=await canvas.boundingBox();
  const instructionBox=await markingInstructions.boundingBox();
  expect(instructionBox.y).toBeGreaterThanOrEqual(0);
  expect(instructionBox.y+instructionBox.height).toBeLessThanOrEqual(844);
  await page.mouse.move(box.x+box.width*x,box.y+box.height*y);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*(x+width),box.y+box.height*(y+height),{steps:4});
  await page.mouse.up();
 };
 await dragRegion("title",.04,.035,.30,.035);
 await expect(palette.getByTestId("payment-sheet-marked-region")).toHaveCount(1);
 await dragRegion("period",.04,.075,.32,.035);
 await dragRegion("currency",.04,.115,.20,.035);
 await dragRegion("headings",.04,.155,.55,.035);
 await dragRegion("declaration",.04,.19,.55,.035);
 for(let i=0;i<signers.length;i++){
  const y=[.23,.38,.53][i],height=i===2?.12:.08;
  await dragRegion("row",.04,y,.58,height,signers[i]);
  await dragRegion("signature",.74,y,.18,height,signers[i]);
 }
 await expect(palette.locator('[data-testid="payment-sheet-missing-regions"]')).toHaveCount(0);
 const canvasFit=await canvas.boundingBox();
 expect(canvasFit.height).toBeLessThanOrEqual(514,"390x844 phone view must fit the complete PDF page without mid-drag scrolling");
 await page.screenshot({path:test.info().outputPath("requester-three-signers-phone-390x844.png"),fullPage:true});
 await canvas.scrollIntoViewIfNeeded();
 await page.screenshot({path:test.info().outputPath("requester-marking-phone-390x844-viewport.png"),fullPage:false});
 await page.setViewportSize({width:1440,height:900});
 await canvas.scrollIntoViewIfNeeded();
 const laptopCanvas=await canvas.boundingBox();
 expect(laptopCanvas.height).toBeLessThanOrEqual(570,"1440x900 laptop view must fit the complete PDF page without mid-drag scrolling");
 await page.screenshot({path:test.info().outputPath("requester-three-signers-laptop-1440x900.png"),fullPage:true});
 await page.screenshot({path:test.info().outputPath("requester-marking-laptop-1440x900-viewport.png"),fullPage:false});
 await page.setViewportSize({width:390,height:844});
 await palette.getByRole("button",{name:"Generate signer-specific copies"}).click();
 for(const s of signers){
  const alt="Masked page 1 for "+s.name;
  await expect(palette.getByAltText(alt)).toBeVisible({timeout:20000});
  const imageEvidence=await page.evaluate(async altText=>{
   const img=[...document.querySelectorAll("img")].find(item=>item.alt===altText);
   if(!img)throw new Error("Masked image not found: "+altText);
   const response=await fetch(img.src),bytes=new Uint8Array(await response.arrayBuffer()),bitmap=await window.createImageBitmap(new Blob([bytes],{type:"image/png"}));
   const canvas=document.createElement("canvas");canvas.width=bitmap.width;canvas.height=bitmap.height;
   const context=canvas.getContext("2d",{willReadFrequently:true});context.drawImage(bitmap,0,0);
   const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
   const boxes=[[.23,.31],[.35,.44],[.50,.59]];
   const visible=boxes.map(([top,bottom])=>{let count=0;for(let y=Math.floor(top*canvas.height);y<Math.floor(bottom*canvas.height);y++)for(let x=Math.floor(.03*canvas.width);x<Math.floor(.65*canvas.width);x++){const n=(y*canvas.width+x)*4;if(pixels[n]>10||pixels[n+1]>10||pixels[n+2]>10)count++;}return count;});
   return {bytes:Array.from(bytes),visible,width:canvas.width,height:canvas.height};
  },alt);
  const raw=Buffer.from(imageEvidence.bytes);
  for(const other of signers.filter(item=>item.uid!==s.uid)){
   expect(raw.includes(Buffer.from(other.name))).toBe(false);
   expect(raw.includes(Buffer.from(other.amount))).toBe(false);
   expect(raw.includes(Buffer.from(other.bank))).toBe(false);
  }
  const ownIndex=signers.findIndex(item=>item.uid===s.uid);
  expect(imageEvidence.visible[ownIndex]).toBeGreaterThan(0);
  for(let i=0;i<signers.length;i++)if(i!==ownIndex)expect(imageEvidence.visible[i]).toBe(0,"another signer's row pixels must be completely masked");
  await palette.getByAltText(alt).screenshot({path:test.info().outputPath("masked-"+s.name.toLowerCase().replace(/\s+/g,"-")+".png")});
  await palette.getByLabel(/I reviewed every masked PNG page for this signer/).nth(ownIndex).check();
 }
 await palette.getByRole("button",{name:"Submit reviewed copies for Gateway validation"}).click();
 await expect(palette.getByText("Gateway created and stored the masked PDFs:")).toBeVisible({timeout:20000});
 expect(prepareCount).toBe(1);
 for(const s of signers){
  const bytes=previewPdfs.get(s.uid),text=await page.evaluate(async base64=>window.__paymentSheetInspectPdf(base64),bytes.toString("base64"));
  const own=signers.findIndex(item=>item.uid===s.uid);
  expect(text.text).toContain(s.name);expect(text.text).toContain(s.amount);expect(text.text).toContain(s.bank);
  for(const other of signers.filter(item=>item.uid!==s.uid)){
   expect(text.text).not.toContain(other.name);expect(text.text).not.toContain(other.amount);expect(text.text).not.toContain(other.bank);
   expect(bytes.includes(Buffer.from(other.name))).toBe(false);
   expect(bytes.includes(Buffer.from(other.amount))).toBe(false);
   expect(bytes.includes(Buffer.from(other.bank))).toBe(false);
  }
  expect(text.inkCounts[own]).toBeGreaterThan(0);
  for(let i=0;i<3;i++)if(i!==own)expect(text.inkCounts[i]).toBe(0,"rendered PDF must not contain another signer's row");
 }
 const sendButton=page.getByTestId("payment-sheet-send-requests");
 await expect(sendButton).toBeEnabled();await sendButton.click();
 await expect(page.getByText("All signature requests and the owner collection link were accepted by the mail transport.")).toBeVisible();
 expect(sendCount).toBe(1);
 expect(preparedBody).not.toContain(signers[0].bank);
 expect(preparedBody).not.toContain(signers[1].bank);
 expect(preparedBody).not.toContain(signers[2].bank);
});

test("each synthetic signer sees only their own PDF, enters bank or mobile particulars, and signs",async({page})=>{
 const signers=[
  {id:"signer-aster",name:"Synthetic Aster",amount:"50123",bank:"100000000001",method:"bank_account"},
  {id:"signer-beryl",name:"Synthetic Beryl",amount:"62456",bank:"200000000002",method:"mobile_money"},
  {id:"signer-cedar",name:"Synthetic Cedar",amount:"73987",bank:"300000000003",method:"bank_account"}
 ];
 const pdfs=new Map();
 for(let i=0;i<signers.length;i++){
  const doc=await PDFDocument.create(),p=doc.addPage([612,792]);
  p.drawText(signers[i].name+" | "+signers[i].amount+" TZS | "+signers[i].bank,{x:40,y:[600,450,300][i],size:12});
  pdfs.set(signers[i].id,Buffer.from(await doc.save({useObjectStreams:false})));
 }
 let activeId="",savedPayload=null;
 await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=mask-probe");
 await expect.poll(()=>page.evaluate(()=>typeof window.__paymentSheetInspectPdf)).toBe("function");
 await page.route("**/api/payment-sheets/PAY-test1234/signers/*/open",async route=>{
  const id=new URL(route.request().url()).pathname.split("/").at(-2),index=signers.findIndex(s=>s.id===id);
  if(index<0)return route.fulfill({status:404,body:"unknown signer"});
  activeId=id;
  const s=signers[index];
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,signer:{signerId:s.id,name:s.name,status:"PENDING",signatureField:{page:1,x:70,y:45,width:20,height:10},amount:Number(s.amount),currency:"TZS",paymentMethod:s.method,particularsMode:"signer",particulars:{},particularsReady:false,particularsVersion:0,sessionToken:"session-"+s.id}})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/signers/*/copy.pdf",async route=>{
  const id=new URL(route.request().url()).pathname.split("/").at(-2);
  if(id!==activeId)return route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,error:"Signer copy access denied."})});
  expect(route.request().headers()["x-payment-session"]).toBe("session-"+id);
  return route.fulfill({status:200,contentType:"application/pdf",body:pdfs.get(id)});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/signers/*/particulars",async route=>{
  savedPayload=route.request().postDataJSON();
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,particularsVersion:1,status:"PENDING"})});
 });
 await page.route("**/api/payment-sheets/PAY-test1234/signers/*/sign",async route=>{
  expect(route.request().postDataJSON().particularsVersion).toBe(1);
  return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:"SIGNED",signedAt:"2026-12-26T12:00:00Z",notificationStatus:"SENT"})});
 });
 for(let i=0;i<signers.length;i++){
  const s=signers[i],ownPdf=pdfs.get(s.id),ownText=await page.evaluate(async base64=>window.__paymentSheetInspectPdf(base64),ownPdf.toString("base64"));
  expect(ownText.text).toContain(s.name);expect(ownText.text).toContain(s.amount);expect(ownText.text).toContain(s.bank);
  for(const other of signers.filter(item=>item.id!==s.id)){
   expect(ownPdf.includes(Buffer.from(other.name))).toBe(false);
   expect(ownPdf.includes(Buffer.from(other.amount))).toBe(false);
   expect(ownPdf.includes(Buffer.from(other.bank))).toBe(false);
   expect(ownText.text).not.toContain(other.name);expect(ownText.text).not.toContain(other.amount);expect(ownText.text).not.toContain(other.bank);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto("/tests/browser/payment-sheet-signing-harness.html?mode=signer&paymentSignerToken=PAY-test1234."+s.id+".synthetic-token");
  await expect(page.getByText("Your assigned copy")).toBeVisible({timeout:15000});
  await expect(page.getByText(s.name,{exact:false})).toBeVisible();
  await page.screenshot({path:test.info().outputPath("signer-"+s.id+"-masked-page-and-particulars.png"),fullPage:true});
  const bodyText=await page.locator("body").innerText();
  for(const other of signers.filter(item=>item.id!==s.id)){expect(bodyText).not.toContain(other.name);expect(bodyText).not.toContain(other.amount);expect(bodyText).not.toContain(other.bank);}
  if(i===0){
   const cross=await page.evaluate(async()=>fetch("/api/payment-sheets/PAY-test1234/signers/signer-beryl/copy.pdf",{headers:{"X-Payment-Session":"session-signer-aster"}}).then(r=>r.status));
   expect(cross).toBe(403,"signer one cannot fetch signer two's PDF by changing the signer ID");
  }
  const form=page.getByRole("heading",{name:"Your payment particulars"}).locator("..");
  if(s.method==="mobile_money"){
   await expect(form.getByLabel("Mobile provider")).toBeVisible();
   await expect(form.getByLabel("Mobile number")).toBeVisible();
   await expect(form.getByLabel("Registered name")).toBeVisible();
  }else{
   await expect(form.getByLabel("Bank name")).toBeVisible();
   await expect(form.getByLabel("Account name")).toBeVisible();
   await expect(form.getByLabel("Account number")).toBeVisible();
   await expect(form.getByLabel("Branch / SWIFT")).toBeVisible();
  }
  if(i<2)await page.screenshot({path:test.info().outputPath("particulars-"+(s.method==="mobile_money"?"mobile":"bank")+".png"),fullPage:true});
  if(s.method==="mobile_money"){
   await form.getByLabel("Mobile provider").fill("Synthetic Mobile Network");
   await form.getByLabel("Mobile number").fill("+255700000002");
   await form.getByLabel("Registered name").fill(s.name);
  }else{
   await form.getByLabel("Bank name").fill("Synthetic Test Bank");
   await form.getByLabel("Account name").fill(s.name);
   await form.getByLabel("Account number").fill("90000000000"+(i+1));
   await form.getByLabel("Branch / SWIFT").fill("SYNTH001");
  }
  await form.getByRole("button",{name:"Save encrypted particulars"}).click();
  await expect(page.getByLabel("I confirm that these payment particulars are correct.")).toBeVisible();
  expect(savedPayload?.particulars).toBeTruthy();
  const responseValues=JSON.stringify(savedPayload);
  expect(responseValues).toContain("Synthetic");
  const browserStorage=await page.evaluate(()=>JSON.stringify({local:Object.values(window.localStorage),session:Object.values(window.sessionStorage)}));
  expect(browserStorage).not.toContain("90000000000");
  await page.getByLabel("I confirm that these payment particulars are correct.").check();
  await page.getByRole("button",{name:"Draw or type signature"}).click();
  await page.getByRole("button",{name:"Type",exact:true}).click();
  await page.getByLabel("Type your signature").fill("Synthetic Signer");
  await page.getByRole("button",{name:"Confirm Signature"}).click();
  await page.getByLabel("I consent to sign this payment sheet electronically.").check();
  await expect(page.getByRole("button",{name:"Sign this payment sheet"})).toBeEnabled();
  await page.screenshot({path:test.info().outputPath("signer-"+s.id+"-ready-to-sign.png"),fullPage:true});
  await page.getByRole("button",{name:"Sign this payment sheet"}).click();
  await expect(page.getByText("Your signature has been recorded.")).toBeVisible({timeout:15000});
  await expect(page.getByTitle("Your masked payment-sheet copy")).toHaveCount(0);
 }
});
