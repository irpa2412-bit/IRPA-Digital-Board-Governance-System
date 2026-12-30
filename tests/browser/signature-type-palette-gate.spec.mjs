import {test,expect} from "playwright/test";

function colorChannels(value){
 const match=String(value).match(/[\d.]+/g);
 if(!match||match.length<3)throw new Error("Expected a computed RGB colour, received "+value);
 return match.slice(0,3).map(Number);
}
function luminance(value){
 return colorChannels(value).map(channel=>{
  const c=channel/255;
  return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;
 }).reduce((sum,channel,index)=>sum+channel*[0.2126,0.7152,0.0722][index],0);
}
function contrastRatio(foreground,background){
 const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
 return (values[0]+0.05)/(values[1]+0.05);
}

test("declaration gates NORMAL and PAYMENT SHEET signing choices and their palettes",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:true,requesterRole:"IT Specialist"})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html?signerOnly=false");
 const gate=page.getByTestId("signature-type-gate");
 await expect(gate).toBeVisible();
 await expect(page.getByTestId("signature-type-selection")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("01-declaration-required.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").check();
 const choices=page.getByTestId("signature-type-selection");
 const normalChoice=page.getByTestId("signature-type-normal-choice");
 const confidentialChoice=page.getByTestId("signature-type-payment-sheet-choice");
 await expect(choices).toBeVisible();
 await expect(choices.getByRole("radio")).toHaveCount(2);
 await expect(normalChoice).toBeVisible();
 await expect(confidentialChoice).toBeVisible();

 const mobileLayout=await choices.locator(".signature-type-choice-grid").evaluate(el=>({
  columns:getComputedStyle(el).gridTemplateColumns,
  scrollWidth:el.scrollWidth,
  clientWidth:el.clientWidth
 }));
 expect(mobileLayout.columns.trim().split(/\s+/)).toHaveLength(1);
 expect(mobileLayout.scrollWidth).toBeLessThanOrEqual(mobileLayout.clientWidth+1);

 const normalVisual=await normalChoice.locator(".signature-type-choice__card").evaluate(el=>({
  background:getComputedStyle(el).backgroundColor,
  foreground:getComputedStyle(el.querySelector(".signature-type-choice__title")).color
 }));
 expect(contrastRatio(normalVisual.foreground,normalVisual.background)).toBeGreaterThanOrEqual(4.5);
 await page.screenshot({path:test.info().outputPath("02-readable-signing-type-choices.png"),fullPage:true});

 await normalChoice.getByRole("radio").check();
 await expect(normalChoice).toHaveClass(/is-selected/);
 await expect(confidentialChoice).not.toHaveClass(/is-selected/);
 await expect(page.getByText("Selected: NORMAL — standard document-signing workflow.")).toBeVisible();
 const normal=page.getByTestId("normal-signature-palette");
 await expect(normal).toBeVisible();
 await expect(normal.getByRole("heading",{name:"Email-link E-signature Portal"})).toBeVisible();
 await page.screenshot({path:test.info().outputPath("03-normal-existing-signature-palette.png"),fullPage:true});

 await confidentialChoice.getByRole("radio").check();
 await expect(confidentialChoice).toHaveClass(/is-selected/);
 await expect(normalChoice).not.toHaveClass(/is-selected/);
 await expect(page.getByText("Selected: PAYMENT SHEET — individual payee signing documents.")).toBeVisible();
 const confidential=page.getByTestId("payment-sheet-palette");
 await expect(confidential).toBeVisible();
 await expect(confidential.getByRole("heading",{name:"Payment Sheet"})).toBeVisible();
 await expect(normal).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("04-payment-sheet-palette.png"),fullPage:true});

 await normalChoice.getByRole("radio").check();
 await expect(page.getByTestId("normal-signature-palette")).toBeVisible();
 await expect(page.getByTestId("payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("05-switched-back-to-normal.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").uncheck();
 await expect(page.getByTestId("signature-type-selection")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("payment-sheet-palette")).toHaveCount(0);
});

test("an IT Specialist with an active Employee Register role can see and open the Payment Sheet palette",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:true,requesterRole:"IT Specialist"})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html");
 await page.getByTestId("signature-type-declaration").locator("input").check();
 const choices=page.getByTestId("signature-type-selection");
 const normal=page.getByTestId("signature-type-normal-choice");
 const confidential=page.getByTestId("signature-type-payment-sheet-choice");
 await expect(choices.getByRole("radio")).toHaveCount(2);
 await expect(normal).toBeVisible();
 await expect(confidential).toBeVisible();
 await confidential.getByRole("radio").check();
 await expect(page.getByTestId("payment-sheet-palette")).toBeVisible();
 await expect(page.getByTestId("payment-sheet-palette").getByRole("heading",{name:"Payment Sheet"})).toBeVisible();
});


test("payment authorisation pane stays visible and explains why no items are waiting",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:false,requesterRole:""})}));
 await page.route("**/api/payment-sheets/authorisation-tasks",route=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,error:"No current authoriser authority."})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html?signerOnly=false&paneOnly=true");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane).toBeVisible();
 await expect(pane.getByRole("heading",{name:"Pending signer-row authorisations"})).toBeVisible();
 await expect(page.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("only the current Executive Director or an active ED delegate");
 await expect(pane).toBeVisible();
});


