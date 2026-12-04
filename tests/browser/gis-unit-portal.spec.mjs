import {test,expect} from "playwright/test";
const geojson={type:"FeatureCollection",features:[
 {type:"Feature",properties:{name:"Site Alpha"},geometry:{type:"Point",coordinates:[36.7,-3.2]}},
 {type:"Feature",properties:{name:"Site Beta"},geometry:{type:"Point",coordinates:[36.8,-3.25]}}
]};
for(const viewport of [{name:"desktop",width:1440,height:900},{name:"mobile",width:390,height:844}]){
 test("GIS Unit upload, map, field capture, analysis and export — "+viewport.name,async({browser})=>{
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},acceptDownloads:true});
  const page=await context.newPage();
  await page.route("**/api/upload",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,fileId:"gis-unit-browser-fixture-file",fileName:"sites.geojson",storageProvider:"Cloudflare Worker"})}));
  await page.goto("http://127.0.0.1:4173/tests/fixtures/gis-unit-e2e.html");
  await expect(page.getByText("GIS Unit")).toBeVisible();
  await expect(page.getByText("GIS Analyst")).toBeVisible();
  await page.getByRole("button",{name:"Import"}).click();
  await page.getByLabel("Layer name").fill("RANGELAND_LONGIDO_IRPA_20261204_V01");
  await page.getByLabel("Source").fill("Synthetic Playwright fixture");
  await page.getByLabel("Date").fill("2026-12-04");
  await page.getByLabel("Author").fill("Browser GIS Analyst");
  await page.getByLabel("Accuracy (metres)").fill("5");
  await page.locator('input[type="file"]').setInputFiles({name:"sites.geojson",mimeType:"application/geo+json",buffer:Buffer.from(JSON.stringify(geojson))});
  await expect(page.getByText(/Layer imported, stored through the Cloudflare Worker/)).toBeVisible();
  await page.getByLabel("Layer name").fill("RANGELAND_LONGIDO_IRPA_20261204_V02");
  await page.locator('input[type="file"]').setInputFiles({name:"sites.kml",mimeType:"application/vnd.google-earth.kml+xml",buffer:Buffer.from('<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>KML Site</name><Point><coordinates>36.9,-3.3,0</coordinates></Point></Placemark></Document></kml>')});
  await expect(page.getByText(/Layer imported, stored through the Cloudflare Worker/)).toBeVisible();
  await page.getByLabel("Layer name").fill("RANGELAND_LONGIDO_IRPA_20261204_V03");
  await page.locator('input[type="file"]').setInputFiles({name:"sites.csv",mimeType:"text/csv",buffer:Buffer.from("name,latitude,longitude\\nCSV Site,-3.35,36.85")});
  await expect(page.getByText(/Layer imported, stored through the Cloudflare Worker/)).toBeVisible();
  await page.getByRole("button",{name:"Layer Manager"}).click();
  await expect(page.getByText("Longido test sites")).toBeVisible();
  await page.getByRole("button",{name:"Map Viewer"}).click();
  await expect(page.locator(".gis-map")).toBeVisible();
  await page.getByLabel("Base map").selectOption("Sentinel-2");
  await page.getByLabel("Base map").selectOption("Landsat");
  await page.getByLabel("Base map").selectOption("OpenStreetMap");
  await page.getByLabel("Capture mode").selectOption("Point");
  await page.locator(".gis-map").click({position:{x:160,y:160}});
  await expect(page.getByRole("button",{name:/Save captured feature/})).toBeEnabled();
  await page.getByRole("button",{name:/Save captured feature/}).click();
  await page.getByLabel("Capture mode").selectOption("Line");
  await page.locator(".gis-map").click({position:{x:180,y:180}});
  await page.locator(".gis-map").click({position:{x:240,y:220}});
  await page.getByRole("button",{name:/Save captured feature/}).click();
  await page.getByLabel("Capture mode").selectOption("Polygon");
  await page.locator(".gis-map").click({position:{x:280,y:180}});
  await page.locator(".gis-map").click({position:{x:340,y:240}});
  await page.locator(".gis-map").click({position:{x:250,y:260}});
  await page.getByRole("button",{name:/Save captured feature/}).click();
  await page.getByRole("button",{name:"Field Capture"}).click();
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({latitude:-3.2,longitude:36.7});
  await page.getByRole("button",{name:"Capture current GPS point"}).click();
  await expect(page.getByRole("button",{name:"Save field feature"})).toBeEnabled();
  await page.getByRole("button",{name:"Save field feature"}).click();
  await page.getByRole("button",{name:"Analysis"}).click();
  await page.getByRole("button",{name:"Run analysis"}).click();
  await expect(page.locator(".gis-result")).toContainText("Distance");
  await page.getByRole("button",{name:"Map Export"}).click();
  const png=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export PNG"}).click();
  expect((await png).suggestedFilename()).toContain(".png");
  const pdf=page.waitForEvent("download");
  await page.getByRole("button",{name:"Export PDF"}).click();
  expect((await pdf).suggestedFilename()).toContain(".pdf");
  await page.screenshot({path:"test-results/gis-unit-"+viewport.name+".png",fullPage:true});
  await context.close();
 });
}