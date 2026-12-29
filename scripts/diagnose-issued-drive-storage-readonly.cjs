const {initializeApp,cert,getApps}=require("firebase-admin/app");
const {getFirestore}=require("firebase-admin/firestore");
const {GoogleAuth}=require("google-auth-library");

const PROJECT_ID="irpa-digital-board-governance";
const TYPES=new Set([
 "PROCUREMENT_REQUEST","REQUEST_FOR_QUOTATION","PURCHASE_ORDER","GOODS_SERVICES_RECEIVED_NOTE","DELIVERY_NOTE",
 "PAYMENT_VOUCHER","DONOR_INVOICE_FUND_REQUEST","CASH_RECEIPT","INVOICE","EXPENSE_CLAIM_TRAVEL_AUTHORISATION",
 "PETTY_CASH_IMPREST_VOUCHER","PETTY_CASH_VOUCHER","DONOR_FINANCIAL_REPORT","DOCUMENT_REGISTER"
]);

async function main(){
 if(!process.env.FIREBASE_SERVICE_ACCOUNT)throw new Error("FIREBASE_SERVICE_ACCOUNT_REQUIRED");
 const serviceAccount=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
 if(serviceAccount.project_id!==PROJECT_ID)throw new Error("FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH");
 if(!getApps().length)initializeApp({credential:cert(serviceAccount),projectId:PROJECT_ID});
 const db=getFirestore();
 const auth=new GoogleAuth({credentials:serviceAccount,scopes:["https://www.googleapis.com/auth/drive.metadata.readonly"]});
 const client=await auth.getClient();
 const snapshot=await db.collection("documents").get();
 const candidates=snapshot.docs.filter(row=>{
  const d=row.data()||{};
  const issued=String(d.issuanceStatus||"").toUpperCase()==="ISSUED"||String(d.status||"").toUpperCase()==="ISSUED";
  const pdf=String(d.contentType||"application/pdf")==="application/pdf";
  const canonical=d.storageReference?.provider==="drive"&&String(d.storageReference?.fileId||"").trim()||
    d.storageReference?.provider==="r2"&&String(d.storageReference?.primaryStorageId||"").trim();
  return TYPES.has(String(d.documentType||""))&&issued&&pdf&&!canonical;
 });
 const results=[];
 for(const row of candidates){
  const d=row.data()||{},fileId=String(d.fileId||d.storageReference?.fileId||"").trim();
  const item={
   documentId:row.id,
   title:String(d.title||d.documentTitle||d.fileName||""),
   documentType:String(d.documentType||""),
   issuedAt:String(d.issuedAt||d.createdAt||""),
   ownerUid:String(d.ownerUid||""),
   driveFileId:fileId,
   driveMetadataStatus:null,
   driveName:"",
   mimeType:"",
   modifiedTime:"",
   trashed:null,
   diagnosticClass:""
  };
  if(!fileId){item.diagnosticClass="MISSING_DRIVE_FILE_ID";results.push(item);continue;}
  try{
   const response=await client.request({
    url:"https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(fileId)+"?fields=id,name,mimeType,modifiedTime,trashed",
    method:"GET"
   });
   const metadata=response.data||{};
   item.driveMetadataStatus=Number(response.status||200);
   item.driveName=String(metadata.name||"");
   item.mimeType=String(metadata.mimeType||"");
   item.modifiedTime=String(metadata.modifiedTime||"");
   item.trashed=metadata.trashed===true;
   item.diagnosticClass=item.trashed?"DRIVE_FILE_IN_TRASH":item.mimeType!=="application/pdf"?"DRIVE_MIME_TYPE_MISMATCH":"DRIVE_FILE_METADATA_FOUND";
  }catch(error){
   const status=Number(error?.response?.status||error?.status||0)||null;
   item.driveMetadataStatus=status;
   item.diagnosticClass=status===404?"NOT_FOUND_OR_NOT_ACCESSIBLE":status===403?"ACCESS_DENIED":status?"DRIVE_HTTP_ERROR_"+status:"DRIVE_REQUEST_ERROR";
  }
  results.push(item);
 }
 const counts=results.reduce((acc,item)=>{acc[item.diagnosticClass]=(acc[item.diagnosticClass]||0)+1;return acc;},{});
 const report={mode:"READ_ONLY_DIAGNOSTICS",projectId:PROJECT_ID,generatedAt:new Date().toISOString(),candidateCount:results.length,counts,results};
 console.log("ISSUED_DRIVE_READ_ONLY_DIAGNOSTICS "+JSON.stringify(report));
 if(process.env.GITHUB_OUTPUT){
  const fs=require("node:fs");
  fs.appendFileSync(process.env.GITHUB_OUTPUT,"candidate_count="+results.length+"\n");
 }
 if(process.env.GITHUB_STEP_SUMMARY){
  const fs=require("node:fs");
  const esc=value=>String(value??"").replace(/\|/g,"\\|").replace(/[\r\n]+/g," ");
  const rows=results.map(item=>"| "+[item.documentId,item.title,item.documentType,item.issuedAt,item.ownerUid,item.driveFileId,item.driveMetadataStatus??"",item.driveName,item.mimeType,item.trashed??"",item.diagnosticClass].map(esc).join(" | ")+" |").join("\n");
  const summary=[
   "### Issued Drive document diagnostics — READ ONLY",
   "- Firestore operations: collection read only.",
   "- Google Drive operations: metadata GET only; no file contents downloaded.",
   "- Firestore writes: 0.",
   "- Drive uploads, moves, updates and deletions: 0.",
   "- Candidate records: "+results.length,
   "- Diagnostic classifications: "+JSON.stringify(counts),
   "",
   "| Document ID | Title | Type | Issued at | Owner UID | Drive file ID | HTTP | Drive name | MIME type | Trashed | Classification |",
   "|---|---|---|---|---|---|---:|---|---|---|---|",
   rows,
   ""
  ].join("\n");
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
 }
}
main().catch(error=>{console.error("ISSUED_DRIVE_READ_ONLY_DIAGNOSTICS_FAILED "+String(error?.message||"UNKNOWN"));process.exitCode=1;});
