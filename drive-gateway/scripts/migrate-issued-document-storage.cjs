const crypto=require("node:crypto");
const {initializeApp,cert,getApps}=require("firebase-admin/app");
const {getFirestore,FieldValue}=require("firebase-admin/firestore");
const {GoogleAuth}=require("google-auth-library");

const PROJECT_ID="irpa-digital-board-governance";
const TYPES=new Set([
 "PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE",
 "PAYMENT_VOUCHER","DONOR_INVOICE_FUND_REQUEST","CASH_RECEIPT","INVOICE","EXPENSE_CLAIM_TRAVEL_AUTHORISATION",
 "PETTY_CASH_IMPREST_VOUCHER","PETTY_CASH_VOUCHER","DONOR_FINANCIAL_REPORT","STAFF_APPLICATION","DOCUMENT_REGISTER"
]);
const dryRun=String(process.env.DRY_RUN||"true").toLowerCase()==="true";
const approval=String(process.env.LETTERHEAD_APPROVED||"").trim();
if(approval!=="YES")throw new Error("LETTERHEAD_APPROVAL_REQUIRED");
if(!process.env.FIREBASE_SERVICE_ACCOUNT)throw new Error("FIREBASE_SERVICE_ACCOUNT_REQUIRED");
const serviceAccount=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
if(serviceAccount.project_id!==PROJECT_ID)throw new Error("FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH");
if(!getApps().length)initializeApp({credential:cert(serviceAccount),projectId:PROJECT_ID});
const db=getFirestore();
const auth=new GoogleAuth({credentials:serviceAccount,scopes:["https://www.googleapis.com/auth/drive.readonly"]});
const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
const counts={migrated:0,skipped:0,failed:0,eligible:0};
const failures=[];
async function driveMetadata(fileId){
 const client=await auth.getClient();
 try{
  const response=await client.request({url:"https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&fields=id,name,mimeType,trashed,parents,createdTime,modifiedTime",method:"GET",responseType:"json"});
  return{status:Number(response.status||200),file:response.data||{}};
 }catch(error){
  return{status:Number(error?.response?.status||error?.status||0),error:String(error?.message||"DRIVE_METADATA_LOOKUP_FAILED").slice(0,160)};
 }
}
async function driveBytes(fileId){
 const client=await auth.getClient();
 try{
  const response=await client.request({url:"https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&alt=media",method:"GET",responseType:"arraybuffer"});
  return Buffer.from(response.data);
 }catch(error){
  error.driveHttpStatus=Number(error?.response?.status||error?.status||0);
  throw error;
 }
}
function likelyDriveCause(metadata,downloadError){
 const status=Number(metadata?.status||0),downloadStatus=Number(downloadError?.driveHttpStatus||0);
 if(status===403||downloadStatus===403)return"PERMISSION_DENIED";
 if(status===404)return"NOT_FOUND_OR_NOT_VISIBLE: deleted, wrong ID, or inaccessible; Drive 404 does not distinguish these causes";
 if(metadata?.file?.trashed===true)return"TRASHED";
 if(status>=200&&status<300&&downloadStatus===404)return"MEDIA_NOT_FOUND_OR_ACCESS_RESTRICTED";
 return"UNKNOWN";
}
async function run(){
 const snapshot=await db.collection("documents").get();
 const candidates=snapshot.docs.filter(s=>{
  const d=s.data()||{};
  return TYPES.has(String(d.documentType||""))&&String(d.issuanceStatus||"").toUpperCase()==="ISSUED"&&String(d.contentType||"application/pdf")==="application/pdf";
 });
 for(const row of candidates){
  const id=row.id,d=row.data()||{};
  try{
   const existing=d.storageReference;
   // A canonical provider reference is already migrated. In particular, do not
   // dereference a stale legacy Drive fileId when the document now lives in R2.
   const hasCanonicalDrive=existing?.provider==="drive"&&String(existing.fileId||"").trim();
   const hasCanonicalR2=existing?.provider==="r2"&&String(existing.primaryStorageId||"").trim();
   if(hasCanonicalDrive||hasCanonicalR2){counts.skipped++;continue;}
   const fileId=String(d.fileId||"").trim(),expected=String(d.sha256||"").toLowerCase();
   if(!fileId||!/^[a-f0-9]{64}$/.test(expected)){counts.skipped++;continue;}
   const canonical={provider:"drive",fileId};
   const metadata=await driveMetadata(fileId);
   let source;
   try{source=await driveBytes(fileId);}
   catch(error){
    error.driveMetadataStatus=metadata.status;
    error.driveName=metadata.file?.name||"";
    error.driveTrashed=metadata.file?.trashed===true;
    error.likelyCause=likelyDriveCause(metadata,error);
    throw error;
   }
   const sourceHash=sha(source);
   if(sourceHash!==expected)throw new Error("SOURCE_SHA256_MISMATCH");
   const readBack=await driveBytes(fileId),readBackHash=sha(readBack);
   if(readBackHash!==sourceHash)throw new Error("READ_BACK_SHA256_MISMATCH");
   counts.eligible++;
   if(dryRun)continue;
   const auditId="document-storage-reference-"+id+"-"+crypto.randomUUID();
   const batch=db.batch();
   batch.update(row.ref,{storageReference:canonical,storageProvider:"drive",storageReferenceMigratedAt:FieldValue.serverTimestamp()});
   batch.set(db.collection("audit").doc(auditId),{
    action:"DOCUMENT_STORAGE_REFERENCE_MIGRATED",
    collection:"documents",recordId:id,actor:"IRPA-DBGS guarded storage-reference migration",
    provider:"drive",fileId,sha256Before:sourceHash,sha256AfterReadBack:readBackHash,
    originalPreserved:true,dryRun:false,createdAt:FieldValue.serverTimestamp()
   });
   await batch.commit();
   const verify=(await row.ref.get()).data()||{};
   const audit=await db.collection("audit").doc(auditId).get();
   const finalBytes=await driveBytes(fileId);
   if(verify.storageReference?.provider!=="drive"||verify.storageReference?.fileId!==fileId||
      !audit.exists||sha(finalBytes)!==expected)throw new Error("FIRESTORE_OR_DRIVE_READ_BACK_VERIFICATION_FAILED");
   counts.migrated++;
  }catch(error){
   counts.failed++;
   const metadataStatus=Number(error?.driveMetadataStatus||0),downloadStatus=Number(error?.driveHttpStatus||0);
   failures.push({
    documentId:id,
    documentType:String(d.documentType||""),
    title:String(d.title||d.documentTitle||d.fileName||""),
    date:String(d.issuedAt||d.createdAt||d.updatedAt||""),
    ownerUid:String(d.ownerUid||""),
    driveFileId:String(d.fileId||""),
    driveMetadataStatus:metadataStatus||null,
    driveDownloadStatus:downloadStatus||null,
    driveName:String(error?.driveName||""),
    driveTrashed:error?.driveTrashed===true,
    likelyCause:String(error?.likelyCause||"UNKNOWN"),
    code:String(error?.message||"MIGRATION_FAILED").slice(0,160)
   });
  }
 }
 const summary={dry_run:dryRun,letterhead_approved:approval,counts,failures};
 console.log("DOCUMENT_STORAGE_MIGRATION "+JSON.stringify(summary));
 if(process.env.GITHUB_OUTPUT){
  const fs=require("node:fs");
  fs.appendFileSync(process.env.GITHUB_OUTPUT,
   "migrated="+counts.migrated+"\nskipped="+counts.skipped+"\nfailed="+counts.failed+"\neligible="+counts.eligible+"\n");
 }
 if(process.env.GITHUB_STEP_SUMMARY){
  const fs=require("node:fs");
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
   "### Issued-document storage-reference migration\n"+
   "- Mode: "+(dryRun?"DRY RUN":"REAL")+
   "\n- Eligible: "+counts.eligible+"\n- Migrated: "+counts.migrated+
   "\n- Skipped: "+counts.skipped+"\n- Failed: "+counts.failed+
   "\n- Original Drive objects deleted: 0\n");
 }
 if(counts.failed>0)process.exitCode=1;
}
run().catch(error=>{console.error("DOCUMENT_STORAGE_MIGRATION_FATAL "+String(error?.message||error));process.exitCode=1;});
