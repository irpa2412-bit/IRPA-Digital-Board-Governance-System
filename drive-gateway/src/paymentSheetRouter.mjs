import { createPaymentSheetService } from "./paymentSheet.mjs";

const MAX_UPLOAD_BYTES=45*1024*1024;
const fail=(message,status=400,code="PAYMENT_SHEET_REQUEST_INVALID")=>Object.assign(new Error(message),{status,code});
const json=(data,status=200,headers={})=>Response.json(data,{status,headers});
function serviceFor(ctx){
 const meta={
  get:(collection,id)=>ctx.firestore.get(collection,id),
  create:(collection,id,record)=>ctx.firestore.create(collection,id,record),
  update:(collection,id,record)=>ctx.firestore.update(collection,id,record)
 };
 const storage={
  put:item=>ctx.storage.put(item),
  get:id=>ctx.storage.get("payment-sheets/",String(id)),
  delete:id=>ctx.storage.delete?.("payment-sheets/",String(id))
 };
 return createPaymentSheetService({meta,storage,env:{},now:()=>ctx.clock?.()||new Date()});
}
export async function handlePaymentSheetRoute(request,ctx){
 const url=new URL(request.url),method=request.method,headers=ctx.corsHeaders?.(request)||{};
 const preparePath=url.pathname==="/api/payment-sheets/prepare";
 const copyMatch=url.pathname.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signer-copy\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 try{
  if(method==="POST"&&preparePath){
   const length=Number(request.headers.get("content-length")||0);
   if(length>MAX_UPLOAD_BYTES)throw fail("Payment-sheet upload exceeds the 45 MB limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");
   const user=await ctx.authenticate(request);
   if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");
   let form;try{form=await request.formData();}catch{throw fail("Payment-sheet upload must use multipart form data.");}
   let input;try{input=JSON.parse(String(form.get("manifest")||""));}catch{throw fail("Payment-sheet manifest is invalid.");}
   const source=form.get("source");
   if(!source||typeof source.arrayBuffer!=="function")throw fail("The requester source PDF is required.");
   const sourceBytes=new Uint8Array(await source.arrayBuffer()),preparedCopies=[];\n   if(sourceBytes.length>10*1024*1024)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
   for(const signer of input.signers||[]){
    const file=form.get("copy:"+String(signer.signerId));
    if(!file||typeof file.arrayBuffer!=="function")throw fail("A masked PDF is missing for signer "+String(signer.signerId)+".");
    const bytes=new Uint8Array(await file.arrayBuffer());\n    preparedCopies.push({signerId:String(signer.signerId),copyHash:String(form.get("hash:"+String(signer.signerId))||""),bytes});
   }
   if(sourceBytes.length+preparedCopies.reduce((sum,copy)=>sum+copy.bytes.length,0)>MAX_UPLOAD_BYTES)throw fail("Payment-sheet upload exceeds the 45 MB limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");\n   const result=await serviceFor(ctx).prepareFromRequesterCopies({input,sourceBytes,requester:user,preparedCopies});
   return json({ok:true,...result},201,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&copyMatch){
   const user=await ctx.authenticate(request);
   if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");
   const result=await serviceFor(ctx).getSignerCopy({id:copyMatch[1],signerId:copyMatch[2],user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="payment-sheet-signer-copy.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,"x-original-document-sha256":result.originalHash,...headers}});
  }
  return null;
 }catch(error){
  const status=Number(error?.status)>=400&&Number(error.status)<600?Number(error.status):500;
  return json({ok:false,error:String(error?.message||"Payment Sheet request failed."),code:String(error?.code||"PAYMENT_SHEET_FAILURE")},status,{"cache-control":"no-store",...headers});
 }
}
