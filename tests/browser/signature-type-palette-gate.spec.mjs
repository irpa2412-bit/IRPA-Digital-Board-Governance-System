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

test("declaration gates both high-contrast signing choices and their palettes",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:true,authorityRole:"Finance Personnel"})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html");
 const gate=page.getByTestId("signature-type-gate");
 await expect(gate).toBeVisible();
 await expect(page.getByTestId("signature-type-selection")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("01-declaration-required.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").check();
 const choices=page.getByTestId("signature-type-selection");
 const normalChoice=page.getByTestId("signature-type-normal-choice");
 const confidentialChoice=page.getByTestId("signature-type-confidential-choice");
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
 await expect(normal.getByRole("heading",{name:"Signing Invitation"})).toBeVisible();
 await page.screenshot({path:test.info().outputPath("03-normal-existing-signature-palette.png"),fullPage:true});

 await confidentialChoice.getByRole("radio").check();
 await expect(confidentialChoice).toHaveClass(/is-selected/);
 await expect(normalChoice).not.toHaveClass(/is-selected/);
 await expect(page.getByText("Selected: CONFIDENTIAL — confidential Payment Sheet palette.")).toBeVisible();
 const confidential=page.getByTestId("confidential-payment-sheet-palette");
 await expect(confidential).toBeVisible();
 await expect(confidential.getByRole("heading",{name:"Payment Sheet"})).toBeVisible();
 await expect(normal).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("04-confidential-payment-sheet-palette.png"),fullPage:true});

 await normalChoice.getByRole("radio").check();
 await expect(page.getByTestId("normal-signature-palette")).toBeVisible();
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("05-switched-back-to-normal.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").uncheck();
 await expect(page.getByTestId("signature-type-selection")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
});

test("unlisted authority cannot see or open the CONFIDENTIAL palette",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route("**/api/payment-sheets/palette-access",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,allowed:false,authorityRole:null})}));
 await page.goto("/tests/browser/signature-type-palette-harness.html");
 await page.getByTestId("signature-type-declaration").locator("input").check();
 const choices=page.getByTestId("signature-type-selection");
 await expect(choices.getByRole("radio")).toHaveCount(1);
 await expect(page.getByTestId("signature-type-normal-choice")).toBeVisible();
 await expect(page.getByTestId("signature-type-confidential-choice")).toHaveCount(0);
 await expect(page.getByText(/reserved for the Executive Director, Director of Internal Oversight and registered Finance Persons/i)).toBeVisible();
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
 await page.getByTestId("signature-type-normal-choice").getByRole("radio").check();
 await expect(page.getByTestId("normal-signature-palette")).toBeVisible();
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
});
