import { createPaymentSheetService, PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION } from "./paymentSheet.mjs";

const MAX_UPLOAD_BYTES=30*1024*1024;
const MAX_SOURCE_BYTES=10*1024*1024;
const MAX_PNG_TOTAL_BYTES=20*1024*1024;
const fail=(message,status=400,code="PAYMENT_SHEET_REQUEST_INVALID")=>Object.assign(new Error(message),{status,code});
const json=(data,status=200,headers={})=>Response.json(data,{status,headers});
function authoriserRejection(resolution){
 const code=String(resolution?.reasonCode||"PAYMENT_SHEET_ED_DELEGATION_REQUIRED");
 const messages={
  PAYMENT_SHEET_AUTHORISER_EMAIL_INVALID:"Enter a valid email address for the current Executive Director or an active ED delegate.",
  PAYMENT_SHEET_ED_REGISTER_AMBIGUOUS:"The current Executive Director appointment cannot be verified uniquely. No invitations were sent.",
  PAYMENT_SHEET_AUTHORISER_EMAIL_UNREGISTERED:"This email does not match an active Employee Register email. Enter the Executive Director's or an active ED delegate's registered email.",
  PAYMENT_SHEET_AUTHORISER_EMAIL_AMBIGUOUS:"This email matches more than one Employee Register record. Use a unique registered email.",
  PAYMENT_SHEET_ED_DELEGATION_REQUIRED:"This person is not currently delegated by the Executive Director to authorise Payment Sheets. Choose the current Executive Director or an active ED delegate. No invitations were sent.",
  PAYMENT_SHEET_ED_DELEGATION_AMBIGUOUS:"More than one current ED delegation matches this person. Resolve the overlapping delegation records before sending."
 };
 return fail(messages[code]||"This person is not authorised to approve Payment Sheets. Choose the current Executive Director or an active ED delegate. No invitations were sent.",403,code);
}
async function requireFreshUser(ctx,request){const user=await ctx.authenticate(request);if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");if(typeof ctx.verifyFreshEmail!=="function")throw fail("Fresh Firebase email verification is unavailable.",503,"PAYMENT_SHEET_EMAIL_VERIFICATION_UNAVAILABLE");return ctx.verifyFreshEmail(user);}
async function requireRegisteredRequester(ctx,user){
 if(typeof ctx.resolvePaymentSheetRequester!=="function")throw fail("The active Member/Employee register resolver is unavailable.",503,"PAYMENT_SHEET_REQUESTER_REGISTER_UNAVAILABLE");
 const registered=await ctx.resolvePaymentSheetRequester(user);
 if(registered?.active!==true)throw fail("An active IRPA Member or Employee register record is required to prepare and send a Payment Sheet.",403,"PAYMENT_SHEET_REQUESTER_REGISTER_REQUIRED");
 return {...user,paymentSheetRequesterRole:String(registered.role|| (registered.sourceCollection==="employees"?"Employee":"Member")),paymentSheetRequesterSource:String(registered.sourceCollection||"")};
}
function serviceFor(ctx){
 const meta={get:(collection,id)=>ctx.firestore.get(collection,id),list:(collection,field,value,limit)=>ctx.firestore.list(collection,field,value,limit),create:(collection,id,record)=>ctx.firestore.create(collection,id,record),update:(collection,id,record)=>ctx.firestore.update(collection,id,record),delete:(collection,id)=>{if(collection!=="paymentSheets"||typeof ctx.firestore.delete!=="function")throw fail("Only owner-approved TRIAL payment-sheet records can be deleted.",403,"PAYMENT_SHEET_TRIAL_CLEANUP_UNAVAILABLE");return ctx.firestore.delete(collection,id);}};
 const storage={put:item=>ctx.storage.put(item),get:id=>ctx.storage.get("payment-sheets/",String(id)),delete:id=>ctx.storage.delete?.("payment-sheets/",String(id))};
 return createPaymentSheetService({meta,storage,env:{IRPA_PAYMENT_PARTICULARS_ENCRYPTION_KEY:ctx.paymentSheetEncryptionKey},audit:{write:(id,event)=>ctx.audit?.write?.(id,event)},notifyRequester:message=>ctx.mailer?.sendPaymentSheetLink?.(message),resolvePaymentFinanceAuthority:ctx.resolvePaymentFinanceAuthority,resolveActualDataGate:ctx.paymentSheetActualDataGate,resolvePaymentSheetFinanceAttendant:ctx.resolvePaymentSheetFinanceAttendant,listPaymentSheetFinanceAttendants:ctx.listPaymentSheetFinanceAttendants,verifyPaymentSheetExecutiveDirector:ctx.verifyPaymentSheetExecutiveDirector,now:()=>ctx.clock?.()||new Date()});
}
function isFile(value){return value&&typeof value.arrayBuffer==="function"&&typeof value.name==="string";}
const localPaymentLocks=new Map();
async function withLocalPaymentLock(id,operation){
 const key=String(id),previous=localPaymentLocks.get(key)||Promise.resolve();
 let release;const gate=new Promise(resolve=>{release=resolve;}),tail=previous.then(()=>gate);
 localPaymentLocks.set(key,tail);await previous;
 try{return await operation();}finally{release();if(localPaymentLocks.get(key)===tail)localPaymentLocks.delete(key);}
}
async function withPaymentSheetLock(ctx,id,operation){
 const namespace=ctx.paymentSheetProcessor;
 if(!namespace?.idFromName)return withLocalPaymentLock(id,operation);
 const stub=namespace.get(namespace.idFromName("payment-sheet-lock:"+String(id)));
 const acquired=await stub.fetch(new Request("https://payment-sheet-processor/lock",{method:"POST"}));
 const payload=await acquired.json().catch(()=>({}));
 if(!acquired.ok||payload.ok!==true||!payload.token)throw fail(String(payload.error||"A concurrent payment-sheet operation is in progress."),acquired.status||409,String(payload.code||"PAYMENT_SHEET_CONCURRENT_UPDATE"));
 try{return await operation();}
 finally{await stub.fetch(new Request("https://payment-sheet-processor/unlock",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:payload.token})})).catch(()=>{});}
}

