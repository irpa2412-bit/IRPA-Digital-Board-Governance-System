import {test,expect} from "playwright/test";
import {initializeTestEnvironment} from "@firebase/rules-unit-testing";
import {readFileSync} from "node:fs";
let env,users={};
const projectId="demo-irpa-dgbs";
const authBase="http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key";
async function createAuthUser(email,password){
 const response=await fetch(authBase,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true})});
 const data=await response.json();if(!response.ok)throw new Error("Auth emulator signup failed: "+JSON.stringify(data));return data.localId;
}
test.beforeAll(async()=>{
 env=await initializeTestEnvironment({projectId,firestore:{rules:readFileSync("firestore.rules","utf8")}});
 for(const [key,email,password] of [["gis","gis-e2e@example.test","GIS-e2e-Password!2026"],["admin","admin-e2e@example.test","Admin-e2e-Password!2026"],["outsider","outsider-e2e@example.test","Outsider-e2e-Password!2026"]])users[key]=await createAuthUser(email,password);
 await env.withSecurityRulesDisabled(async context=>{
  const db=context.firestore();
  await db.doc("members/"+users.gis).set({uid:users.gis,status:"Active",role:"GIS Officer",department:"GIS Unit",unit:"GIS & Remote Sensing Unit"});
  await db.doc("adminProfiles/"+users.admin).set({active:true,role:"Administrator",email:"admin-e2e@example.test"});
  await db.doc("members/"+users.outsider).set({uid:users.outsider,status:"Active",role:"Outreach Officer",department:"Outreach",unit:"Outreach Unit"});
  await db.doc("systemSettings/actualDataAccess").set({enabled:true,status:"OPEN",finalTestsAttested:true});
  await db.doc("gisFieldEntries/seed-production").set({project:"GIS Seed Project",activity:"Emulator fixture",locationName:"Seed Production Site",latitude:-2.5,longitude:36.7,recordedAt:"2026-12-03T08:00:00.000Z",fieldTeam:"Synthetic test team",notes:"synthetic only",createdByUid:users.gis,createdByEmail:"gis-e2e@example.test",createdByName:"GIS Test User",createdByRole:"GIS Officer",recordOrigin:"PRODUCTION",trialData:false,isTrial:false,status:"RECORDED",createdAt:new Date("2026-12-03T08:00:00.000Z"),updatedAt:new Date("2026-12-03T08:00:00.000Z")});
 });
});
test.afterAll(async()=>{await env?.cleanup()});
test("GIS user can use map, draft preview, save, filter, SAMPLE mode and valid KML; desktop/mobile screenshots",async({page},testInfo)=>{
 await page.setViewportSize({width:1440,height:1000});
 await page.goto("/tests/fixtures/gis-e2e.html?identity=gis");
 await page.waitForFunction(()=>window.__gisFixtureReady===true||Boolean(window.__gisFixtureError));
 expect(await page.evaluate(()=>window.__gisFixtureError||null)).toBeNull();
 await expect(page.locator("[data-testid=gis-map-pane]")).toBeVisible();
 await expect(page.locator("[data-testid=gis-how-to]")).toBeVisible();
 await expect(page.getByRole("region",{name:/OpenStreetMap with IRPA field markers/})).toBeVisible();
 await page.getByLabel("Project / programme *").fill("GIS Browser Project");
 await page.getByLabel("Field activity *").fill("Browser test survey");
 await page.getByLabel("Location / site name *").fill("Browser Test Site");
 await page.getByLabel("Latitude · WGS 84 *").fill("-2.55");
 await page.getByLabel("Longitude · WGS 84 *").fill("36.75");
 await expect(page.getByText(/Preview, not saved yet · -2.550000, 36.750000/)).toBeVisible();
 await expect(page.getByText("PREVIEW · NOT SAVED")).toBeVisible();
 await page.getByRole("button",{name:"Save GPS field entry"}).click();
 await expect(page.locator(".gis-table").getByText("Browser Test Site",{exact:true})).toBeVisible({timeout:20000});
 await expect(page.getByRole("button",{name:/Show Browser Test Site/})).toBeVisible();
 await page.getByLabel("Project",{exact:true}).selectOption("GIS Browser Project");
 await expect(page.getByText("Browser Test Site",{exact:true})).toBeVisible();
 await page.getByTestId("sample-mode-toggle").click();
 await expect(page.getByText(/SAMPLE · SAMPLE A/)).toBeVisible();
 await page.getByTestId("sample-mode-toggle").click();
 await page.getByLabel("Project",{exact:true}).selectOption("All");
 const downloadPromise=page.waitForEvent("download");
 await page.getByTestId("download-kml").click();
 const download=await downloadPromise, path=await download.path();
 const xml=readFileSync(path,"utf8");
 const parsed=await page.evaluate(source=>{const doc=new DOMParser().parseFromString(source,"application/xml");return {root:doc.documentElement.localName,namespace:doc.documentElement.namespaceURI,parserError:doc.getElementsByTagName("parsererror").length,placemarks:doc.getElementsByTagNameNS("http://www.opengis.net/kml/2.2","Placemark").length,origins:[...doc.getElementsByTagNameNS("http://www.opengis.net/kml/2.2","Data")].map(x=>x.getAttribute("name"))}},xml);
 expect(parsed.root).toBe("kml");expect(parsed.namespace).toBe("http://www.opengis.net/kml/2.2");expect(parsed.parserError).toBe(0);expect(parsed.placemarks).toBeGreaterThan(0);expect(parsed.origins).toContain("recordOrigin");
 expect(parsed.placemarks).toBe(1);
 expect(xml).toContain("Seed Production Site");
 expect(xml).not.toContain("synthetic only");
 expect(xml).not.toContain("gis-e2e@example.test");
 await page.screenshot({path:testInfo.outputPath("gis-desktop.png"),fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator("[data-testid=gis-map-pane]")).toBeVisible();
 await expect(page.locator("[data-testid=gis-how-to]")).toBeVisible();
 await page.screenshot({path:testInfo.outputPath("gis-mobile.png"),fullPage:true});
});
test("administrator can open GIS page and read the authorised register",async({page})=>{
 await page.goto("/tests/fixtures/gis-e2e.html?identity=admin");
 await page.waitForFunction(()=>window.__gisFixtureReady===true||Boolean(window.__gisFixtureError));
 expect(await page.evaluate(()=>window.__gisFixtureError||null)).toBeNull();
 await expect(page.locator("[data-testid=gis-map-pane]")).toBeVisible();
 await expect(page.locator(".gis-table").getByText("Seed Production Site",{exact:true})).toBeVisible();
});
test("unauthorised active user is denied by the GIS page and Firestore rules",async({page})=>{
 await page.goto("/tests/fixtures/gis-e2e.html?identity=outsider");
 await page.waitForFunction(()=>window.__gisFixtureReady===true||Boolean(window.__gisFixtureError));
 expect(await page.evaluate(()=>window.__gisFixtureError||null)).toBeNull();
 await expect(page.getByRole("alert").filter({hasText:"Access denied"})).toBeVisible();
 const result=await page.evaluate(async()=>{try{await window.__gisTestRead();return {denied:false}}catch(error){return {denied:true,code:error?.code||"unknown"}}});
 expect(result.denied).toBe(true);
});
