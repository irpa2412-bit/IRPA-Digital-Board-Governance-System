import http from "node:http";
import {handlePaymentSheetRoute} from "../../drive-gateway/src/paymentSheetRouter.mjs";
import {memoryMeta,memoryStorage} from "../../drive-gateway/src/adapters.mjs";

const meta=memoryMeta(),objects=memoryStorage(),emails=[];
const syntheticEmployeeRegister=Object.freeze({status:"active",accountActivated:true,role:"IT Specialist"});
const storage={
 put:item=>objects.put(item),
 get:async(_prefix,id)=>objects.get(id),
 delete:async(_prefix,id)=>objects.delete(id)
};
const authenticate=async request=>{
 const token=String(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return null;
 const response=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup?key=fake-api-key",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token})
 });
 if(!response.ok)return null;
 const data=await response.json().catch(()=>({})),account=data.users?.[0];
 const claims=JSON.parse(Buffer.from(token.split(".")[1]||"","base64url").toString("utf8"));
 return account?{uid:account.localId,email:account.email,emailVerified:account.emailVerified===true,authTime:Number(claims.auth_time),token}:null;
};
const ctx={
 firestore:meta,storage,authenticate,
 verifyFreshEmail:async user=>{const age=Date.now()/1000-Number(user?.authTime);if(user?.emailVerified!==true||!Number.isFinite(age)||age<0||age>600)throw new Error("A fresh email-verified Firebase Auth emulator session is required.");return user;},
 corsHeaders:()=>({
  "access-control-allow-origin":"http://127.0.0.1:4175",
  "access-control-allow-methods":"GET, POST, OPTIONS",
  "access-control-allow-headers":"authorization, content-type, x-payment-session",
  "access-control-expose-headers":"x-document-sha256",
  "vary":"Origin"
 }),
 paymentSheetEncryptionKey:Buffer.alloc(32,9).toString("base64url"),
 feat/payment-sheet-row-authorisation-20261227
 resolvePaymentPaletteAuthority:user=>resolvePaymentSheetPaletteAuthority({user,verifyAuthority:async(candidate,role)=>({verified:String(candidate?.email||"").toLowerCase()==="irpa-test-sender@example.invalid"&&role==="Executive Director",authorityRole:role}),verifyOffice:async()=>false}),
 resolvePaymentSheetAuthoriserCandidates:async requesterUid=>String(requesterUid)!=="synthetic-authoriser"?[{uid:"synthetic-authoriser",displayName:"Synthetic Authoriser",email:"authoriser@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director"}]:[],
 assertPaymentSheetAuthoriserEligible:async ({requesterUid,authoriserUid})=>{if(String(authoriserUid)==="synthetic-authoriser"&&String(requesterUid)!=="synthetic-authoriser")return{uid:"synthetic-authoriser",displayName:"Synthetic Authoriser",email:"authoriser@example.invalid",authorityRole:"Executive Director",appointmentTitle:"Executive Director"};throw Object.assign(new Error("Not eligible"),{status:403,code:"APPROVER_NOT_ELIGIBLE"});},
 resolvePaymentSheetFinanceAttendant:async uid=>String(uid)==="synthetic-finance-attendant"?{uid:"synthetic-finance-attendant",displayName:"Synthetic Finance Attendant",sourceCollection:"employees",sourceRecordId:"synthetic-finance-attendant",engagementType:"Staff"}:null,
 listPaymentSheetFinanceAttendants:async()=>[{uid:"synthetic-finance-attendant",displayName:"Synthetic Finance Attendant",sourceCollection:"employees",sourceRecordId:"synthetic-finance-attendant",engagementType:"Staff"}],
 verifyPaymentSheetExecutiveDirector:async user=>String(user?.uid||"")==="synthetic-authoriser",

 resolvePaymentSheetRequester:user=>user?.uid&&syntheticEmployeeRegister.status==="active"&&syntheticEmployeeRegister.accountActivated===true?{active:true,role:syntheticEmployeeRegister.role,sourceCollection:"employees"}:{active:false,role:null,sourceCollection:null},
 resolvePaymentSheetAuthoriserEmail:async email=>String(email||"").trim().toLowerCase()==="delegate@example.org"?{authorised:true,status:"ASSIGNED",uid:"synthetic-delegate-uid",email:"delegate@example.org",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"synthetic-ed-uid",delegationId:"synthetic-payment-sheet-delegation"}:{authorised:false,status:"NO_AUTHORISER",reasonCode:"PAYMENT_SHEET_ED_DELEGATION_REQUIRED"},
 resolvePaymentSheetAuthoriser:async user=>user?.uid==="synthetic-delegate-uid"?{uid:"synthetic-delegate-uid",authorityRole:"ED Delegate",capacity:"DELEGATE",edUid:"synthetic-ed-uid",delegationId:"synthetic-payment-sheet-delegation"}:null,
 main
 paymentSheetActualDataGate:async()=>false,
 appUrl:"https://test.irpa.example",
 mailer:{sendPaymentSheetLink:async message=>{emails.push({...message,at:new Date().toISOString()});return{accepted:true};}}
};
const server=http.createServer(async(req,res)=>{
 if(req.url==="/health"){res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify({ok:true,environment:"TEST",routeHandler:"handlePaymentSheetRoute"}));return;}
 if(req.url==="/__test/emails"){res.writeHead(200,{"content-type":"application/json","access-control-allow-origin":"*"});res.end(JSON.stringify({emails}));return;}
 if(req.url==="/__test/verify-email"&&req.method==="POST"){
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   const idToken=String(payload.idToken||"");
   const lookup=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup?key=fake-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken})});
   const account=(await lookup.json().catch(()=>({}))).users?.[0];if(!lookup.ok||!account)throw new Error("Synthetic Firebase emulator account lookup failed.");
   if(account.emailVerified===true){res.writeHead(200,{"content-type":"application/json","access-control-allow-origin":"http://127.0.0.1:4175"});res.end(JSON.stringify({ok:true,alreadyVerified:true}));return;}
   const sent=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=fake-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({requestType:"VERIFY_EMAIL",idToken})});
   if(!sent.ok)throw new Error("Firebase Auth emulator could not issue the email verification code.");
   const codesResponse=await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-irpa-dgbs/oobCodes");
   const codes=await codesResponse.json().catch(()=>({}));
   const code=(codes.oobCodes||[]).filter(item=>item.requestType==="VERIFY_EMAIL"&&String(item.email||"").toLowerCase()===String(account.email||"").toLowerCase()).at(-1);
   if(!code?.oobCode)throw new Error("Firebase Auth emulator did not expose the synthetic email verification code.");
   const applied=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-api-key",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({oobCode:code.oobCode,returnSecureToken:true})});
   if(!applied.ok)throw new Error("Firebase Auth emulator rejected the synthetic email verification code.");
   res.writeHead(200,{"content-type":"application/json","access-control-allow-origin":"http://127.0.0.1:4175"});res.end(JSON.stringify({ok:true,verified:true}));
  }catch(error){res.writeHead(400,{"content-type":"application/json","access-control-allow-origin":"http://127.0.0.1:4175"});res.end(JSON.stringify({ok:false,error:error?.message||"Test email verification failed"}));}
  return;
 }

 if(req.method==="OPTIONS"){res.writeHead(204,ctx.corsHeaders());res.end();return;}
 try{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);
  const request=new Request("http://gateway.test"+req.url,{method:req.method,headers:req.headers,body:body.length?body:undefined});
  const response=await handlePaymentSheetRoute(request,ctx);
  if(!response){res.writeHead(404,ctx.corsHeaders());res.end(JSON.stringify({ok:false,error:"Route not found"}));return;}
  res.writeHead(response.status,Object.fromEntries(response.headers.entries()));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500,{"content-type":"application/json"});res.end(JSON.stringify({ok:false,error:error?.message||"Fixture Gateway failure"}));}
});
server.listen(4176,"127.0.0.1",()=>process.stdout.write("Payment Sheet Gateway fixture listening on 4176\n"));
