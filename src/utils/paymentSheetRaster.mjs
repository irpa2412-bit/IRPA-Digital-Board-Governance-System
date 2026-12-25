export function validatePaymentMaskPlan(regions,signers){
 const errors=[];
 const shared=new Set((regions||[]).filter(r=>!r.signerUid).map(r=>r.category));
 for(const required of ["title","period","currency","headings","declaration"])if(!shared.has(required))errors.push("Mark the shared "+required+" region.");
 for(const signer of signers||[]){
  const own=(regions||[]).filter(r=>r.signerUid===signer.uid);
  if(!own.some(r=>r.category==="row"))errors.push("Mark "+(signer.name||signer.uid)+"'s payment row.");
  if(!own.some(r=>r.category==="signature"))errors.push("Mark "+(signer.name||signer.uid)+"'s signature field.");
 }
 return {ok:errors.length===0,errors};
}
export function copyAllowedPaymentRegions(sourceCanvas,destinationCanvas,regions,signerUid,pageNumber){
 const destination=destinationCanvas.getContext("2d");
 destination.fillStyle="#000000";
 destination.fillRect(0,0,destinationCanvas.width,destinationCanvas.height);
 for(const region of (regions||[])){
  if(Number(region.page)!==Number(pageNumber))continue;
  const shared=!region.signerUid;
  if(!shared&&String(region.signerUid)!==String(signerUid))continue;
  const sx=Math.max(0,Math.floor(region.x*sourceCanvas.width));
  const sy=Math.max(0,Math.floor(region.y*sourceCanvas.height));
  const sw=Math.min(sourceCanvas.width-sx,Math.ceil(region.width*sourceCanvas.width));
  const sh=Math.min(sourceCanvas.height-sy,Math.ceil(region.height*sourceCanvas.height));
  if(sw<=0||sh<=0)continue;
  destination.drawImage(sourceCanvas,sx,sy,sw,sh,sx,sy,sw,sh);
 }
}
