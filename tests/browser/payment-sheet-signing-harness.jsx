import React from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "../../src/utils/paymentSheetPdfWorker.mjs?worker&inline";
import PdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {PDFDocument,rgb} from "pdf-lib";
import {createRoot} from "react-dom/client";
import {createUserWithEmailAndPassword,sendEmailVerification,signInWithEmailAndPassword,signOut} from "firebase/auth";
import {auth,firebaseConfig} from "../../src/firebase/config.js";
import PaymentSheetSigningPage from "../../src/pages/PaymentSheetSigningPage.jsx";
import EmailSigningReadOnlyPage from "../../src/pages/EmailSigningReadOnlyPage.jsx";
import {copyAllowedPaymentRegions,ensurePaymentPdfJsMapCompatibility} from "../../src/utils/paymentSheetRaster.mjs";
ensurePaymentPdfJsMapCompatibility();
pdfjsLib.GlobalWorkerOptions.workerPort=new PdfWorker();
const params=new URLSearchParams(window.location.search);
window.__paymentSheetMaskPixelProbe=()=>{
 const source=document.createElement("canvas");source.width=100;source.height=100;
 const src=source.getContext("2d");
 src.fillStyle="#ee3344";src.fillRect(0,0,100,100);
 src.fillStyle="#00cc44";src.fillRect(0,0,20,20);
 src.fillStyle="#2255ee";src.fillRect(10,30,30,20);
 src.fillStyle="#bb22dd";src.fillRect(10,55,20,10);
 src.fillStyle="#ffee00";src.fillRect(60,30,30,20);
 const regions=[
  {category:"title",signerUid:null,page:1,x:0,y:0,width:.2,height:.2},
  {category:"row",signerUid:"signer-a",page:1,x:.1,y:.3,width:.3,height:.2},
  {category:"signature",signerUid:"signer-a",page:1,x:.1,y:.55,width:.2,height:.1},
  {category:"row",signerUid:"signer-b",page:1,x:.6,y:.3,width:.3,height:.2}
 ];
 const masked=document.createElement("canvas");masked.width=100;masked.height=100;
 copyAllowedPaymentRegions(source,masked,regions,"signer-a",1);
 const pixels=masked.getContext("2d").getImageData(0,0,100,100).data;
 const pixel=(x,y)=>Array.from(pixels.slice((y*100+x)*4,(y*100+x)*4+4));
 return {shared:pixel(5,5),ownRow:pixel(15,35),ownSignature:pixel(15,60),otherSignerRow:pixel(65,35),unmarkedField:pixel(45,45),pageCorner:pixel(95,95)};
};

window.__paymentSheetRenderedPdfMaskProbe=async()=>{
 const sourcePdf=await PDFDocument.create();
 const sourcePage=sourcePdf.addPage([100,100]);
 sourcePage.drawRectangle({x:0,y:80,width:20,height:20,color:rgb(0,0.8,0.2)});
 sourcePage.drawRectangle({x:10,y:50,width:30,height:20,color:rgb(0.13,0.33,0.93)});
 sourcePage.drawRectangle({x:10,y:30,width:20,height:10,color:rgb(0.73,0.13,0.87)});
 sourcePage.drawRectangle({x:60,y:50,width:30,height:20,color:rgb(0.93,0.87,0)});
 sourcePage.drawRectangle({x:40,y:20,width:20,height:20,color:rgb(0.9,0.1,0.1)});
 const sourceBytes=await sourcePdf.save();
 const loadingTask=pdfjsLib.getDocument({data:sourceBytes,disableWorker:true});
 const loaded=await loadingTask.promise;
 const page=await loaded.getPage(1),viewport=page.getViewport({scale:2});
 const source=document.createElement("canvas");source.width=Math.ceil(viewport.width);source.height=Math.ceil(viewport.height);
 const sourceContext=source.getContext("2d",{willReadFrequently:true});sourceContext.fillStyle="#fff";sourceContext.fillRect(0,0,source.width,source.height);
 await page.render({canvasContext:sourceContext,viewport}).promise;
 const regions=[
  {category:"title",signerUid:null,page:1,x:0,y:0,width:.2,height:.2},
  {category:"row",signerUid:"signer-a",page:1,x:.1,y:.3,width:.3,height:.2},
  {category:"signature",signerUid:"signer-a",page:1,x:.1,y:.6,width:.2,height:.1},
  {category:"row",signerUid:"signer-b",page:1,x:.6,y:.3,width:.3,height:.2}
 ];
 const masked=document.createElement("canvas");masked.width=source.width;masked.height=source.height;
 copyAllowedPaymentRegions(source,masked,regions,"signer-a",1);
 const pixels=masked.getContext("2d").getImageData(0,0,masked.width,masked.height).data;
 const pixel=(x,y)=>Array.from(pixels.slice((y*masked.width+x)*4,(y*masked.width+x)*4+4));
 await loadingTask.destroy();
 return {width:masked.width,height:masked.height,shared:pixel(10,10),ownRow:pixel(30,70),ownSignature:pixel(30,130),otherSignerRow:pixel(130,70),unmarkedField:pixel(100,140),pageCorner:pixel(190,190)};
};

