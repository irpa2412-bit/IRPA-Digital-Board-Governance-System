import test from "node:test";
import assert from "node:assert/strict";
import {memoryMeta,memoryStorage} from "../src/adapters.mjs";
import {createPaymentSheetService} from "../src/paymentSheet.mjs";
import {issueEmailSigningLink} from "../src/emailSigning/index.mjs";
import {buildPaymentSheetEmail} from "../src/paymentSheetEmail.mjs";

const id="PAY-OTP-12345678",signerId="signer-one",email="payee@example.org";
const encryptionKey=Buffer.alloc(32,19).toString("base64url");
const fixed="2026-12-27T09:00:00.000Z";
const makeFixture=async({invitationExpiry=new Date(Date.parse(fixed)+7*86400000).toISOString(),status="PENDING",paymentMethod="bank_account"}={})=>{
 let clock=new Date(fixed);
 const meta=memoryMeta(),storage=memoryStorage();
 const issued=await issueEmailSigningLink({envelopeId:id,signerId,email,now:clock,secret:"a".repeat(64),expiresAt:new Date(Date.parse(fixed)+7*86400000).toISOString()});
 const row={signerId,email,status,invitationStatus:"SENT",paymentMethod,particularsMode:"signer",emailLinkStatus:"issued",paymentInvitationExpiresAt:invitationExpiry,tokenHash:issued.record.tokenHash,emailHash:issued.record.emailHash,emailLinkTokenHistory:[],emailLinkSessions:[],particularsCiphertext:null,particularsVersion:0,audit:[]};
 const record={id,documentType:"PAYMENT_SHEET",requesterUid:"payer-uid",documentOwnerUid:"payer-uid",audit:[],signers:[row],signerCopies:[],originalHash:"a".repeat(64)};
 await meta.create("paymentSheets",id,record);
 const service=createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:encryptionKey},now:()=>new Date(clock)});
 return {meta,storage,service,token:id+"."+signerId+"."+"a".repeat(64),advance:ms=>{clock=new Date(clock.getTime()+ms);},getNow:()=>new Date(clock)};
};
const startCode=async fixture=>{
 let sent;
 const opened=await fixture.service.openSigner({id,signerId,token:fixture.token,sendCode:async message=>{sent=message;return{accepted:true};}});
 assert.equal(opened.ok,true);
 assert.equal(opened.requiresCode,true);
 assert.equal(opened.signer,undefined,"no signer or payment-row data is disclosed before email-code verification");
 assert.equal(opened.sessionToken,undefined,"no session is issued before email-code verification");
 assert.equal(sent.email,email,"the code is sent to the recorded invited email, not a caller-supplied destination");
 assert.match(sent.code,/^\d{6}$/);
 return {opened,sent};
};

test("signer invitation sends a one-time email code and forwarded link alone exposes no row",async()=>{
 const f=await makeFixture(),{opened,sent}=await startCode(f);
 assert.match(opened.maskedEmail,/@example\.org$/);
 assert.equal(opened.attemptsRemaining,5);
 assert.equal(sent.kind,"signer-code");
 const stored=await f.meta.get("paymentSheets",id);
 assert.equal(stored.signers[0].emailCodeChallenge.codeHash.length,64);
 assert.equal(stored.signers[0].emailCodeChallenge.codeHash.includes(sent.code),false);
 assert.equal(stored.signers[0].emailCodeChallenge.status,"sent");
});

test("wrong email codes are limited to five attempts and lock the challenge",async()=>{
 const f=await makeFixture(),{sent}=await startCode(f),wrong=sent.code==="000000"?"000001":"000000";
 for(let attempt=1;attempt<=5;attempt++){
  await assert.rejects(()=>f.service.verifySignerCode({id,signerId,token:f.token,code:wrong}),error=>error.code==="PAYMENT_SHEET_EMAIL_CODE_INVALID"||error.code==="PAYMENT_SHEET_EMAIL_CODE_ATTEMPTS_EXCEEDED");
 }
 const stored=await f.meta.get("paymentSheets",id);
 assert.equal(stored.signers[0].emailCodeChallenge.status,"locked");
 assert.equal(stored.signers[0].emailCodeChallenge.attempts,5);
 await assert.rejects(()=>f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code}),error=>error.code==="PAYMENT_SHEET_EMAIL_CODE_ATTEMPTS_EXCEEDED");
});

test("expired email code and expired invitation are both denied",async()=>{
 const f=await makeFixture(),{sent}=await startCode(f);
 f.advance(10*60*1000+1);
 await assert.rejects(()=>f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code}),error=>error.code==="PAYMENT_SHEET_EMAIL_CODE_EXPIRED");
 const expired=await makeFixture({invitationExpiry:new Date(Date.parse(fixed)-1000).toISOString()});
 await assert.rejects(()=>expired.service.openSigner({id,signerId,token:expired.token,sendCode:async()=>({accepted:true})}),error=>error.code==="PAYMENT_SHEET_INVITATION_EXPIRED");
});

