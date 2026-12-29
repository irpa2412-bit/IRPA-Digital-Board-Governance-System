export const PERSONNEL_ARCHIVE_STAGE_TIMEOUT_MS=20_000;

export async function runPersonnelArchiveStage(stage,operation,{timeoutMs=PERSONNEL_ARCHIVE_STAGE_TIMEOUT_MS,onStage=()=>{},clock=()=>Date.now()}={}){
 const started=clock(),startedAt=new Date(started).toISOString();
 const report=(status,error=null)=>onStage({
  stage,status,startedAt,elapsedMs:Math.max(0,clock()-started),
  outcome:status==="PENDING"?"Stage started":status==="COMPLETED"?"Stage completed":status==="TIMED_OUT"?"Stage timed out; the remote operation may still complete":"Stage failed",
  errorCode:error?.code||null
 });
 report("PENDING");
 let timer;
 const timeout=new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Object.assign(
   new Error("PERSONNEL_ARCHIVE_STAGE_TIMEOUT: "+stage+" exceeded "+timeoutMs+" ms. The remote operation may still complete; refresh the archive before retrying."),
   {code:"PERSONNEL_ARCHIVE_STAGE_TIMEOUT",stage,timeoutMs}
  )),timeoutMs);
 });
 try{
  const result=await Promise.race([Promise.resolve().then(operation),timeout]);
  report("COMPLETED");
  return result;
 }catch(error){
  report(error?.code==="PERSONNEL_ARCHIVE_STAGE_TIMEOUT"?"TIMED_OUT":"FAILED",error);
  throw error;
 }finally{
  if(timer!==undefined)clearTimeout(timer);
 }
}
