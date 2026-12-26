import React from "react";
import * as pdfjsLib from "pdfjs-dist";
import PdfWorker from "../../src/utils/paymentSheetPdfWorker.mjs?worker&inline";
import PdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import {PDFDocument,rgb} from "pdf-lib";
import {createRoot} from "react-dom/client";
import {auth} from "../../src/firebase/config.js";
import PaymentSheetSigningPage from "../../src/pages/PaymentSheetSigningPage.jsx";
import SignaturePlatformWithUpload from "../../src/pages/SignaturePlatformWithUpload.jsx";
import {copyAllowedPaymentRegions,ensurePaymentPdfJsMapCompatibility} from "../../src/utils/paymentSheetRaster.mjs";
ensurePaymentPdfJsMapCompatibility();
pdfjsLib.GlobalWorkerOptions.workerPort=new PdfWorker();
const params=new URLSearchParams(window.location.search);
const owner=params.get("mode")==="owner";
const requester=params.get("mode")==="requester";
const signerToken=params.get("paymentSignerToken")||"PAY-test1234.signer-one.test-token";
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

window.__paymentSheetInspectPdf=async base64=>{
 const bytes=Uint8Array.from(atob(base64),value=>value.charCodeAt(0));
 const task=pdfjsLib.getDocument({data:bytes,disableWorker:true});
 const pdf=await task.promise,page=await pdf.getPage(1),viewport=page.getViewport({scale:1});
 const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
 const context=canvas.getContext("2d",{willReadFrequently:true});context.fillStyle="#fff";context.fillRect(0,0,canvas.width,canvas.height);
 await page.render({canvasContext:context,viewport}).promise;
 const text=(await page.getTextContent()).items.map(item=>item.str).join(" ");
 const rows=[{x:30,y:550,width:520,height:60},{x:30,y:450,width:520,height:60},{x:30,y:330,width:520,height:60}];
 const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
 const inkCounts=rows.map(row=>{let count=0;const top=canvas.height-row.y-row.height;for(let y=Math.max(0,top);y<Math.min(canvas.height,top+row.height);y++)for(let x=row.x;x<Math.min(canvas.width,row.x+row.width);x++){const i=(y*canvas.width+x)*4;if(pixels[i]<245||pixels[i+1]<245||pixels[i+2]<245)count++;}return count;});
 await task.destroy();return {text,width:canvas.width,height:canvas.height,inkCounts};
};

const fakeUser={uid:owner||requester?(params.get("ownerSignerUid")||"owner-test"):"signer-test",email:owner||requester?"owner@example.org":"signer@example.org",emailVerified:true,reload:async()=>{},getIdToken:async()=>"payment-sheet-browser-test-token",sendEmailVerification:async()=>{}};
if(params.get("mode")!=="mask-probe"){
 Object.defineProperty(auth,"currentUser",{configurable:true,enumerable:true,get:()=>fakeUser});
 createRoot(document.getElementById("root")).render(requester?<SignaturePlatformWithUpload/>:owner?<PaymentSheetSigningPage ownerSheetId="PAY-test1234"/>:<PaymentSheetSigningPage signerToken={signerToken}/>);
}
