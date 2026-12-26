export const MAX_PAYMENT_SIGNER_VISIBLE_FRACTION = 0.70;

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
 for(const signer of signers||[]){
  const own=(regions||[]).filter(r=>r.signerUid===signer.uid);
  if(!own.some(r=>r.category==="row"))errors.push("Mark "+(signer.name||signer.uid)+"'s payment row.");
  if(!own.some(r=>r.category==="signature"))errors.push("Mark "+(signer.name||signer.uid)+"'s signature field.");
  for(const page of pages){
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
