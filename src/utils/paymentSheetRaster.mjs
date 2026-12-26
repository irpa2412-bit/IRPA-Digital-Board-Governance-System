function installGetOrInsertComputed(Collection){
 if(typeof Collection==="undefined"||typeof Collection.prototype.getOrInsertComputed==="function")return;
 Object.defineProperty(Collection.prototype,"getOrInsertComputed",{
  configurable:true,
  writable:true,
  value:function(key,callback){
   if(this.has(key))return this.get(key);
   if(typeof callback!=="function")throw new TypeError("getOrInsertComputed requires a callback.");
   const value=callback(key);
   this.set(key,value);
   return value;
  }
 });
}
export function ensurePaymentPdfJsMapCompatibility(){
 installGetOrInsertComputed(Map);
 installGetOrInsertComputed(typeof WeakMap==="undefined"?undefined:WeakMap);
}
ensurePaymentPdfJsMapCompatibility();

export const MAX_PAYMENT_SIGNER_VISIBLE_FRACTION = 0.70;

function regionsOverlap(a,b){
 return Number(a.page)===Number(b.page)&&Number(a.x)<Number(b.x)+Number(b.width)&&Number(b.x)<Number(a.x)+Number(a.width)&&Number(a.y)<Number(b.y)+Number(b.height)&&Number(b.y)<Number(a.y)+Number(a.height);
}

function unionCoverage(regions){
 const edges=[...new Set((regions||[]).flatMap(r=>[Number(r.x),Number(r.x)+Number(r.width)]).filter(Number.isFinite))].sort((a,b)=>a-b);
 let area=0;
 for(let index=0;index<edges.length-1;index++){
  const left=edges[index],right=edges[index+1];
  if(right<=left)continue;
  const intervals=(regions||[]).filter(r=>Number(r.x)<right&&Number(r.x)+Number(r.width)>left)
   .map(r=>[Math.max(0,Number(r.y)),Math.min(1,Number(r.y)+Number(r.height))]).filter(([top,bottom])=>bottom>top).sort((a,b)=>a[0]-b[0]);
  let covered=0,start=null,end=null;
  for(const [top,bottom] of intervals){
   if(start===null){start=top;end=bottom;}
   else if(top<=end)end=Math.max(end,bottom);
   else{covered+=end-start;start=top;end=bottom;}
  }
  if(start!==null)covered+=end-start;
  area+=(right-left)*covered;
 }
 return area;
}

export function validatePaymentMaskPlan(regions,signers){
 const errors=[];
 const shared=new Set((regions||[]).filter(r=>!r.signerUid).map(r=>r.category));
 for(const required of ["title","period","currency","headings","declaration"])if(!shared.has(required))errors.push("Mark the shared "+required+" region.");
 const pages=[...new Set((regions||[]).map(r=>Number(r.page)).filter(Number.isFinite))];
 const validationPages=pages.length?pages:[1];
 const sharedRegions=(regions||[]).filter(r=>!r.signerUid);
 const privateRegions=(regions||[]).filter(r=>Boolean(r.signerUid));
 for(const sharedRegion of sharedRegions){
  for(const privateRegion of privateRegions){
   if(regionsOverlap(sharedRegion,privateRegion)){
    errors.push("A shared field overlaps a signer's private row or signature area. Move the regions apart before generating copies.");
    break;
   }
  }
 }
 const seenSignerOverlap=new Set();
 for(const left of privateRegions){
  for(const right of privateRegions){
   if(left.signerUid===right.signerUid||!regionsOverlap(left,right))continue;
   const key=[left.signerUid,right.signerUid].sort().join(":")+":"+left.page;
   if(!seenSignerOverlap.has(key)){
    seenSignerOverlap.add(key);
    errors.push("Signer-specific marked regions overlap between different signers on page "+left.page+". Each signer's row and signature must be isolated.");
   }
  }
 }
 for(const signer of signers||[]){
  for(const page of validationPages){
   const ownPage=(regions||[]).filter(r=>r.signerUid===signer.uid&&Number(r.page)===page);
   if(!ownPage.some(r=>r.category==="row"))errors.push("Mark "+(signer.name||signer.uid)+"'s payment row on page "+page+".");
   if(!ownPage.some(r=>r.category==="signature"))errors.push("Mark "+(signer.name||signer.uid)+"'s signature field on page "+page+".");
   const permitted=(regions||[]).filter(r=>Number(r.page)===page&&(!r.signerUid||r.signerUid===signer.uid));
   if(unionCoverage(permitted)>MAX_PAYMENT_SIGNER_VISIBLE_FRACTION+1e-9){
    errors.push((signer.name||signer.uid)+"'s visible regions cover more than 70% of page "+page+". Narrow the marked areas; all other page content must remain masked.");
   }
  }
 }
 return {ok:errors.length===0,errors};
}
export function copyAllowedPaymentRegions(sourceCanvas,destinationCanvas,regions,signerUid,pageNumber){
 const destination=destinationCanvas.getContext("2d");
 destination.save();
 try{
  destination.setTransform(1,0,0,1,0,0);
  destination.globalAlpha=1;
  destination.globalCompositeOperation="source-over";
  destination.fillStyle="#000000";
  destination.fillRect(0,0,destinationCanvas.width,destinationCanvas.height);
  destination.beginPath();
  for(const region of (regions||[])){
   if(Number(region.page)!==Number(pageNumber))continue;
   const shared=!region.signerUid;
   if(!shared&&String(region.signerUid)!==String(signerUid))continue;
   const left=Math.max(0,Math.floor(Number(region.x)*sourceCanvas.width));
   const top=Math.max(0,Math.floor(Number(region.y)*sourceCanvas.height));
   const right=Math.min(sourceCanvas.width,Math.ceil((Number(region.x)+Number(region.width))*sourceCanvas.width));
   const bottom=Math.min(sourceCanvas.height,Math.ceil((Number(region.y)+Number(region.height))*sourceCanvas.height));
   if(right<=left||bottom<=top)continue;
   destination.rect(left,top,right-left,bottom-top);
  }
  destination.clip();
  destination.drawImage(sourceCanvas,0,0);
 }finally{
  destination.restore();
 }
}