test("authoriser keeps the pane visible when authority is valid but the queue is empty",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:true,requesterRole:"IT Specialist"})}));
 await page.route("**/api/payment-sheets/authorisation-tasks",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,authority:{authorityRole:"Executive Director",capacity:"OFFICE_HOLDER"},tasks:[]})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html?signerOnly=false");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane).toBeVisible();
 await expect(page.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("No signed signer rows are currently awaiting your decision.");
 await expect(pane.getByText(/Verified authority: Executive Director/)).toBeVisible();
});


test("Payment Sheet authorisation empty state meets WCAG AA in both themes at phone and laptop widths",async({page})=>{
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:false,allowed:false,requesterRole:""})}));
 await page.route("**/api/payment-sheets/authorisation-tasks",route=>route.fulfill({status:403,contentType:"application/json",body:JSON.stringify({ok:false,error:"No current authoriser authority."})}));
 await page.setViewportSize({width:390,height:844});
 await page.goto("/tests/browser/signature-type-palette-harness.html?signerOnly=false&paneOnly=true");
 const pane=page.getByTestId("payment-sheet-authorisation-pane");
 await expect(pane).toBeVisible();
 await expect(page.getByTestId("payment-sheet-authorisation-empty-reason")).toContainText("No authorisation items are assigned to this account");
 for(const viewport of [{name:"phone",width:390,height:844},{name:"laptop",width:1440,height:900}]){
  await page.setViewportSize({width:viewport.width,height:viewport.height});
  for(const theme of ["surface-dark","surface-light"]){
   await pane.evaluate((el,name)=>{el.classList.remove("surface-dark","surface-light");el.classList.add(name);},theme);
   const measurements=await pane.evaluate(el=>{
    const style=getComputedStyle(el),status=el.querySelector('[data-testid="payment-sheet-authorisation-empty-reason"]'),button=el.querySelector("button");
    const token=name=>style.getPropertyValue(name).trim();
    const statusStyle=getComputedStyle(status),buttonStyle=getComputedStyle(button);
    const probe=document.createElement("span");el.append(probe);
    probe.style.color="var(--error)";const errorColor=getComputedStyle(probe).color;
    probe.style.color="var(--placeholder)";const placeholderColor=getComputedStyle(probe).color;
    probe.style.outline="3px solid var(--focus)";const focusColor=getComputedStyle(probe).outlineColor;
    button.disabled=true;const disabledStyle=getComputedStyle(button),disabledForeground=disabledStyle.color,disabledBackground=disabledStyle.backgroundColor;button.disabled=false;probe.remove();
    return {
     background:style.backgroundColor,
     foreground:statusStyle.color,
     errorColor,
     placeholderColor,
     focusColor,
     buttonBackground:buttonStyle.backgroundColor,
     buttonForeground:buttonStyle.color,
     buttonBorder:buttonStyle.borderTopColor,
     disabledForeground,
     disabledBackground,
     buttonHeight:button.getBoundingClientRect().height,
     buttonWidth:button.getBoundingClientRect().width,
     paneWidth:el.clientWidth,
     paneScrollWidth:el.scrollWidth,
     documentWidth:document.documentElement.scrollWidth,
     viewportWidth:window.innerWidth,
     tokens:Object.fromEntries(["--surface-raised","--text","--text-muted","--placeholder","--error","--border","--border-strong","--focus"].map(key=>[key,token(key)]))
    };
   });
   for(const [key,value] of Object.entries(measurements.tokens)) expect(value,theme+" "+key+" must be defined").not.toBe("");
   expect(contrastRatio(measurements.foreground,measurements.background),theme+" empty-state text contrast").toBeGreaterThanOrEqual(4.5);
   expect(contrastRatio(measurements.errorColor,measurements.background),theme+" error text contrast").toBeGreaterThanOrEqual(4.5);
   expect(contrastRatio(measurements.placeholderColor,measurements.background),theme+" placeholder contrast").toBeGreaterThanOrEqual(4.5);
   expect(contrastRatio(measurements.focusColor,measurements.background),theme+" focus outline contrast").toBeGreaterThanOrEqual(3);
   expect(contrastRatio(measurements.disabledForeground,measurements.disabledBackground),theme+" disabled button label contrast").toBeGreaterThanOrEqual(4.5);
   expect(contrastRatio(measurements.buttonForeground,measurements.buttonBackground),theme+" button label contrast").toBeGreaterThanOrEqual(4.5);
   expect(contrastRatio(measurements.buttonBorder,measurements.buttonBackground),theme+" button border contrast").toBeGreaterThanOrEqual(3);
   expect(measurements.buttonHeight).toBeGreaterThanOrEqual(44);
   expect(measurements.buttonWidth).toBeGreaterThanOrEqual(44);
   expect(measurements.paneScrollWidth).toBeLessThanOrEqual(measurements.paneWidth+1);
   expect(measurements.documentWidth).toBeLessThanOrEqual(measurements.viewportWidth+1);
   await page.screenshot({path:test.info().outputPath("authorisation-empty-"+viewport.name+"-"+theme+".png"),fullPage:true});
  }
 }
});
