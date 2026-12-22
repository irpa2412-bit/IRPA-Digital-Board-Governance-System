const clean=value=>String(value??"").trim();
const encode=value=>{
 if(value===null||value===undefined)return {nullValue:null};
 if(typeof value==="boolean")return {booleanValue:value};
 if(typeof value==="number")return Number.isInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return {arrayValue:{values:value.map(encode)}};
 if(typeof value==="object")return {mapValue:{fields:Object.fromEntries(Object.entries(value).map(([key,item])=>[key,encode(item)]))}};
 return {stringValue:String(value)};
};
const decode=field=>{
 if(!field)return null;
 if("stringValue" in field)return field.stringValue;
 if("booleanValue" in field)return field.booleanValue;
 if("integerValue" in field)return Number(field.integerValue);
 if("doubleValue" in field)return field.doubleValue;
 if("timestampValue" in field)return field.timestampValue;
 if("nullValue" in field)return null;
 if("arrayValue" in field)return (field.arrayValue.values||[]).map(decode);
 if("mapValue" in field)return Object.fromEntries(Object.entries(field.mapValue.fields||{}).map(([key,value])=>[key,decode(value)]));
 return null;
};
const plain=document=>document?.fields?Object.fromEntries(Object.entries(document.fields).map(([key,value])=>[key,decode(value)])):null;
const fields=value=>Object.fromEntries(Object.entries(value||{}).map(([key,item])=>[key,encode(item)]));
const norm=value=>clean(value).toLowerCase().replace(/[^a-z0-9]/g,"");
const active=row=>{
 const values=[row?.status,row?.employmentStatus,row?.registrationStatus].filter(value=>value!==undefined&&value!==null).map(norm);
 return values.some(value=>["active","activated","registered"].includes(value))&&!values.some(value=>["inactive","suspended","terminated","former","archived"].includes(value));
};
const roleValues=row=>[
 row?.role,row?.institutionalDesignation,row?.position,row?.jobTitle,row?.title,
 ...(Array.isArray(row?.roles)?row.roles:[]),
 ...(Array.isArray(row?.assignedRoles)?row.assignedRoles:[]),
 ...(Array.isArray(row?.selectedRoles)?row.selectedRoles:[]),
 ...(Array.isArray(row?.roleAssignments)?row.roleAssignments:[])
].map(value=>norm(typeof value==="object"?(value?.role||value?.title):value)).filter(Boolean);

