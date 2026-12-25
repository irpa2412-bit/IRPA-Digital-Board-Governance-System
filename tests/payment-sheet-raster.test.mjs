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
test("payment masking requires all shared regions and each signer's own row and signature",()=>{
 assert.equal(validatePaymentMaskPlan(fullPlan,signers).ok,true);
 assert.match(validatePaymentMaskPlan(fullPlan.filter(r=>r.category!=="declaration"),signers).errors.join(" "),/declaration/);
 assert.match(validatePaymentMaskPlan(fullPlan.filter(r=>!(r.signerUid==="b"&&r.category==="signature")),signers).errors.join(" "),/B's signature field/);
});
test("signer copy starts fully black and copies only shared plus that signer's pixels",()=>{
 const calls=[];
 const source={width:100,height:100};
 const dest={width:100,height:100,getContext:()=>({set fillStyle(v){calls.push(["fillStyle",v])},fillRect(...a){calls.push(["fillRect",...a])},drawImage(...a){calls.push(["drawImage",...a])}})};
 copyAllowedPaymentRegions(source,dest,fullPlan,"a",1);
 assert.deepEqual(calls[0],["fillStyle","#000000"]);
 assert.deepEqual(calls[1],["fillRect",0,0,100,100]);
 const draws=calls.filter(c=>c[0]==="drawImage");
 assert.equal(draws.length,7);
 assert.equal(draws.some(c=>c[2]===50),false);
 const totalsPlan=[...fullPlan,{category:"totals",signerUid:null,page:1,x:.8,y:.8,width:.1,height:.1}];
 const totalsDest={...dest};
 const totalsCalls=[];
 totalsDest.getContext=()=>({set fillStyle(v){totalsCalls.push(["fillStyle",v])},fillRect(...a){totalsCalls.push(["fillRect",...a])},drawImage(...a){totalsCalls.push(["drawImage",...a])}});
 copyAllowedPaymentRegions(source,totalsDest,totalsPlan,"a",1);
 const totalsDraws=totalsCalls.filter(c=>c[0]==="drawImage");
 assert.equal(totalsDraws.length,8);
 assert.equal(totalsDraws.some(c=>c[2]===80),true);
});
