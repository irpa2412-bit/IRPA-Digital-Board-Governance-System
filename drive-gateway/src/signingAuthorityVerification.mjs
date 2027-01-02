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
    // Match an Employee Register record by explicit Firebase UID linkage when
    // the record's primary uid is a permanent PCU institutional identifier.
    // Do not use email or display name as an identity substitute.
    for(const field of ["authUid","userUid","firebaseUid"]){
      for(const row of await getRows("employees",field,uid)){
        const employee=firestoreDocumentToPlain(row)||{};
        if(String(employee[field]||"").trim()===uid)add(row,"employees",uid,false);
      }
    }
    const originalEmail=String(user.email||"");
    const normalizedEmail=originalEmail.trim().toLowerCase();
    const emailValues=[...new Set([normalizedEmail,originalEmail].filter(Boolean))];
    for(const collectionName of ["members","employees"]){
      for(const email of emailValues){
        for(const row of await getRows(collectionName,"email",email))add(row,collectionName,uid,true);
      }
    }
    // The permanent ED system-owner identity is linked directly to the authenticated
    // Firebase account; it must not depend on a separate Administrator profile.
    if(input===normalizeGatewayAuthority("Executive Director")){
      // Administrator UID fields are a bridge through an Administrator profile,
      // not a substitute for a direct Firebase UID link. Only use that bridge
      // when the corresponding Administrator profile is active.
      const adminDocument=await getFirestoreDocument(env,"adminProfiles/"+uid,adminToken);
      const administrator=adminDocument?firestoreDocumentToPlain(adminDocument):null;
      if(administrator?.active===true){
        for(const field of ["administratorUid","adminUid","linkedAdministratorUid"]){
          for(const row of await getRows("employees",field,uid)){
            const employee=firestoreDocumentToPlain(row)||{};
            if(String(employee[field]||"").trim()===uid)add(row,"employees",uid,false);
          }
        }
      }
    }
    const currentAppointmentMatches=record=>{
      const rows=Array.isArray(record?.appointments)?record.appointments:[];
      const current=record?.currentAppointment&&typeof record.currentAppointment==="object"
        ?record.currentAppointment
        :rows.find(item=>item?.current===true)||rows.find(item=>item?.current!==false)||null;
      if(!current)return gatewayAuthorityCandidates(record).includes(input)||
        normalizeGatewayAuthority(record?.institutionalDesignation)===input;
      const title=current.title||current.position||current.designation||current.institutionalDesignation||"";
      const start=current.effectiveFrom||current.startDate||record.appointmentStartDate||record.startDate;
      const end=current.effectiveTo||current.endDate||record.appointmentEndDate||record.endDate;
      const startAt=start?Date.parse(String(start)):null,endAt=end?Date.parse(String(end)):null,now=Date.now();
      return normalizeGatewayAuthority(title)===input&&current.current!==false&&
        (startAt===null||Number.isFinite(startAt)&&startAt<=now)&&
        (endAt===null||Number.isFinite(endAt)&&endAt>=now);
    };
    const isAuthoritativeEdLink=record=>[record?.uid,record?.authUid,record?.userUid,record?.firebaseUid,record?.administratorUid,record?.adminUid,record?.linkedAdministratorUid]
      .some(value=>String(value||"").trim()===uid);
    let permanentEdPosition=null,edOfficeHolder=null;
    if(input===normalizeGatewayAuthority("Executive Director")){
      const rawPosition=await getFirestoreDocument(env,"pcuTenants/irpa/jobDescriptions/jd-executive-director",adminToken);
      const position=rawPosition?firestoreDocumentToPlain(rawPosition)||{}:null;
      const positionUid=String(position?.positionUid||"").trim();
      const positionIsOwner=position?.positionId==="executive-director"&&
        position?.positionIdentityKey==="PCU_POSITION_UID"&&position?.uidLifecycle==="PERMANENT"&&
        position?.identityPurpose==="ORGANISATION_SYSTEM_OWNER"&&
        position?.ownerIdentityDesignation==="EXECUTIVE_DIRECTOR"&&Boolean(positionUid);
      if(!positionIsOwner)throw Object.assign(new Error("The permanent Executive Director PCU system-owner identity is missing or invalid. Reconcile the canonical Executive Director position configuration; no substitute authority will be selected."),{status:503,code:"ED_SYSTEM_OWNER_CONFIGURATION_REQUIRED"});
      permanentEdPosition={...position,positionUid};
      const linked=[];
      for(const record of records){
        if(record.sourceCollection!=="employees"||!isAuthoritativeEdLink(record)||!isCurrentSigningAuthorityRecord(record,uid))continue;
        const appointment=record.currentAppointment&&typeof record.currentAppointment==="object"
          ?record.currentAppointment
          :Array.isArray(record.appointments)?record.appointments.find(item=>item?.current===true)||null:null;
        if(!appointment||appointment.current!==true)continue;
        const title=appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||"";
        const appointmentPositionUid=String(appointment.positionUid||"").trim();
        if(normalizeGatewayAuthority(title)!==normalizeGatewayAuthority("Executive Director")||appointmentPositionUid!==positionUid)continue;
        if(!currentAppointmentMatches({...record,currentAppointment:appointment||record.currentAppointment}))continue;
        linked.push(record);
      }
      const uniqueLinked=[...new Map(linked.map(record=>[record.id,record])).values()];
      if(uniqueLinked.length>1)throw Object.assign(new Error("More than one active Employee Register identity is linked to the permanent Executive Director system-owner position. Reconcile the duplicate identity records."),{status:409,code:"ED_SYSTEM_OWNER_IDENTITY_AMBIGUOUS"});
      edOfficeHolder=uniqueLinked[0]||null;
    }
    const hasEligibleRequestedAuthority=()=>records.some(record=>
      isCurrentSigningAuthorityRecord(record,uid)&&currentAppointmentMatches(record)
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

    let delegationContext=null;
    if(!hasEligibleRequestedAuthority()&&input===normalizeGatewayAuthority("Executive Director")){
      const actorRecord=records.find(record=>record.sourceCollection==="employees"&&String(record.uid||"")===uid&&isCurrentSigningAuthorityRecord(record,uid));
      if(actorRecord){
        const grantRows=await getRows("approverDelegations","employeeUid",uid);
        const now=Date.now();
        const dateValue=value=>{
          if(!value)return null;
          if(typeof value==="object"&&Number.isFinite(Number(value.seconds)))return Number(value.seconds)*1000;
          const parsed=Date.parse(String(value));
          return Number.isFinite(parsed)?parsed:null;
        };
        const validGrants=grantRows.map(raw=>({
          id:String(raw?.name||"").split("/").pop(),
          ...(firestoreDocumentToPlain(raw)||{})
        })).filter(grant=>{
          const status=String(grant.status||"").toUpperCase();
          const portal=String(grant.portal||"BOTH").toUpperCase();
          const types=Array.isArray(grant.docTypes)?grant.docTypes.map(value=>String(value).toUpperCase()):["*"];
          const start=dateValue(grant.effectiveFrom);
          const end=dateValue(grant.effectiveTo);
          return String(grant.employeeUid||"")===uid&&
            String(grant.grantType||"APPROVER").toUpperCase()==="APPROVER"&&
            ["ACTIVE","APPROVED"].includes(status)&&
            grant.revoked!==true&&!grant.revokedAt&&!grant.endedAt&&!grant.revokedByUid&&
            ["DOCUMENTS","BOTH","SIGNATURE"].includes(portal)&&
            types.length>0&&
            start!==null&&start<=now&&(end===null||end>=now)&&Boolean(String(grant.edUid||"").trim());
        });
        const candidates=[];
        for(const grant of validGrants){
          const edUid=String(grant.edUid||"").trim();
          const edRows=await getRows("employees","uid",edUid);
          const raw=edRows.length===1?edRows[0]:edRows.length===0?await getFirestoreDocument(env,"employees/"+edUid,adminToken):null;
          if(!raw?.fields)continue;
          add(raw,"employees",edUid,false);
          const officeRecord=records.find(record=>record.sourceCollection==="employees"&&record.id===String(raw.name||"").split("/").pop());
          const hasExplicitOfficeAccountLink=[officeRecord?.authUid,officeRecord?.userUid,officeRecord?.firebaseUid,officeRecord?.administratorUid,officeRecord?.adminUid,officeRecord?.linkedAdministratorUid].some(value=>String(value||"").trim());
          if(!officeRecord||!hasExplicitOfficeAccountLink||!isCurrentSigningAuthorityRecord(officeRecord,edUid)||!currentAppointmentMatches(officeRecord))continue;
          const appointment=officeRecord.currentAppointment&&typeof officeRecord.currentAppointment==="object"
            ?officeRecord.currentAppointment
            :Array.isArray(officeRecord.appointments)
              ?officeRecord.appointments.find(item=>item?.current===true)||null:null;
          if(!appointment||appointment.current!==true||String(appointment.positionUid||"").trim()!==String(permanentEdPosition.positionUid||"").trim())continue;
          const title=appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||"";
          const start=dateValue(appointment.effectiveFrom||appointment.startDate||officeRecord.appointmentStartDate||officeRecord.startDate);
          const end=dateValue(appointment.effectiveTo||appointment.endDate||officeRecord.appointmentEndDate||officeRecord.endDate);
          if(normalizeGatewayAuthority(title)!==input||(start!==null&&start>now)||(end!==null&&end<now))continue;
          candidates.push({grant,officeRecord,actorRecord});
        }
        if(candidates.length===1)delegationContext=candidates[0];
        else if(candidates.length>1)throw Object.assign(new Error("More than one active delegation resolves to the selected office; attribution is ambiguous."),{status:409,code:"OFFICE_DELEGATION_AMBIGUOUS"});
      }
    }

    if(input===normalizeGatewayAuthority("Executive Director")&&!edOfficeHolder&&!delegationContext){
      throw Object.assign(new Error("The authenticated account is not the verified ED office-holder and no valid scoped ED delegation exists. Reconcile the permanent ED identity link; the system will not substitute another officer."),{status:403,code:"ED_SYSTEM_OWNER_IDENTITY_UNLINKED"});
    }
    const uniqueRecords=[...new Map(records.map(record=>[record.sourceCollection+":"+record.id,record])).values()];
    const candidates=record=>gatewayAuthorityCandidates(record);
    const active=record=>isCurrentSigningAuthorityRecord(record,uid);
    const match=edOfficeHolder||delegationContext?.officeRecord||uniqueRecords.find(record=>active(record)&&currentAppointmentMatches(record));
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
    const delegated=Boolean(delegationContext&&delegationContext.officeRecord.id===match.id);
    const authorityRole=String(resolveGatewayAuthorityLabel(match,input)||match.role||match.boardPosition||match.designation||match.jobTitle||match.position||match.title||manualAuthorityIdentification).trim();
    const appointment=match.currentAppointment&&typeof match.currentAppointment==="object"?match.currentAppointment:Array.isArray(match.appointments)?match.appointments.find(item=>item?.current===true)||match.appointments.find(item=>item?.current!==false)||match:match;
    const authorityAppointmentTitle=String(appointment.title||appointment.position||appointment.designation||appointment.institutionalDesignation||match.jobTitle||match.position||match.title||authorityRole).trim();
    const authorityDisplayName=String(match.displayName||match.fullName||match.name||[match.firstName,match.middleName,match.lastName].filter(Boolean).join(" ")||"").trim();
    const capacity=delegated?"delegate":"holder";
    const accessRecord=delegated?delegationContext.actorRecord:match;
    return{
      verified:true,
      current:true,
      authorityRole,
      authorityDepartment:String(match.department||"").trim(),
      authorityUnit:String(match.unit||match.unitName||"").trim(),
      authoritySourceCollection:match.sourceCollection,
      authoritySourceRecordId:match.id,
      authorityDisplayName,
      authorityAppointmentTitle,
      authorityCapacity:capacity,
      authoritySystemOwner:edOfficeHolder===match,
      authorityPositionUid:edOfficeHolder===match?permanentEdPosition.positionUid:String(match.positionUid||match.currentAppointment?.positionUid||"")||null,
      authorityDelegationVerified:delegated,
      authorityDelegationId:delegated?String(delegationContext.grant.id||""):null,
      authorityDelegationScope:delegated?{portal:delegationContext.grant.portal||"BOTH",docTypes:Array.isArray(delegationContext.grant.docTypes)?delegationContext.grant.docTypes:["*"],effectiveFrom:delegationContext.grant.effectiveFrom||null,effectiveTo:delegationContext.grant.effectiveTo||null}:null,
      authorityActorSourceRecordId:delegated?delegationContext.actorRecord.id:match.id,
      readableConfidentialityLevels:Array.isArray(accessRecord.readableConfidentialityLevels)?accessRecord.readableConfidentialityLevels:["L1"],
      designatedL3:accessRecord.designatedL3===true,
      verificationMethod:delegated?"Active scoped office delegation":edOfficeHolder?"Permanent PCU Executive Director system-owner identity":linkedToAdministrator?"Active Administrator-to-Employee Register Link":"Authenticated Gateway Member/Employee Register Match"
    };
  };
}
