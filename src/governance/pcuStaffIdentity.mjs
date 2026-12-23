const clean=value=>String(value??"").trim();
const normalize=value=>clean(value).toUpperCase().replace(/\\s+/g,"");

export function staffRegistrationNumbers(person={}){
 const entries=[
  {label:"Employee / staff number",value:person.employeeNumber||person.staffNumber||person.personnelNumber||person.admissionNumber||person.admissionNo},
  {label:"Member / registration number",value:person.memberNumber||person.membershipNumber||person.membershipNo||person.registrationNumber}
 ];
 const seen=new Set();
 return entries.filter(item=>{const key=normalize(item.value);if(!key||seen.has(key))return false;seen.add(key);return true;}).map(item=>({...item,value:clean(item.value)}));
}

export function matchStaffByRegistrationNumber(staff=[],number){
 const key=normalize(number);
 if(!key)return [];
 const matches=(Array.isArray(staff)?staff:[]).filter(person=>{
  if(!person||typeof person.uid!=="string"||!person.uid.trim()||person.firebaseAuthDisabled===true)return false;
  const active=[person.status,person.employmentStatus,person.registrationStatus].some(value=>["ACTIVE","ACTIVATED"].includes(clean(value).toUpperCase()));
  return active&&staffRegistrationNumbers(person).some(item=>normalize(item.value)===key);
 });
 return [...new Map(matches.map(person=>[person.uid,person])).values()];
}

export function resolveStaffUidByRegistrationNumber(staff=[],number){
 const matches=matchStaffByRegistrationNumber(staff,number);
 return matches.length===1?matches[0]:null;
}

export function staffRegistrationDisplay(person={}){
 return staffRegistrationNumbers(person).map(item=>item.value).join(" / ")||"Registration number not recorded";
}