test("verified code is single-use and session is restricted to its sheet, signer row and expiry",async()=>{
 const f=await makeFixture(),{sent}=await startCode(f);
 const verified=await f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code});
 assert.equal(verified.ok,true);
 assert.equal(verified.signer.signerId,signerId);
 await assert.rejects(()=>f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code}),error=>error.code==="PAYMENT_SHEET_EMAIL_CODE_USED");
 const sessionToken=verified.signer.sessionToken;
 const sameRow=await f.service.getSignerSession({id,signerId,sessionToken});
 assert.equal(sameRow.signer.signerId,signerId);
 await f.meta.update("paymentSheets",id,{...(await f.meta.get("paymentSheets",id)),signers:[...(await f.meta.get("paymentSheets",id)).signers,{...((await f.meta.get("paymentSheets",id)).signers[0]),signerId:"signer-two",email:"other@example.org",tokenHash:"b".repeat(64),emailHash:""}]});
 await assert.rejects(()=>f.service.getSignerSession({id,signerId:"signer-two",sessionToken}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
 const otherId="PAY-OTP-87654321";
 await f.meta.create("paymentSheets",otherId,{id:otherId,signers:[{...((await f.meta.get("paymentSheets",id)).signers[0]),signerId,email,tokenHash:"a".repeat(64)}],audit:[]});
 await assert.rejects(()=>f.service.getSignerSession({id:otherId,signerId,sessionToken}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
 f.advance(15*60*1000+1);
 await assert.rejects(()=>f.service.getSignerSession({id,signerId,sessionToken}),error=>error.code==="PAYMENT_SHEET_SIGN_SESSION_FORBIDDEN");
});

test("a signer cannot sign an already signed or paid row a second time",async()=>{
 const f=await makeFixture(),{sent}=await startCode(f);
 const verified=await f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code});
 const record=await f.meta.get("paymentSheets",id);
 record.signers[0].status="SIGNED";
 await f.meta.update("paymentSheets",id,record);
 await assert.rejects(()=>f.service.signPaymentRow({id,signerId,sessionToken:verified.signer.sessionToken,signature:{type:"typed",value:"Payee"},consent:true,confirmParticulars:true,particularsVersion:0}),error=>error.code==="PAYMENT_SHEET_SIGNER_ALREADY_SIGNED"&&error.status===409);
});

test("bank SWIFT/BIC is optional, validated when present, and payer-selected method remains locked",async()=>{
 const f=await makeFixture(),{sent}=await startCode(f);
 const verified=await f.service.verifySignerCode({id,signerId,token:f.token,code:sent.code});
 const sessionToken=verified.signer.sessionToken;
 const required={paymentMethod:"bank_account",bankName:"Synthetic Bank",accountName:"Synthetic Payee",accountNumber:"0123456789",swiftCode:""};
 const saved=await f.service.saveParticulars({id,signerId,sessionToken,particulars:required});
 assert.equal(saved.ok,true);
 const record=await f.meta.get("paymentSheets",id);
 assert.equal((await (async()=>{const {decryptPaymentParticulars}=await import("../src/paymentSheet.mjs");return decryptPaymentParticulars(record.signers[0].particularsCiphertext,{secret:encryptionKey,envelopeId:id,signerId});})()).swiftCode,"");
 await assert.rejects(()=>f.service.saveParticulars({id,signerId,sessionToken,particulars:{...required,swiftCode:"BAD"}}),error=>error.code==="PAYMENT_SWIFT_BIC_INVALID");
 await assert.rejects(()=>f.service.saveParticulars({id,signerId,sessionToken,particulars:{...required,paymentMethod:"mobile_money"}}),error=>error.code==="PAYMENT_SHEET_PAYMENT_METHOD_LOCKED");
 await assert.rejects(()=>f.service.saveParticulars({id,signerId,sessionToken,particulars:{...required,accountNumber:""}}),error=>error.code==="PAYMENT_PARTICULARS_INCOMPLETE");
});

test("IRPA email templates render a responsive branded OTP without a sign-in link",()=>{
 const email=buildPaymentSheetEmail({kind:"signer-code",code:"123456",expiresInMinutes:10});
 assert.match(email.subject,/IRPA/);
 assert.match(email.html,/name="viewport"/);
 assert.match(email.html,/Improvement of Rangeland in Pastoral Areas/);
 assert.match(email.html,/123456/);
 assert.match(email.html,/@media/);
 assert.doesNotMatch(email.html,/<a\s/i);
 assert.match(email.text,/Do not share/);
 const invitation=buildPaymentSheetEmail({kind:"signer",link:"https://example.org\/?token=a&next=b"});
 assert.match(invitation.html,/&amp;next=b/);
 assert.match(invitation.html,/Open secure IRPA payment page/);
});
