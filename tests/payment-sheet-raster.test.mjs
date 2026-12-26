import test from "node:test";
import assert from "node:assert/strict";
import {copyAllowedPaymentRegions,validatePaymentMaskPlan} from "../src/utils/paymentSheetRaster.mjs";
const signers=[{uid:"a",name:"A"},{uid:"b",name:"B"}];
const fullPlan=[
 ...["title","period","currency","headings","declaration"].map(category=>({category,signerUid:null,page:1,x:0,y:0,width:.1,height:.1})),
 {category:"row",signerUid:"a",page:1,x:.1,y:.1,width:.3,height:.1},
 {category:"signature",signerUid:"a",page:1,x:.1,y:.3,width:.2,height:.1},
 {category:"row",signerUid:"b",page:1,x:.5,y:.1,width:.3,height:.1},
 {category:"signature",signerUid:"b",page:1,x:.5,y:.3,width:.2,height:.1}
];
test("PDF.js Map compatibility preserves existing entries and computes missing values once",()=>{
 const values=new Map([["existing",7]]);
 let calls=0;
 assert.equal(values.getOrInsertComputed("existing",()=>{calls++;return 99;}),7);
 assert.equal(values.getOrInsertComputed("new",()=>{calls++;return 11;}),11);
 assert.equal(values.getOrInsertComputed("new",()=>{calls++;return 12;}),11);
 assert.equal(calls,1);
 assert.equal(values.get("new"),11);
});

test("PDF.js WeakMap compatibility preserves object identity and computes missing values once",()=>{
 const existingKey={},newKey={},values=new WeakMap([[existingKey,7]]);
 let calls=0;
 assert.equal(values.getOrInsertComputed(existingKey,()=>{calls++;return 99;}),7);
 assert.equal(values.getOrInsertComputed(newKey,()=>{calls++;return 11;}),11);
 assert.equal(values.getOrInsertComputed(newKey,()=>{calls++;return 12;}),11);
 assert.equal(calls,1);
 assert.equal(values.get(newKey),11);
});

test("payment masking requires all shared regions and each signer's own row and signature",()=>{
 assert.equal(validatePaymentMaskPlan(fullPlan,signers).ok,true);
 assert.match(validatePaymentMaskPlan(fullPlan.filter(r=>r.category!=="declaration"),signers).errors.join(" "),/declaration/);
 assert.match(validatePaymentMaskPlan(fullPlan.filter(r=>!(r.signerUid==="b"&&r.category==="signature")),signers).errors.join(" "),/B's signature field/);
 const overbroad=[...fullPlan,{category:"too-wide",signerUid:null,page:1,x:0,y:0,width:1,height:.8}];
 assert.match(validatePaymentMaskPlan(overbroad,signers).errors.join(" "),/cover more than 70%/);
 const sharedOverlap=[...fullPlan,{category:"extra-shared",signerUid:null,page:1,x:.15,y:.12,width:.1,height:.03}];
 assert.match(validatePaymentMaskPlan(sharedOverlap,signers).errors.join(" "),/shared field overlaps a signer's private row/);
 const crossSignerOverlap=fullPlan.map(region=>region.signerUid==="b"&&region.category==="row"?{...region,x:.2,width:.1}:region);
 assert.match(validatePaymentMaskPlan(crossSignerOverlap,signers).errors.join(" "),/overlap between different signers/);
});
test("signer copy starts fully black and clips source pixels to only shared plus that signer's regions",()=>{
 const calls=[];
 const dest={width:100,height:100,getContext:()=>({
  save(){calls.push(["save"])},restore(){calls.push(["restore"])},setTransform(...a){calls.push(["setTransform",...a])},
  set globalAlpha(v){calls.push(["globalAlpha",v])},set globalCompositeOperation(v){calls.push(["globalCompositeOperation",v])},
  set fillStyle(v){calls.push(["fillStyle",v])},fillRect(...a){calls.push(["fillRect",...a])},
  beginPath(){calls.push(["beginPath"])},rect(...a){calls.push(["rect",...a])},clip(){calls.push(["clip"])},drawImage(...a){calls.push(["drawImage",...a])}
 })};
 copyAllowedPaymentRegions({width:100,height:100},dest,fullPlan,"a",1);
 assert.ok(calls.some(c=>c[0]==="fillStyle"&&c[1]==="#000000"));
 assert.ok(calls.some(c=>c[0]==="fillRect"&&c[1]===0&&c[2]===0&&c[3]===100&&c[4]===100));
 const rectangles=calls.filter(c=>c[0]==="rect");
 assert.equal(rectangles.length,7,"five shared plus the selected signer's row and signature are clipped");
 assert.equal(rectangles.some(c=>c[1]===50),false,"the other signer's row is excluded from the clipping path");
 assert.equal(calls.filter(c=>c[0]==="drawImage").length,1,"the source is drawn once under the allow-list clip");
 const totalsPlan=[...fullPlan,{category:"totals",signerUid:null,page:1,x:.8,y:.8,width:.1,height:.1}];
 const totalsCalls=[];
 const totalsDest={width:100,height:100,getContext:()=>({
  save(){},restore(){},setTransform(){},set globalAlpha(v){},set globalCompositeOperation(v){},
  set fillStyle(v){totalsCalls.push(["fillStyle",v])},fillRect(...a){totalsCalls.push(["fillRect",...a])},
  beginPath(){},rect(...a){totalsCalls.push(["rect",...a])},clip(){},drawImage(){totalsCalls.push(["drawImage"])}
 })};
 copyAllowedPaymentRegions({width:100,height:100},totalsDest,totalsPlan,"a",1);
 assert.equal(totalsCalls.filter(c=>c[0]==="rect").length,8,"explicit totals opt-in adds only its own rectangle");
});

