import {test,expect} from "playwright/test";

test("declaration blocks both palettes; shared roller switches NORMAL and CONFIDENTIAL",async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto("/tests/browser/signature-type-palette-harness.html");
 const gate=page.getByTestId("signature-type-gate");
 await expect(gate).toBeVisible();
 await expect(page.getByTestId("signature-type-selection-roller")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("01-declaration-required.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").check();
 const roller=page.getByRole("button",{name:"Signing type"});
 await expect(roller).toBeVisible();
 await roller.click();
 await page.getByRole("option",{name:/NORMAL/}).click();
 const normal=page.getByTestId("normal-signature-palette");
 await expect(normal).toBeVisible();
 await expect(normal.getByRole("heading",{name:"Signing Invitation"})).toBeVisible();
 await page.screenshot({path:test.info().outputPath("02-normal-existing-signature-palette.png"),fullPage:true});

 await page.getByRole("button",{name:"Signing type"}).click();
 await page.getByRole("option",{name:/CONFIDENTIAL/}).click();
 const confidential=page.getByTestId("confidential-payment-sheet-palette");
 await expect(confidential).toBeVisible();
 await expect(confidential.getByRole("heading",{name:"Payment Sheet"})).toBeVisible();
 await expect(normal).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("03-confidential-payment-sheet-palette.png"),fullPage:true});

 await page.getByRole("button",{name:"Signing type"}).click();
 await page.getByRole("option",{name:/NORMAL/}).click();
 await expect(page.getByTestId("normal-signature-palette")).toBeVisible();
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
 await page.screenshot({path:test.info().outputPath("04-switched-back-to-normal.png"),fullPage:true});

 await page.getByTestId("signature-type-declaration").locator("input").uncheck();
 await expect(page.getByTestId("signature-type-selection-roller")).toHaveCount(0);
 await expect(page.getByTestId("normal-signature-palette")).toHaveCount(0);
 await expect(page.getByTestId("confidential-payment-sheet-palette")).toHaveCount(0);
});
