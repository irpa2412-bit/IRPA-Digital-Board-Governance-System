import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bankData=JSON.parse(readFileSync(new URL("../src/data/payment/east-africa-bank-directory.json",import.meta.url),"utf8"));
const providerData=JSON.parse(readFileSync(new URL("../src/data/payment/mobile-money-providers.json",import.meta.url),"utf8"));
const signerPage=readFileSync(new URL("../src/pages/PaymentSheetSigningPage.jsx",import.meta.url),"utf8");
const bicPattern=/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
const expectedCountries=["TZ","KE","UG","RW","BI","SS","ET","SO","DJ","ER","CD"];

test("bundled East African BIC entries are unique, country-bound, sourced and structurally valid",()=>{
  assert.equal(bankData.coverageLabel,"East Africa; other banks: type manually");
  assert.equal(bankData.source.license,"MIT");
  assert.match(bankData.source.licenseUrl,/\/LICENSE$/);
  assert.equal(bankData.source.release,"v2026.08");
  assert.equal(bankData.source.datasetUpdatedAt,"2026-08-01");
  assert.equal(bankData.source.retrievedAt,"2026-12-27");
  assert.deepEqual(bankData.countries.map(country=>country.code),expectedCountries);
  assert.ok(bankData.entries.length>=90);
  const seen=new Set();
  for(const entry of bankData.entries){
    assert.ok(entry.name.trim(),"bank/institution name is required");
    assert.ok(entry.countryCode&&entry.country,"country is required");
    assert.ok(entry.city.trim(),"city is required");
    assert.match(entry.swiftCode,bicPattern,entry.swiftCode+" must be an 8- or 11-character BIC");
    assert.equal(entry.swiftCode.slice(4,6),entry.countryCode,"BIC country segment must match its row country");
    if(entry.sourceType==="OFFICIAL_BANK"){
      assert.ok(entry.officialSourceUrl&&entry.sourceUrl===entry.officialSourceUrl,"official auto-fill entries must point directly to the bank's source");
      assert.ok(entry.officialSourceLabel);
      assert.equal(entry.officialSourceCheckedAt,"2026-12-28");
      assert.equal(entry.retrievedAt,"2026-12-28");
      assert.equal(entry.license,"OFFICIAL_BANK_PUBLICATION");
    }else{
      assert.ok(entry.sourceUrl.startsWith("https://github.com/listbase-org/swift-bic-codes-databases/"));
      assert.equal(entry.retrievedAt,bankData.source.retrievedAt,"reference entries must carry the dataset retrieval date");
      assert.equal(entry.license,"MIT");
      assert.equal(entry.sourceRelease,"v2026.08");
    }
    assert.equal(seen.has(entry.swiftCode),false,"duplicate BIC "+entry.swiftCode);
    seen.add(entry.swiftCode);
  }
  const officialEntries=bankData.entries.filter(entry=>entry.officialSourceUrl);
  assert.deepEqual(officialEntries.map(entry=>entry.swiftCode).sort(),["BARBTZTZ","NLCBTZTX","NMIBTZTZ"]);
  assert.ok(officialEntries.every(entry=>entry.sourceType==="OFFICIAL_BANK"&&entry.officialSourceCheckedAt==="2026-12-28"));
  assert.ok(officialEntries.every(entry=>entry.officialSourceUrl.startsWith("https://")&&entry.officialSourceLabel));
  for(const country of bankData.countries){
    assert.ok(country.sourceRecordCount>0);
    assert.ok(country.listedInstitutionCount>0);
    assert.ok(country.bundledEntryCount>0);
    assert.ok(country.sourceUrl.includes("/countries/"+country.code+"/README.md"));
    if(country.bundledEntryCount<country.sourceRecordCount)assert.equal(country.coverage,"PARTIAL_PREVIEW_ONLY");
  }
});

test("BIC format accepts 8 and 11 characters and rejects malformed strings",()=>{
  assert.equal(bicPattern.test("ACTZTZTZ"),true);
  assert.equal(bicPattern.test("MANATZTX"),true);
  assert.equal(bicPattern.test("ABCDTZ12XYZ"),true);
  assert.equal(bicPattern.test("ABC"),false);
  assert.equal(bicPattern.test("1234TZ12"),false);
  assert.equal(bicPattern.test("ABCD1Z12"),false);
});

test("provider suggestions are bundled per East African country with a source where populated",()=>{
  assert.deepEqual(providerData.countries.map(country=>country.code),expectedCountries);
  const tanzania=providerData.countries[0];
  assert.deepEqual(tanzania.providers,["M-Pesa","Mixx by Yas","Airtel Money","HaloPesa","Azam Pesa","T-Pesa"]);
  for(const country of providerData.countries){
    assert.ok(Array.isArray(country.providers));
    assert.ok(country.providers.every(value=>typeof value==="string"&&value.trim()));
    if(country.providers.length)assert.ok(country.source?.startsWith("https://"));
  }
});

test("signer bank lookup uses only bundled records and suggestion acceptance changes only BIC",()=>{
  assert.ok(signerPage.includes("east-africa-bank-directory.json"));
  assert.ok(signerPage.includes("mobile-money-providers.json"));
  assert.ok(!signerPage.includes("bicswiftcode.com"));
  assert.ok(!signerPage.includes("SWIFT_DIRECTORY_API"));
  assert.ok(!signerPage.includes("swiftRows"));
  assert.ok(signerPage.includes("swiftCode:bank.swiftCode"));
  assert.ok(signerPage.includes("Boolean(row.officialSourceUrl)"),"only official bank sources may appear in auto-fill suggestions");
  assert.ok(signerPage.includes("const swiftSource=bankDirectory.find(row=>row.officialSourceUrl&&row.countryCode===bankCountry&&row.swiftCode===swiftValue);"));
  assert.ok(signerPage.includes("setParticulars(previous=>({...previous,swiftCode:bank.swiftCode}))"));
  assert.ok(signerPage.includes("if(!bank?.officialSourceUrl||!bank.swiftCode)return"),"manual or unverified records must not auto-fill BIC");
  assert.ok(!signerPage.includes("bankName:bank.name"));
  assert.ok(signerPage.includes("bankDirectoryData.coverageLabel"));
  assert.ok(signerPage.includes("Check this SWIFT code with your bank before saving"));
  assert.ok(signerPage.includes("Official source: <a href={swiftSource.officialSourceUrl}"));
  assert.ok(signerPage.includes("SWIFT/BIC auto-fill is limited to values published by the bank itself."));
  assert.match(signerPage,/manual entry/i);
});

test("signer particulars JSX keeps the account-holder label as a valid opening tag",()=>{
  assert.doesNotMatch(signerPage,/}\s*<<\s*label\b/);
});
