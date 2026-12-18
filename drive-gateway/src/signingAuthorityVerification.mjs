import { normalizeGatewayAuthority, gatewayAuthorityCandidates, resolveGatewayAuthorityLabel } from "./signatureAuthority.mjs";
import { isCurrentSigningAuthorityRecord } from "./signingAuthorityPolicy.mjs";

export function createGatewaySigningAuthorityVerifier({
  getFirestoreAdminAccessToken,
  getFirestoreDocument,
  getFirestoreDocumentsByField,
  firestoreDocumentToPlain,
  logger=console
}){
  return async function verifyGatewaySigningAuthority(env,user,manualAuthorityIdentification){
    const input=normalizeGatewayAuthority(manualAuthorityIdentification);
    if(!input||!user?.uid||!user?.token)throw Object.assign(new Error("Authenticated signing authority is required."),{status:403});
    const uid=String(user.uid);
    const adminToken=await getFirestoreAdminAccessToken(env);
    const records=[];
    const add=(document,sourceCollection,fallbackId,matchedByEmail=false)=>{
      if(!document?.fields)return;
      const record=firestoreDocumentToPlain(document)||{};
      const id=String(document.name||"").split("/").pop()||fallbackId||uid;
      const existing=records.find(item=>item.sourceCollection===sourceCollection&&item.id===id);
      if(existing){if(!matchedByEmail)existing.matchedByEmail=false;return;}
      records.push({id,...record,sourceCollection,matchedByEmail});
    };
    const readById=async collectionName=>{
      try{add(await getFirestoreDocument(env,collectionName+"/"+uid,adminToken),collectionName,uid);}
      catch(error){logger?.error?.("Signing authority register lookup failed",{collection:collectionName,code:String(error?.code||error?.status||"UNKNOWN")});throw error;}
    };
    await readById("members");
    await readById("employees");
    const getRows=async(collectionName,field,value)=>{
      try{return await getFirestoreDocumentsByField(env,collectionName,field,value,adminToken,10);}
      catch(error){logger?.error?.("Signing authority register lookup failed",{collection:collectionName,code:String(error?.code||error?.status||"UNKNOWN")});throw error;}
    };
    for(const collectionName of ["members","employees"]){
      for(const row of await getRows(collectionName,"uid",uid))add(row,collectionName,uid,false);
    }
    const originalEmail=String(user.email||"");
    const normalizedEmail=originalEmail.trim().toLowerCase();
    const emailValues=[...new Set([normalizedEmail,originalEmail].filter(Boolean))];
    for(const collectionName of ["members","employees"]){
      for(const email of emailValues){
        for(const row of await getRows(collectionName,"email",email))add(row,collectionName,uid,true);
      }
    }
    const hasEligibleRequestedAuthority=()=>records.some(record=>
      isCurrentSigningAuthorityRecord(record,uid)&&gatewayAuthorityCandidates(record).includes(input)
    );

    // Some ED identities are represented by an active Administrator profile
    // linked to a separate Employee Register record. Resolve that explicit link
    // only when the normal UID/email lookup did not find the requested authority.
    // The Administrator profile is a lookup bridge, never proof of ED authority:
    // the linked Employee record must itself be active and explicitly carry ED.
    if(!hasEligibleRequestedAuthority()){
      const adminDocument=await getFirestoreDocument(env,"adminProfiles/"+uid,adminToken);
      const administrator=adminDocument?firestoreDocumentToPlain(adminDocument):null;
      if(administrator?.active===true){
        for(const field of ["administratorUid","adminUid","linkedAdministratorUid"]){
          for(const row of await getRows("employees",field,uid))add(row,"employees",uid,false);
          if(hasEligibleRequestedAuthority())break;
        }
      }
    }

    const uniqueRecords=[...new Map(records.map(record=>[record.sourceCollection+":"+record.id,record])).values()];
    const candidates=record=>gatewayAuthorityCandidates(record);
    const active=record=>isCurrentSigningAuthorityRecord(record,uid);
    const match=uniqueRecords.find(record=>active(record)&&candidates(record).includes(input));
    if(!match){
      const inactive=uniqueRecords.find(record=>!active(record));
      const activeRecord=uniqueRecords.find(record=>active(record));
      let reason,detailRecord;
      if(!uniqueRecords.length){reason="no register record found for this account";detailRecord=null;}
      else if(!activeRecord&&inactive){reason="record found but status is inactive";detailRecord=inactive;}
      else{reason="record found but role does not match";detailRecord=activeRecord||inactive;}
      const roleFields=detailRecord?["role","boardPosition","designation","jobTitle","position","title","authorityRole","unit","unitName","roles","assignedRoles","selectedRoles","roleAssignments"].filter(field=>Object.prototype.hasOwnProperty.call(detailRecord,field)).join(", "):"none";
      throw Object.assign(new Error("SYSTEM VERIFICATION FAILED: "+reason+" (collection: "+(detailRecord?.sourceCollection||"members/employees")+"; record ID: "+(detailRecord?.id||"none")+"; role fields present: "+(roleFields||"none") + ")."),{status:403});
    }
    const linkedToAdministrator=match.sourceCollection==="employees"&&[match.administratorUid,match.adminUid,match.linkedAdministratorUid].some(value=>String(value||"")===uid);
    return{
      verified:true,
      authorityRole:String(resolveGatewayAuthorityLabel(match,input)||match.role||match.boardPosition||match.designation||match.jobTitle||match.position||match.title||manualAuthorityIdentification).trim(),
      authorityDepartment:String(match.department||"").trim(),
      authorityUnit:String(match.unit||match.unitName||"").trim(),
      authoritySourceCollection:match.sourceCollection,
      authoritySourceRecordId:match.id,
      verificationMethod:linkedToAdministrator?"Active Administrator-to-Employee Register Link":"Authenticated Gateway Member/Employee Register Match"
    };
  };
}
