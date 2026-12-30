import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Payment Sheet mailer defines and sends the plain-text link body",()=>{
  const source=readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  const declaration=source.indexOf('const text=introduction+"\\n\\n"+(isAuthoriser?"Open the Payment Sheet authorisation page":"Open the secure payment-sheet link")+": "+link;');
  const smtpCall=source.indexOf('smtpSend(env,{to:recipient,subject,text,html,fromName:"IRPA Digital Signing"})');
  assert.ok(declaration>=0,"the mailer must build a plain-text body from the introduction and exact recipient link");
  assert.ok(smtpCall>declaration,"the defined plain-text body must be passed to SMTP");
});

test("payee invitation keeps its payee-signature subject and route contract",()=>{
  const source=readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  assert.match(source,/kind==="signer"\?"Payment details — payee signature requested"/);
  assert.match(source,/irpa-payment-signer\./);
  assert.match(source,/sendPaymentSheetLink/);
});
