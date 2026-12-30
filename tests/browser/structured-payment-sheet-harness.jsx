import "../../src/styles/tokens.css";
import React from "react";
import {createRoot} from "react-dom/client";
import {createUserWithEmailAndPassword,signInWithEmailAndPassword} from "firebase/auth";
import {auth,firebaseConfig} from "../../src/firebase/config.js";
import StructuredPaymentSheetPalette from "../../src/pages/StructuredPaymentSheetPalette.jsx";
import PaymentSheetSigningPage from "../../src/pages/PaymentSheetSigningPage.jsx";
import PaymentSheetRequesterPage from "../../src/pages/PaymentSheetRequesterPage.jsx";
import EmailSigningReadOnlyPage from "../../src/pages/EmailSigningReadOnlyPage.jsx";

const params=new URLSearchParams(window.location.search),role=params.get("role")||"owner";
const authoriserToken=params.get("paymentAuthoriserToken");
const syntheticEmail=role=>["irpa","test",role].join("-")+"@example.invalid";
const syntheticPassword=role=>["IRPA","Emulator",role,"Password","2026"].join("-");
const accounts=Object.fromEntries(["owner","sender","signer","signer2","signer3","authoriser"].map(role=>[role,{email:syntheticEmail(role),password:syntheticPassword(role)}]));
accounts.authoriser.email="delegate@example.org";
async function authenticateEmulatorUser(){
 const account=accounts[role]||accounts.owner;
 let credential;
 try{credential=await createUserWithEmailAndPassword(auth,account.email,account.password);}
 catch(error){if(error?.code!=="auth/email-already-in-use")throw error;credential=await signInWithEmailAndPassword(auth,account.email,account.password);}
 const token=await credential.user.getIdToken(true);
 const update=await fetch("http://127.0.0.1:4176/__test/verify-email",{
  method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token})
 });
 if(!update.ok)throw new Error((await update.json().catch(()=>({}))).error||"Firebase Auth emulator could not verify the synthetic test account.");
 await credential.user.reload();
 if(credential.user.emailVerified!==true)throw new Error("Synthetic test account is not email-verified in the emulator.");
 // Reauthenticate after verification so the Gateway receives a fresh auth_time claim.
 credential=await signInWithEmailAndPassword(auth,account.email,account.password);
 await credential.user.getIdToken(true);
 return credential.user;
}
const root=createRoot(document.getElementById("root"));
window.__testAuth=auth;
const content=authoriserToken
 ? <EmailSigningReadOnlyPage token={authoriserToken}/>
 : params.get("paymentSignerToken")
 ? <PaymentSheetSigningPage signerToken={params.get("paymentSignerToken")}/>
 : params.get("paymentRequesterSheet")
 ? <PaymentSheetRequesterPage sheetId={params.get("paymentRequesterSheet")}/>
 : params.get("paymentOwnerSheet")
 ? <PaymentSheetSigningPage ownerSheetId={params.get("paymentOwnerSheet")}/>
 : <StructuredPaymentSheetPalette declarationAccepted={true} declarationAcceptedAt="2026-12-27T00:00:00.000Z"/>;
if(authoriserToken){
 window.__testAuthReady=authenticateEmulatorUser().then(()=>{
  root.render(<EmailSigningReadOnlyPage token={authoriserToken}/>);
  return true;
 }).catch(error=>{
  root.render(<p role="alert">{error?.message||"Firebase Auth emulator setup failed."}</p>);
  throw error;
 });
}else{
 root.render(content);
 window.__testAuthReady=authenticateEmulatorUser().catch(error=>{
  root.render(<p role="alert">{error?.message||"Firebase Auth emulator setup failed."}</p>);
  throw error;
 });
}