export function createProfileArchiveGatewayAdapters({
 getAdminToken,getDocument,getDocumentsByField,documentToPlain,getDriveToken,driveFetch,rootFolderName,fetchImpl=fetch
}){
 const projectId=env=>clean(env?.FIREBASE_PROJECT_ID);
 const base=env=>"https://firestore.googleapis.com/v1/projects/"+projectId(env)+"/databases/(default)/documents";
 const firestore=async(env,path,options={})=>{
  const token=await getAdminToken(env);
  const response=await fetchImpl(base(env)+path,{...options,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",...(options.headers||{})}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   const error=Object.assign(new Error(data?.error?.message||"Profile archive Firestore operation failed."),{status:response.status,code:"PROFILE_ARCHIVE_FIRESTORE_"+response.status});
   throw error;
  }
  return data;
 };
 const getRecord=async(env,collection,id)=>{
  const raw=await getDocument(env,collection+"/"+encodeURIComponent(id),await getAdminToken(env));
  if(!raw)return null;
  return {...(documentToPlain(raw)||{}),id:String(raw.name||"").split("/").pop(),_updateTime:raw.updateTime||null};
 };
 const createRecord=async(env,collection,id,data)=>{
  try{
   const result=await firestore(env,"/"+collection+"?documentId="+encodeURIComponent(id),{
    method:"POST",body:JSON.stringify({fields:fields(data)})
   });
   return {...(plain(result)||{}),_updateTime:result.updateTime||null};
  }catch(error){if(Number(error.status)===409)throw Object.assign(error,{code:"ALREADY_EXISTS"});throw error;}
 };
 const replaceRecord=async(env,collection,id,data,updateTime)=>{
  const suffix=updateTime?"?currentDocument.updateTime="+encodeURIComponent(updateTime):"";
  const result=await firestore(env,"/"+collection+"/"+encodeURIComponent(id)+suffix,{
   method:"PATCH",body:JSON.stringify({fields:fields(data)})
  });
  return {...(plain(result)||{}),_updateTime:result.updateTime||null};
 };
 const listDrivePage=async(env,token,folderId,pageToken=null,trashed=false)=>{
  const q="'"+String(folderId).replace(/'/g,"\\'")+"' in parents and trashed="+String(trashed);
  const params=new URLSearchParams({
   q,spaces:"drive",corpora:"allDrives",pageSize:"1000",supportsAllDrives:"true",includeItemsFromAllDrives:"true",
   fields:"nextPageToken,files(id,name,mimeType,parents,trashed,shared,createdTime,modifiedTime,webViewLink,description,appProperties,md5Checksum,size)"
  });
  if(pageToken)params.set("pageToken",pageToken);
  return driveFetch(env,token,"/drive/v3/files?"+params.toString());
 };
 const listAll=async(env,folderId)=>{
  const token=await getDriveToken(env),items=[];
  let pages=0;
  for(const trashed of [false,true]){
   let pageToken=null;
   do{
    const page=await listDrivePage(env,token,folderId,pageToken,trashed);
    items.push(...(page.files||[]));
    pageToken=page.nextPageToken||null;
    pages++;
    if(pages>10000)throw Object.assign(new Error("Drive folder listing exceeded the pagination safety limit."),{status:503,code:"DRIVE_LISTING_PAGE_LIMIT"});
   }while(pageToken);
  }
  return [...new Map(items.map(item=>[item.id,item])).values()];
 };
 const getFolder=async(env,id)=>{
  const token=await getDriveToken(env);
  return driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true&fields=id,name,mimeType,parents,trashed,appProperties,webViewLink");
 };
 const createFolder=async(env,body)=>{
  const token=await getDriveToken(env);
  const created=await driveFetch(env,token,"/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType,parents,appProperties",{
   method:"POST",body:JSON.stringify(body)
  });
  return created;
 };
 async function getOrCreateOpaqueAccessProfileId(env,sourceCollection,uid){
  // The institutional register document key is an authentication lookup key, not
  // an archive identity. Create a separate server-owned opaque mapping so a UID,
  // email, name or authority-role ID can never become the Drive folder key.
  const mappingId=sourceCollection+"_"+uid;
  let mapping=await getRecord(env,"accessProfileIdentities",mappingId);
  if(mapping){
   if(mapping.sourceCollection!==sourceCollection||mapping.sourceUid!==uid||
      !/^[A-Za-z0-9_-]{16,96}$/.test(clean(mapping.profileId))||
      clean(mapping.profileId)===uid||
      clean(mapping.profileId).toLowerCase()===clean(claimsEmailForMapping(env,mapping)).toLowerCase()){
    throw Object.assign(new Error("The stored access-profile identity mapping is invalid."),{status:409,code:"ACCESS_PROFILE_MAPPING_INVALID"});
   }
   return mapping.profileId;
  }
  const profileId=crypto.randomUUID().replace(/-/g,"");
  const value={sourceCollection,sourceUid:uid,profileId,createdAt:new Date().toISOString(),createdByGateway:true};
  try{
   await createRecord(env,"accessProfileIdentities",mappingId,value);
   return profileId;
  }catch(error){
   if(error.code!=="ALREADY_EXISTS")throw error;
   mapping=await getRecord(env,"accessProfileIdentities",mappingId);
   if(!mapping||mapping.sourceCollection!==sourceCollection||mapping.sourceUid!==uid||
      !/^[A-Za-z0-9_-]{16,96}$/.test(clean(mapping.profileId))||clean(mapping.profileId)===uid){
    throw Object.assign(new Error("A concurrent access-profile identity mapping could not be verified."),{status:409,code:"ACCESS_PROFILE_MAPPING_CONFLICT"});
   }
   return mapping.profileId;
  }
 }
 async function resolveAccessProfile(env,claims,session){
  const uid=clean(claims?.user_id||claims?.uid);
  if(!uid||!clean(session?.authorityRole))return null;
  const token=await getAdminToken(env);
  const [rawMember,rawEmployee]=await Promise.all([
   getDocument(env,"members/"+uid,token),
   getDocument(env,"employees/"+uid,token)
  ]);
  const candidates=[
   {source:"members",raw:rawMember,record:rawMember?documentToPlain(rawMember):null},
   {source:"employees",raw:rawEmployee,record:rawEmployee?documentToPlain(rawEmployee):null}
  ].filter(item=>item.record&&active(item.record)&&
    (!clean(item.record.uid||item.record.firebaseAuthUid||item.record.authUid)||
      clean(item.record.uid||item.record.firebaseAuthUid||item.record.authUid)===uid)&&
    roleValues(item.record).includes(norm(session.authorityRole)));
  if(candidates.length!==1)return null;
  const selected=candidates[0];
  const profileId=await getOrCreateOpaqueAccessProfileId(env,selected.source,uid);
  return {
   profileId,
   active:true,
   sourceCollection:selected.source,
   recordId:String(selected.raw?.name||"").split("/").pop(),
   displayName:"", // UI display names are cosmetic and never participate in storage identity.
   readableConfidentialityLevels:Array.isArray(selected.record.readableConfidentialityLevels)?selected.record.readableConfidentialityLevels:["L1"],
   designatedL3:selected.record.designatedL3===true,
   canReviewArchiveMigration:selected.record.canReviewArchiveMigration===true,
   identityReads:4 // authority session + member/employee register lookups + opaque mapping read.
  };
 }
 async function getArchiveRoot(env){
  const configured=clean(env.PROFILE_ARCHIVE_ROOT_ID);
  if(!configured)throw Object.assign(new Error("PROFILE_ARCHIVE_ROOT_ID must be configured; root folder discovery by name is prohibited."),{status:503,code:"PROFILE_ARCHIVE_ROOT_UNCONFIGURED"});
  const metadata=await getFolder(env,configured);
  if(metadata?.mimeType!=="application/vnd.google-apps.folder"||metadata?.trashed===true||
     !Array.isArray(metadata?.parents)||metadata.parents.length!==1||metadata.parents[0]!=="root"){
   throw Object.assign(new Error("The configured profile archive root must be a non-trashed direct child of My Drive."),{status:409,code:"PROFILE_ARCHIVE_ROOT_INVALID"});
  }
  return configured;
 }
 async function withProfileFolderLock(env,profileId,work){
  const lockId=profileId,owner=crypto.randomUUID(),now=Date.now();
  let record;
  try{
   record=await createRecord(env,"profileDriveFolderLocks",lockId,{owner,profileId,leaseExpiresAt:now+900000,createdAt:new Date(now).toISOString()});
  }catch(error){
   if(error.code!=="ALREADY_EXISTS")throw error;
   const existing=await getRecord(env,"profileDriveFolderLocks",lockId);
   if(!existing||Number(existing.leaseExpiresAt||0)>=now)throw Object.assign(new Error("A profile folder provisioning operation is already active."),{status:409,code:"PROFILE_FOLDER_LOCKED"});
   try{
    record=await replaceRecord(env,"profileDriveFolderLocks",lockId,{owner,profileId,leaseExpiresAt:now+60000,createdAt:new Date(now).toISOString()},existing._updateTime);
   }catch{throw Object.assign(new Error("The expired profile folder lock was acquired by another Gateway request."),{status:409,code:"PROFILE_FOLDER_LOCKED"});}
  }
  try{return await work();}
  finally{
   const current=await getRecord(env,"profileDriveFolderLocks",lockId).catch(()=>null);
   if(current?.owner===owner){
    const suffix=current._updateTime?"?currentDocument.updateTime="+encodeURIComponent(current._updateTime):"";
    await firestore(env,"/profileDriveFolderLocks/"+encodeURIComponent(lockId)+suffix,{method:"DELETE"}).catch(()=>{});
   }
  }
 }
 async function getProfileFolderMapping(env,profileId){return getRecord(env,"profileDriveFolders",profileId);}
 async function saveProfileFolderMapping(env,profileId,record){
  const payload={...record,updatedAt:new Date().toISOString(),mappingOwner:"GATEWAY"};
  try{return await createRecord(env,"profileDriveFolders",profileId,payload);}
  catch(error){
   if(error.code!=="ALREADY_EXISTS")throw error;
   const existing=await getProfileFolderMapping(env,profileId);
   if(clean(existing?.driveFolderId)!==clean(record.driveFolderId))throw Object.assign(new Error("A different Drive folder is already mapped to this profile ID."),{status:409,code:"PROFILE_FOLDER_MAPPING_CONFLICT"});
   return existing;
  }
 }
 async function findByAppProperty(env,parentId,key,value){
  const token=await getDriveToken(env);
  const escaped=String(value).replace(/'/g,"\\'");
  const q="'"+String(parentId).replace(/'/g,"\\'")+"' in parents and mimeType='application/vnd.google-apps.folder' and appProperties has { key='"+key+"' and value='"+escaped+"' }";
  const listed=await driveFetch(env,token,"/drive/v3/files?q="+encodeURIComponent(q)+"&spaces=drive&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name,mimeType,parents,trashed,appProperties)");
  if((listed.files||[]).length>1)throw Object.assign(new Error("More than one folder is registered for the same opaque profile key."),{status:409,code:"PROFILE_FOLDER_DUPLICATE"});
  return listed.files?.[0]||null;
 }
 async function getProfileDocumentRecord(env,documentId){
  const record=await getRecord(env,"profileDocumentMetadata",documentId);
  if(!record)return null;
  return record;
 }
 async function queryProfileDocumentMetadata(env,request){
  const token=await getAdminToken(env);
  const filters=request.filters||{},fieldFilters=[
   {field:{fieldPath:"profileId"},op:"EQUAL",value:{stringValue:request.profileId}},
   {field:{fieldPath:"bucketFolderId"},op:"EQUAL",value:{stringValue:request.driveFolderId}},
   {field:{fieldPath:"confidentialityLevel"},op:"IN",value:{arrayValue:{values:request.allowedConfidentialityLevels.map(level=>({stringValue:level}))}}}
  ];
  const addEqual=(field,value)=>{if(clean(value))fieldFilters.push({field:{fieldPath:field},op:"EQUAL",value:{stringValue:String(value)}});};
  addEqual("documentType",filters.documentType);
  addEqual("status",filters.status);
  addEqual("office",filters.office);
  addEqual("recordOrigin",filters.environment);
  addEqual("referenceNumber",filters.referenceNumber);
  if(filters.fromDate)fieldFilters.push({field:{fieldPath:"documentDate"},op:"GREATER_THAN_OR_EQUAL",value:{stringValue:filters.fromDate}});
  if(filters.toDate)fieldFilters.push({field:{fieldPath:"documentDate"},op:"LESS_THAN_OR_EQUAL",value:{stringValue:filters.toDate}});
  if(filters.title){
   fieldFilters.push({field:{fieldPath:"title"},op:"GREATER_THAN_OR_EQUAL",value:{stringValue:filters.title}});
   fieldFilters.push({field:{fieldPath:"title"},op:"LESS_THAN",value:{stringValue:filters.title+"\uf8ff"}});
  }
  const filter=fieldFilters.length===1?{fieldFilter:fieldFilters[0]}:{compositeFilter:{op:"AND",filters:fieldFilters.map(fieldFilter=>({fieldFilter}))}};
  const structuredQuery={
   from:[{collectionId:"profileDocumentMetadata"}],
   where:filter,
   orderBy:[{field:{fieldPath:"__name__"},direction:"ASCENDING"}],
   limit:Math.min(21,Math.max(1,Number(request.pageSize)||21))
  };
  if(request.cursor){
   structuredQuery.startAfter={values:[{referenceValue:"projects/"+projectId(env)+"/databases/(default)/documents/profileDocumentMetadata/"+request.cursor}]};
  }
  const response=await fetchImpl(base(env)+":runQuery",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({structuredQuery})});
  const rows=await response.json().catch(()=>[]);
  if(!response.ok)throw Object.assign(new Error("Profile metadata search failed."),{status:response.status,code:"PROFILE_SEARCH_QUERY_FAILED"});
  const items=(Array.isArray(rows)?rows:[]).filter(row=>row.document).map(row=>({...plain(row.document),id:String(row.document.name||"").split("/").pop()}));
  return {items,readCount:items.length,nextCursor:items.length>request.pageSize?items[request.pageSize-1]?.id||null:null};
 }
 async function writeProfileAudit(env,collection,principal,action,details){
  const id=crypto.randomUUID();
  await createRecord(env,collection,id,{
   id,profileId:principal.profileId,action,details:details||{},
   authorityRole:principal.session?.authorityRole||null,
   recordedAt:new Date().toISOString(),
   recordedByGateway:true
  });
 }
 async function listProfileJarBreakCandidates(env,principal){
  const mapping=await getProfileFolderMapping(env,principal.profileId);
  if(!mapping?.driveFolderId)return [];
  const bucketId=mapping.driveFolderId;
  const results=[];
  const walk=async(folderId,depth,path,parentFolderId,ancestors)=>{
   if(ancestors.has(folderId))throw Object.assign(new Error("Drive folder cycle detected in profile archive metadata."),{status:409,code:"PROFILE_ARCHIVE_FOLDER_CYCLE"});
   const nextAncestors=new Set(ancestors);nextAncestors.add(folderId);
   const children=await listAll(env,folderId);
   const destinationChildren=parentFolderId?await listAll(env,parentFolderId):[];
   const folders=children.filter(item=>item.mimeType==="application/vnd.google-apps.folder");
   const files=children.filter(item=>item.mimeType!=="application/vnd.google-apps.folder");
   if(folderId!==bucketId){
    const folderMetadata=await getFolder(env,folderId);
    results.push({
     id:folderId,name:clean(folderMetadata.name),profileId:principal.profileId,bucketFolderId:bucketId,parentFolderId,
     folderPath:path,folderDepth:depth,
     children:children.map(item=>{
      let metadata={};try{metadata=JSON.parse(String(item.description||"{}"));}catch{}
      return {id:item.id,driveFileId:item.id,name:item.name,type:item.mimeType==="application/vnd.google-apps.folder"?"folder":"document",
       driveLink:item.webViewLink||"https://drive.google.com/file/d/"+item.id+"/view",
       recordLink:metadata.recordLink||metadata.firestoreRecordLink||"",
       sha256:metadata.sha256||metadata.stampedSha256||"",
       shared:item.shared===true,trashed:item.trashed===true,
       signed:metadata.signed===true||String(metadata.status||"").toLowerCase()==="signed",
       authorised:metadata.authorised===true||metadata.authorized===true,
       archived:metadata.archived===true,recordOrigin:metadata.recordOrigin||metadata.environment||"",
       documentId:metadata.documentId||"",profileId:metadata.profileId||principal.profileId};
     }),
     destinationChildren:destinationChildren.map(item=>({id:item.id,name:item.name}))
    });
   }
   for(const child of folders)await walk(child.id,depth+1,path+"/"+child.name,folderId,nextAncestors);
  };
  await walk(bucketId,1,"",null,new Set());
  return results.sort((a,b)=>b.folderDepth-a.folderDepth);
 }
 async function listProfileArchiveMigrationMetadata(env,principal){
  const rows=await listProfileJarBreakCandidates(env,principal);
  return rows.flatMap(jar=>jar.children);
 }
 async function getDriveItemLinkAndHash(env,id){
  const token=await getDriveToken(env);
  const metadata=await driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true&fields=id,name,parents,trashed,shared,webViewLink,description");
  let description={};try{description=JSON.parse(String(metadata.description||"{}"));}catch{}
  const hash=clean(description.sha256||description.stampedSha256||description.fileSha256).toLowerCase();
  return {id:metadata.id,driveLink:metadata.webViewLink||"https://drive.google.com/file/d/"+metadata.id+"/view",
   recordLink:clean(description.recordLink||description.firestoreRecordLink),
   sha256:hash,profileId:clean(description.profileId),bucketFolderId:clean(description.bucketFolderId)};
 }
 return {
  resolveAccessProfile,
  withProfileFolderLock,
  getProfileFolderMapping,
  saveProfileFolderMapping,
  getDriveFolderMetadata:getFolder,
  getDriveFolderDepth:async(env,id)=>{
   let depth=0,current=await getFolder(env,id),seen=new Set();
   while(current){
    if(seen.has(current.id))throw Object.assign(new Error("Drive parent cycle detected."),{status:409,code:"DRIVE_PARENT_CYCLE"});
    seen.add(current.id);depth++;
    const parent=current.parents?.[0];
    if(!parent||parent==="root")break;
    current=await getFolder(env,parent);
    if(depth>1000)throw Object.assign(new Error("Drive folder hierarchy exceeds the inspection limit."),{status:409,code:"DRIVE_DEPTH_INSPECTION_LIMIT"});
   }
   return depth;
  },
  restoreDriveFolder:async(env,id)=>{
   const token=await getDriveToken(env);
   return driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true",{method:"PATCH",body:JSON.stringify({trashed:false})});
  },
  findProfileFolderByOpaqueProperty:async(env,rootId,profileId)=>findByAppProperty(env,rootId,"irpaProfileId",profileId),
  createProfileDriveFolder:createFolder,
  findProfileJarByOpaqueProperty:async(env,bucketId,profileId,jarKey)=>findByAppProperty(env,bucketId,"irpaJarKey",jarKey),
  createProfileJar:createFolder,
  writeProfileArchiveAudit:(env,principal,action,details)=>writeProfileAudit(env,"profileArchiveAudit",principal,action,details),
  writeProfileDocumentReadAudit:(env,principal,details)=>writeProfileAudit(env,"profileDocumentReadAudit",principal,details.action,details),
  queryProfileDocumentMetadata,
  listProfileArchiveMigrationMetadata,
  listProfileJarBreakCandidates,
  listDriveFolderChildrenFullyPaged:async(env,folderId,options={})=>{
   const token=await getDriveToken(env);
   const page=await listDrivePage(env,token,folderId,options.pageToken||null,options.trashed===true);
   return {items:page.files||[],nextPageToken:page.nextPageToken||null,complete:true};
  },
  getDriveFolderProfileContext:async(env,folderId)=>{
   // Folder ownership is derived from the Gateway-created folder app properties,
   // never the folder's display name.
   let current=await getFolder(env,folderId),profileId=clean(current.appProperties?.irpaProfileId),bucketFolderId="";
   const seen=new Set();
   while(current){
    if(seen.has(current.id))throw Object.assign(new Error("Drive folder parent cycle detected."),{status:409,code:"DRIVE_PARENT_CYCLE"});
    seen.add(current.id);
    if(current.appProperties?.irpaArchiveSchema==="profile-bucket-v2"){bucketFolderId=current.id;profileId=profileId||clean(current.appProperties?.irpaProfileId);break;}
    const parent=current.parents?.[0];
    if(!parent||parent==="root")break;
    current=await getFolder(env,parent);
   }
   return {profileId,bucketFolderId};
  },
  getDriveItemLinkAndHash,
  moveDriveItemWithinProfile:async(env,{fileId,fromFolderId,toFolderId})=>{
   const token=await getDriveToken(env);
   const metadata=await driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&fields=id,parents");
   const parents=Array.isArray(metadata.parents)?metadata.parents:[];
   if(!parents.includes(fromFolderId))throw Object.assign(new Error("The source folder no longer contains this item."),{status:409,code:"JAR_LIFT_SOURCE_CHANGED"});
   return driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(fileId)+"?supportsAllDrives=true&addParents="+encodeURIComponent(toFolderId)+"&removeParents="+encodeURIComponent(fromFolderId),{method:"PATCH",body:"{}"});
  },
  removeDriveFolder:async(env,id)=>{
   const token=await getDriveToken(env);
   return driveFetch(env,token,"/drive/v3/files/"+encodeURIComponent(id)+"?supportsAllDrives=true",{method:"DELETE"});
  },
  reserveProfileDocumentId:async(env,{documentId,profileId,bucketFolderId,documentType,confidentialityLevel,recordOrigin})=>{
   try{
    await createRecord(env,"profileDocumentMetadata",documentId,{
     documentId,profileId,bucketFolderId,documentType,status:"draft",
     confidentialityLevel,...(recordOrigin?{recordOrigin}:{}),
     recordLink:"firestore://profileDocumentMetadata/"+documentId,
     createdAt:new Date().toISOString(),createdByGateway:true
    });
    return {created:true,documentId};
   }catch(error){if(error.code==="ALREADY_EXISTS")return {created:false,documentId};throw error;}
  }
 };
}
