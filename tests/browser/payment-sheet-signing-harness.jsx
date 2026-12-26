import React from "react";
import {createRoot} from "react-dom/client";
import {auth} from "../../src/firebase/config.js";
import PaymentSheetSigningPage from "../../src/pages/PaymentSheetSigningPage.jsx";
import {copyAllowedPaymentRegions} from "../../src/utils/paymentSheetRaster.mjs";
const params=new URLSearchParams(window.location.search);
const owner=params.get("mode")==="owner";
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
const fakeUser={uid:owner?"owner-test":"signer-test",email:owner?"owner@example.org":"signer@example.org",emailVerified:true,reload:async()=>{},getIdToken:async()=>"payment-sheet-browser-test-token",sendEmailVerification:async()=>{}};
if(params.get("mode")!=="mask-probe"){
 Object.defineProperty(auth,"currentUser",{configurable:true,enumerable:true,get:()=>fakeUser});
 createRoot(document.getElementById("root")).render(owner?<PaymentSheetSigningPage ownerSheetId="PAY-test1234"/>:<PaymentSheetSigningPage signerToken="PAY-test1234.signer-one.test-token"/>);
}
