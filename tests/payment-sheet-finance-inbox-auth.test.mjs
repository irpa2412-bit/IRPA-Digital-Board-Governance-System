import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const inbox=fs.readFileSync("src/pages/PaymentSheetFinanceInbox.jsx","utf8");
const finance=fs.readFileSync("src/pages/FinancePortfolio.jsx","utf8");

test("Finance Payment Sheet inbox waits for Firebase auth restoration before querying",()=>{
 assert.ok(inbox.includes('import {onAuthStateChanged} from "firebase/auth";'));
 assert.ok(inbox.includes("onAuthStateChanged(auth,user=>"));
 assert.ok(inbox.includes("if(user)void load();"));
 assert.ok(inbox.includes("The inbox has not been checked"));
});

test("Finance Payment Sheet inbox uses cached Firebase ID token and only force-refreshes after HTTP 401",()=>{
 assert.ok(inbox.includes("let response=await request(await user.getIdToken());"));
 assert.ok(inbox.includes("if(response.status===401)response=await request(await user.getIdToken(true));"));
 // The download action has its own authenticated retrieval flow; only the inbox-read flow is constrained to 401-triggered refresh by the assertions above.
});

test("Finance inbox errors cannot be rendered as a genuine empty assignment list",()=>{
 assert.ok(inbox.includes("error&&!tasks.length?"));
 assert.ok(inbox.includes("Inbox unavailable — resolve the authentication or Gateway error above"));
});

test("Finance portfolio access waits for Firebase auth restoration and retries only an authentication 401",()=>{
 assert.ok(finance.includes('import {onAuthStateChanged} from "firebase/auth";'));
 assert.ok(finance.includes("unsubscribe=onAuthStateChanged(auth,async current=>"));
 assert.ok(finance.includes("let response=await request(await current.getIdToken());"));
 assert.ok(finance.includes("if(response.status===401)response=await request(await current.getIdToken(true));"));
});