const mode=params.get("mode")||"signer";
fix/payment-bearer-full-document-lifecycle-20261228
const role=owner?"owner":mode==="authoriser"?"authoriser":"signer";
const syntheticEmail=["payment-sheet","browser",role].join("-")+"@example.invalid";
const syntheticPassword=["IRPA","PaymentSheet",role,"Password","2026"].join("-");

const owner=mode==="owner";
const authoriserMode=mode.startsWith("authoriser");
const forwardedMode=mode==="authoriser-forwarded"||mode==="authoriser-wrong-signed-in";
const identityRole=authoriserMode?(forwardedMode?"authoriser-forwarded":"authoriser"):owner?"owner":"signer";
const syntheticEmail=["payment-sheet","browser",identityRole].join("-")+"@example.invalid";
const syntheticPassword=["IRPA","PaymentSheet",identityRole,"Password","2026"].join("-");
const sheetId=params.get("sheet")||"PAY-test1234";
const emailLinkToken=params.get("emailSignToken")||("irpa-payment-authoriser."+sheetId);
window.__paymentSheetFixtureIdentity={email:syntheticEmail,password:syntheticPassword};
 main
async function authenticateEmulatorUser(){
 let credential;
 try{credential=await createUserWithEmailAndPassword(auth,syntheticEmail,syntheticPassword);}
 catch(error){if(error?.code!=="auth/email-already-in-use")throw error;credential=await signInWithEmailAndPassword(auth,syntheticEmail,syntheticPassword);}
 if(credential.user.emailVerified!==true){
  await sendEmailVerification(credential.user);
  const codesResponse=await fetch("http://127.0.0.1:9099/emulator/v1/projects/demo-irpa-dgbs/oobCodes");
  const codes=await codesResponse.json().catch(()=>({}));
  const code=(codes.oobCodes||[]).filter(item=>item.requestType==="VERIFY_EMAIL"&&String(item.email||"").toLowerCase()===syntheticEmail.toLowerCase()).at(-1);
  if(!code?.oobCode)throw new Error("Firebase Auth emulator did not expose the synthetic verification code.");
  const applied=await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key="+encodeURIComponent(firebaseConfig.apiKey),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({oobCode:code.oobCode,returnSecureToken:true})});
  if(!applied.ok)throw new Error("Firebase Auth emulator rejected the synthetic verification code.");
  await credential.user.reload();
 }
 if(credential.user.emailVerified!==true)throw new Error("Synthetic payment-sheet browser account is not email-verified.");
 return credential.user;
}
if(mode!=="mask-probe"){
 const root=createRoot(document.getElementById("root"));
 fix/payment-bearer-full-document-lifecycle-20261228
 if(mode==="authoriser"){const render=()=>root.render(<PaymentSheetAuthoriserPage token={"PAY-test1234."+"a".repeat(64)}/>);if(params.get("auth")==="1")authenticateEmulatorUser().then(render).catch(error=>root.render(<p role="alert">{error?.message||"Synthetic Firebase authentication failed."}</p>));else render();}
 else if(mode==="signer")root.render(<PaymentSheetSigningPage signerToken="PAY-test1234.signer-one.test-token"/>);
 else authenticateEmulatorUser().then(()=>root.render(<PaymentSheetSigningPage ownerSheetId="PAY-test1234"/>)).catch(error=>root.render(<p role="alert">{error?.message||"Synthetic Firebase authentication failed."}</p>));

 if(authoriserMode){
  authenticateEmulatorUser().then(async()=>{
   if(mode==="authoriser-fresh"||mode==="authoriser-forwarded"||mode==="authoriser")await signOut(auth);
   root.render(<EmailSigningReadOnlyPage token={emailLinkToken}/>);
  }).catch(error=>root.render(<p role="alert">{error?.message||"Synthetic authoriser authentication failed."}</p>));
 }else if(mode==="signer-authenticated"){
  authenticateEmulatorUser().then(()=>root.render(<PaymentSheetSigningPage signerToken={sheetId+".signer-one.test-token"}/>)).catch(error=>root.render(<p role="alert">{error?.message||"Synthetic payee authentication failed."}</p>));
 }else if(mode==="signer")root.render(<PaymentSheetSigningPage signerToken={sheetId+".signer-one.test-token"}/>);
 else if(owner)authenticateEmulatorUser().then(()=>root.render(<PaymentSheetSigningPage ownerSheetId={sheetId}/>)).catch(error=>root.render(<p role="alert">{error?.message||"Synthetic Firebase authentication failed."}</p>));
 main
}
