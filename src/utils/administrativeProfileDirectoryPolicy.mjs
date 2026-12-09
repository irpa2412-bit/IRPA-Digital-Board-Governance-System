const clean=value=>String(value??"").trim();
export function shouldShowAdministrativeProfileRecord(record,{uid="",email="",canEmployee=false,canBoard=false}={}){
  const recordType=clean(record?.recordType);
  if(recordType==="EMPLOYEE"&&!canEmployee)return false;
  if(recordType==="BOARD_MEMBER"&&!canBoard)return false;
  if(!["EMPLOYEE","BOARD_MEMBER"].includes(recordType))return false;
  const currentUid=clean(uid);
  const currentEmail=clean(email).toLowerCase();
  return clean(record?.subjectUid)!==currentUid&&
    clean(record?.subjectRecordId)!==currentUid&&
    clean(record?.subjectEmail).toLowerCase()!==currentEmail;
}