async function readProcessorArtifact(stub,uploadId,artifactKey,metadata){
 const output=new Uint8Array(Number(metadata.byteLength));let offset=0;
 for(let index=0;index<Number(metadata.chunkCount);index++){
  const response=await stub.fetch("https://payment-sheet-processor/artifact/"+uploadId+"/"+artifactKey+"/"+index);
  if(!response.ok)throw fail("The isolated payment processor artifact could not be retrieved.",503,"PAYMENT_SHEET_PROCESSOR_ARTIFACT_MISSING");
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(Number(response.headers.get("x-payment-chunk-count"))!==Number(metadata.chunkCount)||Number(response.headers.get("x-payment-artifact-length"))!==Number(metadata.byteLength)||offset+bytes.byteLength>output.byteLength)throw fail("The isolated payment processor returned inconsistent artifact chunks.",503,"PAYMENT_SHEET_PROCESSOR_ARTIFACT_INVALID");
  output.set(bytes,offset);offset+=bytes.byteLength;
 }
 if(offset!==output.byteLength)throw fail("The isolated payment processor returned a truncated artifact.",503,"PAYMENT_SHEET_PROCESSOR_ARTIFACT_INVALID");
 return output;
}
export async function handlePaymentSheetRoute(request,ctx){
 const url=new URL(request.url),method=request.method,headers=ctx.corsHeaders?.(request)||{},path=url.pathname;
 const preparePath=path==="/api/payment-sheets/prepare";
 const authorisationTasksPath=path==="/api/payment-sheets/authorisation-tasks";
 const financeTasksPath=path==="/api/payment-sheets/finance-tasks";
 const financeAttendantsPath=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/finance-attendants$/);
 const financeAttendantAssignmentMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/finance-attendant$/);
 const financeCompiledMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/finance-compiled\.pdf$/);
 const deliveryMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/delivery\/([A-Za-z0-9_-]{1,100})$/);
 const authorisationMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authorisation$/);
 const authoriserOpenMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/open$/);
 fix/payment-bearer-full-document-lifecycle-20261228
 const authoriserRowsMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/rows$/);
 const authoriserDocumentMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/document\.pdf$/);

 const authoriserDocumentMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/document\.pdf$/);
 const authoriserNoticeResendMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/notices\/([A-Za-z0-9_-]{1,100})\/resend$/);
 const authoriserDeclarationMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser\/access-declaration$/);
 const authoriserAssignmentMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/authoriser$/);
 main
 const sendMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/send$/);
 const legacyCopyMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signer-copy\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 const openMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/open$/);
 const copyMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/copy\.pdf$/);
 const signMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/sign$/);
 const collectionMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/collection$/);
 const previewMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/requester-preview\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 const termsMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/terms$/);
 const manageMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/manage$/);
 const payerMethodMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/payment-method$/);
 const particularsMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/particulars$/);
 const replaceInvitationMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/invitation\/replace$/);
 const revokeInvitationMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/invitation\/revoke$/);
 const mobileMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/mobile-verification$/);
 const paidMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/signers\/([A-Za-z0-9_-]{1,100})\/paid$/);
 const requesterSignedMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/requester-signed\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 const requesterPaymentDetailsMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/requester-payment-details\/([A-Za-z0-9_-]{1,100})\.pdf$/);
 const financeMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/finance\.pdf$/);
 const sheetAssetMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/(source|compiled)\.pdf$/);
 const oversightMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/oversight$/);
 const oversightCommentMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/oversight\/comments$/);
 const auditMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/audit$/);
 const cleanupMatch=path.match(/^\/api\/payment-sheets\/([A-Za-z0-9_-]{8,80})\/cleanup-trial$/);
 try{
  const service=serviceFor(ctx);
  if(method==="POST"&&preparePath)throw fail("The PDF/raster-masking Payment Sheet preparation route has been retired. Use the structured Payment Sheet workflow.",410,"PAYMENT_SHEET_LEGACY_MASKING_RETIRED");
  if(method==="GET"&&financeTasksPath){
    const user=await requireFreshUser(ctx,request);
    const tasks=await service.financeTasks({actor:user});
    return json({ok:true,tasks},200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="GET"&&financeAttendantsPath){
    const user=await requireFreshUser(ctx,request);
    const result=await service.listFinanceAttendants({id:financeAttendantsPath[1],actor:user});
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="POST"&&financeAttendantAssignmentMatch){
    const user=await requireFreshUser(ctx,request),body=await request.json().catch(()=>({}));
    const result=await withPaymentSheetLock(ctx,financeAttendantAssignmentMatch[1],()=>service.assignFinanceAttendant({id:financeAttendantAssignmentMatch[1],actor:user,financeAttendantUid:body.financeAttendantUid}));
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="GET"&&authorisationTasksPath){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The Executive Director/delegation authority resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authority=await ctx.resolvePaymentSheetAuthoriser(user);
   if(!authority||String(authority.uid||"")!==String(user.uid||""))throw fail("The signed-in UID does not resolve to current Payment Sheet authorisation authority.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
   const [inProgress,signed,awaiting]=await Promise.all([
    ctx.firestore.list("paymentSheets","status","IN_PROGRESS",100),
    ctx.firestore.list("paymentSheets","status","SIGNED",100),
    ctx.firestore.list("paymentSheets","status","AWAITING_AUTHORISATION",100)
   ]);
   const unique=[...new Map([...inProgress,...signed,...awaiting].map(record=>[String(record.id),record])).values()];
   const tasks=unique.filter(record=>record?.documentType==="PAYMENT_SHEET"&&record.authoriserStatus==="ASSIGNED"&&String(record.authoriserUid||"")===String(user.uid||"")&&String(record.authoriserEmail||"").trim().toLowerCase()===String(user.email||"").trim().toLowerCase()&&String(record.requesterUid||"")!==String(user.uid||"")&&record.authoriserAccessDeclaration?.accepted===true&&record.authoriserAccessDeclaration?.version===PAYMENT_SHEET_AUTHORISER_ACCESS_DECLARATION_VERSION&&String(record.authoriserAccessDeclaration?.actorUid||"")===String(user.uid||""))
    .map(record=>({
     id:String(record.id),
     title:String(record.title||"Payment Sheet"),
     period:String(record.period||""),
     status:String(record.status||""),
     dataMode:String(record.dataMode||record.recordOrigin||""),
     rows:(record.signers||[]).filter(row=>row.status==="SIGNED"&&row.confirmed===true&&row.flagged!==true)
      .map(row=>({signerId:String(row.signerId),signerName:String(row.signerName||row.email||"Signer"),amount:row.amount,currency:row.currency,signedAt:row.signedAt||null}))
    }))
    .filter(task=>task.rows.length>0);
   return json({ok:true,authority:{role:authority.authorityRole,capacity:authority.capacity},tasks},200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
    if(authoriserOpenMatch&&method!=="GET"){
    await requireFreshUser(ctx,request);
    throw fail("Payment Sheet authoriser links never act as bearer credentials. Use the authenticated document link.",405,"PAYMENT_SHEET_AUTHENTICATION_REQUIRED");
  }
  if(method==="GET"&&authoriserOpenMatch){
    const user=await requireFreshUser(ctx,request);
    if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The current Executive Director/delegation authority resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const authority=await ctx.resolvePaymentSheetAuthoriser(user);
    if(!authority||String(authority.uid||"")!==String(user.uid||""))throw fail("The signed-in account is not currently authorised for Payment Sheet decisions.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
    const result=await service.authorisationDocument({id:authoriserOpenMatch[1],actor:user,authority});
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="GET"&&authoriserDocumentMatch){
    const user=await requireFreshUser(ctx,request);
    if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The current Executive Director/delegation authority resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const authority=await ctx.resolvePaymentSheetAuthoriser(user);
    if(!authority||String(authority.uid||"")!==String(user.uid||""))throw fail("The signed-in account is not currently authorised for Payment Sheet decisions.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
    const result=await service.authorisationDocumentPdf({id:authoriserDocumentMatch[1],actor:user,authority});
    return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="IRPA-complete-signed-payment-sheet.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers,"access-control-expose-headers":[headers["access-control-expose-headers"],"x-document-sha256"].filter(Boolean).join(", ")}});
   }
   if(method==="POST"&&authoriserDeclarationMatch){
    const user=await requireFreshUser(ctx,request);
    if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The current Executive Director/delegation authority resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const authority=await ctx.resolvePaymentSheetAuthoriser(user);
    if(!authority||String(authority.uid||"")!==String(user.uid||""))throw fail("The signed-in account is not currently authorised for Payment Sheet decisions.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
    let body;try{body=await request.json();}catch{throw fail("The Payment Sheet access-category declaration is required.");}
    const result=await service.acceptAuthoriserAccessDeclaration({id:authoriserDeclarationMatch[1],actor:user,authority,declaration:body});
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="POST"&&authoriserNoticeResendMatch){
    const user=await requireFreshUser(ctx,request);
    if(typeof ctx.resolvePaymentSheetAuthoriserEmail!=="function")throw fail("The Employee Register and ED delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const assigned=await ctx.firestore.get("paymentSheets",authoriserNoticeResendMatch[1]);
    if(!assigned)throw fail("Payment Sheet not found.",404,"PAYMENT_SHEET_NOT_FOUND");
    const authoriserResolution=await ctx.resolvePaymentSheetAuthoriserEmail(String(assigned.authoriserEmail||""));
    const sendLink=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
    const result=await withPaymentSheetLock(ctx,authoriserNoticeResendMatch[1],()=>service.retryAuthoriserNotice({id:authoriserNoticeResendMatch[1],signerId:authoriserNoticeResendMatch[2],actor:user,authoriserResolution,sendLink,appUrl:ctx.appUrl}));
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
   if(method==="POST"&&authoriserAssignmentMatch){
   const user=await requireFreshUser(ctx,request);
   let body;try{body=await request.json();}catch{throw fail("An authoriser email is required.");}
   if(typeof ctx.resolvePaymentSheetAuthoriserEmail!=="function")throw fail("The Employee Register and ED delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authoriserResolution=await ctx.resolvePaymentSheetAuthoriserEmail(body.email);
   if(authoriserResolution?.authorised===true&&String(authoriserResolution.uid||"")===String(user.uid||""))throw fail("The requester cannot authorise their own Payment Sheet. Choose another current ED-authorised person.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
   const sendLink=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
   const result=await withPaymentSheetLock(ctx,authoriserAssignmentMatch[1],()=>service.assignAuthoriser({id:authoriserAssignmentMatch[1],actor:user,email:body.email,authoriserResolution,sendLink,appUrl:ctx.appUrl}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&path==="/api/payment-sheets/palette-access"){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetRequester!=="function")throw fail("The active Member/Employee register resolver is unavailable.",503,"PAYMENT_SHEET_REQUESTER_REGISTER_UNAVAILABLE");
   const registered=await ctx.resolvePaymentSheetRequester(user);
   return json({ok:true,allowed:registered?.active===true,requesterRole:registered?.active===true?String(registered.role||""):""},200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="POST"&&path==="/api/payment-sheets/structured"){
   const user=await requireFreshUser(ctx,request);
   const requester=await requireRegisteredRequester(ctx,user);
   let body;try{body=await request.json();}catch{throw fail("Structured payment-sheet entries are invalid.");}
   let authoriserResolution={authorised:false,reasonCode:"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE"};
   if(typeof ctx.resolvePaymentSheetAuthoriserEmail==="function"){
    try{authoriserResolution=await ctx.resolvePaymentSheetAuthoriserEmail(body.authoriserEmail)||authoriserResolution;}
    catch(error){authoriserResolution={authorised:false,reasonCode:String(error?.code||"PAYMENT_SHEET_AUTHORISER_AUTHORITY_UNAVAILABLE")};}
   }
   const result=await service.createStructured({input:body,requester,authoriserResolution});
   return json(result,201,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&preparePath){
   const length=Number(request.headers.get("content-length")||0);if(length>MAX_UPLOAD_BYTES)throw fail("Payment-sheet upload exceeds the 30 MB limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");
   const user=await ctx.authenticate(request);if(!user?.uid)throw fail("Authentication is required.",401,"AUTH_REQUIRED");
   if(ctx.paymentSheetProcessor?.idFromName){
    const uploadId=crypto.randomUUID(),stub=ctx.paymentSheetProcessor.get(ctx.paymentSheetProcessor.idFromName(uploadId));
    const processorHeaders=new Headers({"content-type":request.headers.get("content-type")||"","X-IRPA-Payment-Upload-Id":uploadId,"X-IRPA-Payment-Owner-Uid":String(user.uid)});
    const contentLength=request.headers.get("content-length");if(contentLength)processorHeaders.set("content-length",contentLength);
    const processed=await stub.fetch(new Request("https://payment-sheet-processor/prepare",{method:"POST",headers:processorHeaders,body:request.body,duplex:"half"}));
    if(!processed.ok){const error=await processed.json().catch(()=>({}));throw fail(String(error.error||"Payment image processing failed."),processed.status,String(error.code||"PAYMENT_SHEET_PROCESSOR_FAILURE"));}
    const artifacts=await processed.json();
    try{
     const sourceBytes=await readProcessorArtifact(stub,uploadId,"source",artifacts.source);
     const result=await service.prepareFromRequesterPngArtifacts({
      input:artifacts.input,sourceBytes,requester:user,preparedCopies:artifacts.signers,
      loadCopy:(signerId,metadata)=>readProcessorArtifact(stub,uploadId,"copy:"+signerId,metadata)
     });
     return json({ok:true,...result},201,{"cache-control":"no-store",...headers});
    }finally{
     await stub.fetch("https://payment-sheet-processor/upload/"+uploadId,{method:"DELETE"}).catch(()=>{});
    }
   }
   // In-process path is retained only for direct Node unit tests without a Workerd binding.
   let form;try{form=await request.formData();}catch{throw fail("Payment-sheet upload must use multipart form data.");}
   let input;try{input=JSON.parse(String(form.get("manifest")||""));}catch{throw fail("Payment-sheet manifest is invalid.");}
   const source=form.get("source");if(!isFile(source)||!/\.pdf$/i.test(source.name)||source.type&&source.type!=="application/pdf")throw fail("The requester source must be a PDF.",422,"PAYMENT_SHEET_SOURCE_INVALID");
   const sourceBytes=new Uint8Array(await source.arrayBuffer());if(sourceBytes.length>MAX_SOURCE_BYTES)throw fail("The original source PDF exceeds the 10 MB limit.",413,"PAYMENT_SHEET_SOURCE_TOO_LARGE");
   const preparedPages=[];let pngBytes=0;
   for(const [name,value] of form.entries()){
    if(name==="manifest"||name==="source"||!isFile(value))continue;
    if(name.startsWith("copy:")||/\.pdf$/i.test(value.name)||value.type==="application/pdf")throw fail("Signer PDF uploads are prohibited. Upload one masked PNG per signer per page.",422,"PAYMENT_SHEET_SIGNER_PDF_FORBIDDEN");
    const match=name.match(/^page:([A-Za-z0-9_-]{1,100}):([1-9][0-9]{0,2})$/);
    if(!match||value.type!=="image/png"||!/\.png$/i.test(value.name))throw fail("Every signer page upload must be a PNG file with its signer and page identity.",422,"PAYMENT_SHEET_PAGE_NOT_PNG");
    const bytes=new Uint8Array(await value.arrayBuffer());if(!bytes.length||bytes.length>8*1024*1024)throw fail("Each signer PNG page must be no larger than 8 MB.",413,"PAYMENT_SHEET_PNG_TOO_LARGE");
    pngBytes+=bytes.length;if(pngBytes>MAX_PNG_TOTAL_BYTES||sourceBytes.length+pngBytes>MAX_UPLOAD_BYTES)throw fail("Payment-sheet PNG uploads exceed the aggregate upload limit.",413,"PAYMENT_SHEET_UPLOAD_TOO_LARGE");
    preparedPages.push({signerId:match[1],pageNumber:Number(match[2]),bytes});
   }
   if(!preparedPages.length)throw fail("No signer PNG pages were uploaded.",422,"PAYMENT_SHEET_SIGNER_PAGE_MISSING");
   const result=await service.prepareFromRequesterPngPages({input,sourceBytes,requester:user,preparedPages});
   return json({ok:true,...result},201,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&legacyCopyMatch)throw fail("Signer-copy access requires the verified invitation session.",403,"PAYMENT_SHEET_SIGN_SESSION_REQUIRED");
  if(method==="POST"&&termsMatch){
   const user=await requireFreshUser(ctx,request);let body;try{body=await request.json();}catch{throw fail("Payer terms acceptance is required.");}
   const result=await withPaymentSheetLock(ctx,termsMatch[1],()=>service.acceptPayerTerms({id:termsMatch[1],actor:user,termsVersion:body.termsVersion}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&manageMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.requesterOverview({id:manageMatch[1],actor:user});
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&sheetAssetMatch){
   const user=await requireFreshUser(ctx,request);
   const oversightRole=typeof ctx.resolvePaymentOversightAuthority==="function"?await ctx.resolvePaymentOversightAuthority(user):null;
   const result=await service.getFullSheetAsset({id:sheetAssetMatch[1],user,ownerSessionToken:request.headers.get("X-Payment-Session")||"",oversightRole,asset:sheetAssetMatch[2]});
   const isSource=sheetAssetMatch[2]==="source";
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":isSource?'inline; filename="IRPA-payment-sheet-source.pdf"':'inline; filename="IRPA-payment-sheet-compiled.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,"x-original-document-sha256":result.originalHash,...headers}});
  }
  if(method==="GET"&&oversightMatch){
   const user=await requireFreshUser(ctx,request);
   const oversightRole=typeof ctx.resolvePaymentOversightAuthority==="function"?await ctx.resolvePaymentOversightAuthority(user):null;
   const result=await service.oversightOverview({id:oversightMatch[1],user,oversightRole});
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&auditMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.getAudit({id:auditMatch[1],actor:user});
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="POST"&&cleanupMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await withPaymentSheetLock(ctx,cleanupMatch[1],()=>service.cleanupTrial({id:cleanupMatch[1],actor:user}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&oversightCommentMatch){
   const user=await requireFreshUser(ctx,request);let body;try{body=await request.json();}catch{throw fail("Oversight comment is required.");}
   const oversightRole=typeof ctx.resolvePaymentOversightAuthority==="function"?await ctx.resolvePaymentOversightAuthority(user):null;
   const result=await withPaymentSheetLock(ctx,oversightCommentMatch[1],()=>service.appendOversightComment({id:oversightCommentMatch[1],actor:user,oversightRole,comment:body.comment}));
   return json(result,201,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&payerMethodMatch){
   const user=await requireFreshUser(ctx,request);let body;try{body=await request.json();}catch{throw fail("The payer-selected payment method is required.");}
   const result=await withPaymentSheetLock(ctx,payerMethodMatch[1],()=>service.setRequesterPaymentMethod({id:payerMethodMatch[1],signerId:payerMethodMatch[2],paymentMethod:body.paymentMethod,actor:user}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&replaceInvitationMatch){
   const user=await requireFreshUser(ctx,request),sendLink=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
   const result=await withPaymentSheetLock(ctx,replaceInvitationMatch[1],()=>service.replaceSignerInvitation({id:replaceInvitationMatch[1],signerId:replaceInvitationMatch[2],actor:user,sendLink,appUrl:ctx.appUrl}));
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="POST"&&revokeInvitationMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await withPaymentSheetLock(ctx,revokeInvitationMatch[1],()=>service.revokeSignerInvitation({id:revokeInvitationMatch[1],signerId:revokeInvitationMatch[2],actor:user}));
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="POST"&&particularsMatch){
   let body;try{body=await request.json();}catch{throw fail("Payment particulars are required.");}
   const sendSignerNotice=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
   const result=await withPaymentSheetLock(ctx,particularsMatch[1],()=>service.saveParticulars({id:particularsMatch[1],signerId:particularsMatch[2],sessionToken:String(request.headers.get("X-Payment-Session")||body.sessionToken||""),particulars:body.particulars,sendSignerNotice,appUrl:ctx.appUrl}));
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="POST"&&mobileMatch){
   const user=await requireFreshUser(ctx,request);let body;try{body=await request.json();}catch{throw fail("Mobile verification result is required.");}
   const result=await withPaymentSheetLock(ctx,mobileMatch[1],()=>service.verifyMobile({id:mobileMatch[1],signerId:mobileMatch[2],actor:user,numberMatched:body.numberMatched===true,registeredNameMatched:body.registeredNameMatched===true}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&paidMatch){
   const user=await requireFreshUser(ctx,request);let body;try{body=await request.json();}catch{body={};}
   const result=await withPaymentSheetLock(ctx,paidMatch[1],()=>service.markPaid({id:paidMatch[1],signerId:paidMatch[2],actor:user,idempotencyKey:String(request.headers.get("Idempotency-Key")||body.idempotencyKey||"")}));
   return json(result,200,{"cache-control":"no-store",...headers});
  }
  if(method==="GET"&&requesterSignedMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.requesterSignedDocument({id:requesterSignedMatch[1],signerId:requesterSignedMatch[2],actor:user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'attachment; filename="IRPA-signed-payment-document.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="GET"&&requesterPaymentDetailsMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.requesterPaymentDetailsDocument({id:requesterPaymentDetailsMatch[1],signerId:requesterPaymentDetailsMatch[2],actor:user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'attachment; filename="IRPA-payment-particulars.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="GET"&&financeMatch){
   const user=await requireFreshUser(ctx,request);
   const bytes=await service.financePdf({id:financeMatch[1],actor:user});
   return new Response(bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'attachment; filename="IRPA-payment-finance-report.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox",...headers}});
  }
 fix/payment-bearer-full-document-lifecycle-20261228
  if(method==="GET"&&financeCompiledMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.financeCompiledPdf({id:financeCompiledMatch[1],actor:user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="IRPA-final-authorised-payment-sheet.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="GET"&&deliveryMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.deliveryPdf({id:deliveryMatch[1],signerId:deliveryMatch[2],actor:user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="IRPA-authorised-payment-sheet-row.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="POST"&&authoriserOpenMatch){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The authenticated Executive Director/delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authority=await ctx.resolvePaymentSheetAuthoriser(user);
   if(String(authority?.uid||"")!==String(user.uid||"")||!["Executive Director","ED Delegate"].includes(String(authority?.authorityRole||"")))throw fail("Only the authenticated current Executive Director or an active ED delegate may open this Payment Sheet.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
   let body;try{body=await request.json();}catch{throw fail("Authoriser invitation reference is required.");}
   const result=await withPaymentSheetLock(ctx,authoriserOpenMatch[1],async()=>{
    const assignedRecord=await ctx.firestore.get("paymentSheets",authoriserOpenMatch[1]);
    const assignedUid=String(assignedRecord?.authoriserUid||"");
    if(assignedRecord?.documentType!=="PAYMENT_SHEET"||assignedRecord?.authoriserStatus!=="ASSIGNED"||!assignedUid)throw fail("This Payment Sheet has no current assigned authoriser.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
    if(assignedRecord?.requesterUid===user.uid)throw fail("The requester cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
    if(assignedUid!==String(user.uid)||String(assignedRecord?.authoriserEmail||"").trim().toLowerCase()!==String(user.email||"").trim().toLowerCase())throw fail("The authenticated account does not match the assigned authoriser.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
    return service.openAuthoriser({id:authoriserOpenMatch[1],token:String(body.token||""),actorUid:String(user.uid)});
   });
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&authoriserRowsMatch){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The authenticated Executive Director/delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authority=await ctx.resolvePaymentSheetAuthoriser(user);
   if(String(authority?.uid||"")!==String(user.uid||"")||!["Executive Director","ED Delegate"].includes(String(authority?.authorityRole||"")))throw fail("The authenticated account no longer has current Payment Sheet authorisation authority.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
   const sessionToken=String(request.headers.get("X-Payment-Session")||"");
   const result=await withPaymentSheetLock(ctx,authoriserRowsMatch[1],async()=>{
    const assigned=await service.authoriserSessionIdentity({id:authoriserRowsMatch[1],sessionToken});
    if(assigned.uid!==String(user.uid)||assigned.email.trim().toLowerCase()!==String(user.email||"").trim().toLowerCase())throw fail("The authenticated account does not own this authoriser session.",403,"PAYMENT_SHEET_AUTHORISER_SESSION_FORBIDDEN");
    return service.authoriserRowsForSession({id:authoriserRowsMatch[1],sessionToken});
   });
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&authoriserDocumentMatch){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The current Employee Register and ED-delegation authority resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authority=await ctx.resolvePaymentSheetAuthoriser(user);
   if(String(authority?.uid||"")!==String(user.uid||"")||!["Executive Director","ED Delegate"].includes(String(authority?.authorityRole||"")))throw fail("Only the current authenticated Executive Director or active ED delegate may read the complete signed Payment Sheet.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
   const result=await withPaymentSheetLock(ctx,authoriserDocumentMatch[1],async()=>{
    const assigned=await ctx.firestore.get("paymentSheets",authoriserDocumentMatch[1]);
    if(assigned?.documentType!=="PAYMENT_SHEET"||assigned?.authoriserStatus!=="ASSIGNED"||String(assigned?.authoriserUid||"")!==String(user.uid||"")||String(assigned?.authoriserEmail||"").trim().toLowerCase()!==String(user.email||"").trim().toLowerCase())throw fail("The authenticated account does not match the currently assigned authoriser.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
    if(String(assigned?.requesterUid||"")===String(user.uid||"")||String(assigned?.documentOwnerUid||"")===String(user.uid||""))throw fail("The requester/document owner cannot access authoriser-only document details.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
    return service.authoriserDocumentForSession({id:authoriserDocumentMatch[1],sessionToken:String(request.headers.get("X-Payment-Session")||"")});
   });
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="IRPA-signed-payment-sheet.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="POST"&&authorisationMatch){
   const user=await requireFreshUser(ctx,request);
   if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The authenticated Executive Director/delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
   const authority=await ctx.resolvePaymentSheetAuthoriser(user);
   if(String(authority?.uid||"")!==String(user.uid||"")||!["Executive Director","ED Delegate"].includes(String(authority?.authorityRole||"")))throw fail("The authenticated account no longer has current Payment Sheet authorisation authority.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
   let body;try{body=await request.json();}catch{throw fail("Payment-sheet authorisation decisions are invalid.");}
   const sessionToken=String(request.headers.get("X-Payment-Session")||body.sessionToken||"");
   const result=await withPaymentSheetLock(ctx,authorisationMatch[1],async()=>{
    const assigned=await service.authoriserSessionIdentity({id:authorisationMatch[1],sessionToken});
    if(assigned.uid!==String(user.uid)||assigned.email.trim().toLowerCase()!==String(user.email||"").trim().toLowerCase())throw fail("The authenticated account does not own this authoriser session.",403,"PAYMENT_SHEET_AUTHORISER_SESSION_FORBIDDEN");
    return service.authoriseRows({id:authorisationMatch[1],authoriserSessionToken:sessionToken,authority,decisions:body.decisions,signature:body.signature,appUrl:ctx.appUrl});
   });
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }

   if(method==="POST"&&authorisationMatch){
    const user=await requireFreshUser(ctx,request);
    if(typeof ctx.resolvePaymentSheetAuthoriser!=="function")throw fail("The authenticated Executive Director/delegation resolver is unavailable.",503,"PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE");
    const authority=await ctx.resolvePaymentSheetAuthoriser(user);
    if(!authority||String(authority.uid||"")!==String(user.uid||""))throw fail("The authenticated account no longer has current Payment Sheet authorisation authority.",403,"PAYMENT_SHEET_AUTHORISER_REQUIRED");
    let body;try{body=await request.json();}catch{throw fail("Payment-sheet authorisation decisions are invalid.");}
    const result=await withPaymentSheetLock(ctx,authorisationMatch[1],async()=>{
     const record=await ctx.firestore.get("paymentSheets",authorisationMatch[1]);
     if(record?.documentType!=="PAYMENT_SHEET"||record.authoriserStatus!=="ASSIGNED"||String(record.authoriserUid||"")!==String(user.uid||"")||String(record.authoriserEmail||"").trim().toLowerCase()!==String(user.email||"").trim().toLowerCase())throw fail("The signed-in UID is not the selected authoriser for this Payment Sheet.",403,"PAYMENT_SHEET_NOMINATED_AUTHORISER_MISMATCH");
     if(String(record.requesterUid||"")===String(user.uid||"")||String(record.documentOwnerUid||"")===String(user.uid||""))throw fail("The requester/document owner cannot authorise their own Payment Sheet.",403,"PAYMENT_SHEET_SELF_AUTHORISATION_FORBIDDEN");
     return service.authoriseRows({id:authorisationMatch[1],actor:user,authority,decisions:body.decisions,signature:body.signature,appUrl:ctx.appUrl});
    });
    return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
   }
 main
  if(method==="POST"&&sendMatch){
   const user=await requireFreshUser(ctx,request);
   const requester=await requireRegisteredRequester(ctx,user);
   const sendLink=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
   const result=await withPaymentSheetLock(ctx,sendMatch[1],async()=>{
    const assignedRecord=await ctx.firestore.get("paymentSheets",sendMatch[1]);
    if(assignedRecord?.documentType!=="PAYMENT_SHEET")throw fail("The Payment Sheet record is unavailable for dispatch.",404,"PAYMENT_SHEET_NOT_FOUND");
    const assignedUid=String(assignedRecord.authoriserUid||"");
    if(assignedRecord.authoriserStatus==="ASSIGNED"&&assignedUid){
      let authority=null,reasonCode="PAYMENT_SHEET_ED_DELEGATION_REQUIRED";
      try{if(typeof ctx.resolvePaymentSheetAuthoriserUid==="function")authority=await ctx.resolvePaymentSheetAuthoriserUid(assignedUid);else reasonCode="PAYMENT_SHEET_AUTHORISER_RESOLVER_UNAVAILABLE";}
      catch(error){reasonCode=String(error?.code||"PAYMENT_SHEET_AUTHORISER_AUTHORITY_UNAVAILABLE");}
      if(String(authority?.uid||"")!==assignedUid)await service.markAuthoriserUnavailable({id:sendMatch[1],actor:requester,reasonCode});
    }
    return service.dispatchInvitations({id:sendMatch[1],actor:requester,appUrl:ctx.appUrl,sendLink});
   });
   return json({ok:true,...result},200,{"cache-control":"no-store",...headers});
  }
  if(method==="POST"&&openMatch){
   let body;try{body=await request.json();}catch{throw fail("Signer invitation token is required.");}
   const result=await withPaymentSheetLock(ctx,openMatch[1],()=>service.openSigner({id:openMatch[1],signerId:openMatch[2],token:String(body.token||"")}));
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&copyMatch){
   const result=await service.signerCopyForSession({id:copyMatch[1],signerId:copyMatch[2],sessionToken:request.headers.get("X-Payment-Session")||""});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="payment-sheet-signer-copy.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,...headers}});
  }
  if(method==="POST"&&signMatch){
   let body;try{body=await request.json();}catch{throw fail("Payment-sheet signature payload is invalid.");}
   const sendOwnerNotice=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
   const sendAuthoriserNotice=message=>ctx.mailer?.sendPaymentSheetLink?.(message);
 fix/payment-bearer-full-document-lifecycle-20261228
   const result=await withPaymentSheetLock(ctx,signMatch[1],()=>service.signPaymentRow({id:signMatch[1],signerId:signMatch[2],sessionToken:String(body.sessionToken||request.headers.get("X-Payment-Session")||""),signature:body.signature,consent:body.consent,confirmParticulars:body.confirmParticulars===true,particularsVersion:body.particularsVersion,sendOwnerNotice,sendAuthoriserNotice,appUrl:ctx.appUrl}));

   const result=await withPaymentSheetLock(ctx,signMatch[1],()=>service.signPaymentRow({id:signMatch[1],signerId:signMatch[2],sessionToken:String(body.sessionToken||request.headers.get("X-Payment-Session")||""),signature:body.signature,consent:body.consent,confirmParticulars:body.confirmParticulars===true,particularsVersion:body.particularsVersion,sendOwnerNotice,sendAuthoriserNotice,resolveAuthoriserUid:ctx.resolvePaymentSheetAuthoriserUid,appUrl:ctx.appUrl}));
 main
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&collectionMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.ownerCollection({id:collectionMatch[1],token:request.headers.get("X-Payment-Session")||"",user});
   return json(result,200,{"cache-control":"no-store, private","pragma":"no-cache",...headers});
  }
  if(method==="GET"&&previewMatch){
   const user=await requireFreshUser(ctx,request);
   const result=await service.getRequesterPreview({id:previewMatch[1],signerId:previewMatch[2],user});
   return new Response(result.bytes,{status:200,headers:{"content-type":"application/pdf","content-disposition":'inline; filename="payment-sheet-preview.pdf"',"cache-control":"no-store, private","pragma":"no-cache","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; sandbox","x-document-sha256":result.hash,"x-original-document-sha256":result.originalHash,...headers}});
  }
  return null;
 }catch(error){
  const status=Number(error?.status)>=400&&Number(error.status)<600?Number(error.status):500;
  return json({ok:false,error:String(error?.message||"Payment Sheet request failed."),code:String(error?.code||"PAYMENT_SHEET_FAILURE")},status,{"cache-control":"no-store",...headers});
 }
}