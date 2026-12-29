const clean=value=>String(value??"").trim();
const fail=(status,code,message)=>{throw Object.assign(new Error(message),{status,code});};

export const OFFICE_DOCUMENT_ATTRIBUTION_FLAG="SIGNATURE_OFFICE_OWNERSHIP_V1_ENABLED";
const PROFILE_ID=/^[A-Za-z0-9_-]{16,96}$/;

export function officeDocumentAttributionEnabled(env={}) {
  return env?.[OFFICE_DOCUMENT_ATTRIBUTION_FLAG]==="true";
}

export const OFFICE_DOCUMENT_UPLOAD_FLAG="SIGNATURE_OFFICE_DOCUMENT_UPLOAD_ENABLED";

export function officeDocumentUploadEnabled(env={}) {
  return env?.[OFFICE_DOCUMENT_UPLOAD_FLAG]==="true";
}

/** Stable mapping identity: appointment record, never the authenticated account. */
export function officeProfileMappingKey(sourceCollection,sourceRecordId) {
  const collection=clean(sourceCollection),recordId=clean(sourceRecordId);
  if(!["members","employees"].includes(collection)||!recordId) {
    fail(409,"OFFICE_APPOINTMENT_ID_REQUIRED","A verified Member or Employee Register appointment is required.");
  }
  return collection+"_"+recordId;
}

/**
 * Reuses the D52 opaque profile identity mapping, keyed by the selected
 * appointment record. A login UID is deliberately not an input to this key.
 */
export async function resolveOfficeProfileId({
  sourceCollection,sourceRecordId,getMapping,createMapping,generateProfileId=()=>crypto.randomUUID().replace(/-/g,"")
}) {
  if(typeof getMapping!=="function"||typeof createMapping!=="function") {
    fail(503,"OFFICE_PROFILE_MAPPING_UNAVAILABLE","The Gateway office-profile mapping store is unavailable.");
  }
  const mappingKey=officeProfileMappingKey(sourceCollection,sourceRecordId);
  const validate=mapping=>{
    const profileId=clean(mapping?.profileId);
    if(!PROFILE_ID.test(profileId)||profileId===clean(sourceRecordId)) {
      fail(409,"OFFICE_PROFILE_MAPPING_INVALID","The appointment profile mapping is invalid.");
    }
    const mappedRecordId=clean(mapping?.sourceRecordId||mapping?.sourceUid);
    if(mapping?.sourceCollection!==sourceCollection||mappedRecordId!==sourceRecordId) {
      fail(409,"OFFICE_PROFILE_MAPPING_COLLISION","The appointment profile mapping does not match its source record.");
    }
    return profileId;
  };
  const existing=await getMapping(mappingKey);
  if(existing)return validate(existing);
  const profileId=clean(generateProfileId());
  if(!PROFILE_ID.test(profileId)||profileId===clean(sourceRecordId)) {
    fail(500,"OFFICE_PROFILE_ID_GENERATION_FAILED","A valid opaque office-profile ID could not be generated.");
  }
  const candidate={sourceCollection,sourceRecordId,profileId};
  try {
    await createMapping(mappingKey,candidate);
    return profileId;
  } catch(error) {
    if(error?.code!=="ALREADY_EXISTS")throw error;
    const concurrent=await getMapping(mappingKey);
    return validate(concurrent);
  }
}

/** Keeps the login principal for audit while attributing ownership to the office. */
export function resolveDocumentOfficeAttribution({
  enabled=false,authenticatedUid,selectedAuthority,authorityVerification,officeProfileId
}) {
  const actor=clean(authenticatedUid);
  if(!actor)fail(401,"SIGNATURE_ACTOR_REQUIRED","An authenticated signing actor is required.");
  if(enabled!==true)return {ownerUid:actor,ownerProfileId:null};
  const authority=authorityVerification||{};
  if(authority.verified!==true)fail(403,"OFFICE_AUTHORITY_NOT_VERIFIED","A Gateway-verified office authority is required.");
  if(authority.current!==true)fail(403,"OFFICE_AUTHORITY_NOT_CURRENT","The selected office appointment is not current.");
  const capacity=clean(authority.authorityCapacity||"holder");
  if(!["holder","delegate","alternate"].includes(capacity))fail(403,"OFFICE_AUTHORITY_CAPACITY_INVALID","The authority capacity is not supported.");
  if(capacity==="delegate"&&(authority.authorityDelegationVerified!==true||!clean(authority.authorityDelegationId)))fail(403,"OFFICE_DELEGATION_NOT_VERIFIED","A current, scoped and unrevoked office delegation is required.");
  if(capacity==="alternate"&&(authority.authoritySuccessionVerified!==true||!clean(authority.authoritySuccessionReference)))fail(403,"OFFICE_SUCCESSION_NOT_VERIFIED","A verified office succession reference is required.");
  const authorityKey=value=>clean(value).toLowerCase().replace(/\(office\)/gi,"").replace(/\boffice\b/gi,"").replace(/[^a-z0-9]/g,"");
  if(authorityKey(authority.authorityRole)!==authorityKey(selectedAuthority))fail(403,"OFFICE_AUTHORITY_MISMATCH","The verified authority does not match the selected office.");
  const sourceCollection=clean(authority.authoritySourceCollection||authority.sourceCollection);
  const sourceRecordId=clean(authority.authoritySourceRecordId||authority.sourceRecordId);
  officeProfileMappingKey(sourceCollection,sourceRecordId);
  const profileId=clean(officeProfileId);
  if(!PROFILE_ID.test(profileId)||profileId===actor)fail(409,"OFFICE_PROFILE_ID_INVALID","A stable opaque office-profile ID is required.");
  const ownerName=clean(authority.authorityDisplayName||authority.displayName);
  const ownerTitle=clean(authority.authorityAppointmentTitle||authority.appointmentTitle||authority.authorityRole);
  if(!ownerName||!ownerTitle)fail(409,"OFFICE_AUTHORITY_IDENTITY_MISSING","The selected authority's registered name and appointment title are required.");
  return {
    ownerUid:actor,
    ownerProfileId:profileId,
    ownerAuthorityRole:clean(selectedAuthority),
    ownerAuthorityCapacity:capacity,
    ownerAuthorityDelegationId:clean(authority.authorityDelegationId)||null,
    ownerAuthorityActorSourceRecordId:clean(authority.authorityActorSourceRecordId)||null,
    ownerAuthorityVerificationMethod:clean(authority.verificationMethod)||"Gateway appointment verification",
    ownerAuthorityDelegationScope:authority.authorityDelegationScope||null,
    ownerAttributionRuleVersion:"D56-L8-v1.0",
    ownerAuthoritySuccessionReference:clean(authority.authoritySuccessionReference)||null,
    ownerAuthoritySourceCollection:sourceCollection,
    ownerAuthoritySourceRecordId:sourceRecordId,
    ownerName,
    ownerTitle
  };
}

export function officeDelegationScopeAllowsDocument(authorityVerification={},document={}){
  if(clean(authorityVerification.authorityCapacity||"holder")!=="delegate")return true;
  if(authorityVerification.authorityDelegationVerified!==true)return false;
  const scope=authorityVerification.authorityDelegationScope||{};
  const normalizeType=value=>clean(value).toUpperCase().replace(/[^A-Z0-9]+/g,"_").replace(/^_+|_+$/g,"");
  const types=Array.isArray(scope.docTypes)?scope.docTypes.map(normalizeType).filter(Boolean):[];
  if(types.includes("*")||types.includes("DOCUMENTS"))return true;
  const documentType=normalizeType(document.documentTypeKey||document.documentType||document.formType||document.category||"");
  return Boolean(documentType&&types.includes(documentType));
}

export function resolveOfficeConfidentialityLevel(document={}){
  const explicit=clean(document.confidentialityLevel||document.accessLevel||"").toUpperCase();
  if(["L1","L2","L3"].includes(explicit))return explicit;
  const classification=clean(document.classification||document.documentClassification||"").toUpperCase();
  const levels={PUBLIC:"L1",INTERNAL:"L2",RESTRICTED:"L3",CONFIDENTIAL:"L3"};
  return levels[classification]||null;
}

/** Profile match and L2/L3 permissions are both mandatory; Administrator is not a bypass. */
export function officeDocumentReadAllowed(document={},activeProfile={}) {
  if(activeProfile.active!==true)return false;
  const profileId=clean(activeProfile.profileId);
  if(!profileId||profileId!==clean(document.ownerProfileId||document.profileId))return false;
  const level=resolveOfficeConfidentialityLevel(document);
  if(!level)return false;
  const readable=Array.isArray(activeProfile.readableConfidentialityLevels)
    ?activeProfile.readableConfidentialityLevels.map(value=>clean(value).toUpperCase())
    :["L1"];
  if(!readable.includes(level))return false;
  return level!=="L3"||activeProfile.designatedL3===true;
}
