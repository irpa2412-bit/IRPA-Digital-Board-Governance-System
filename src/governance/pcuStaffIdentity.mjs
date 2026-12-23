const clean=value=>String(value??"").trim();
const normalize=value=>clean(value).toUpperCase().replace(/\s+/g,"");

export function staffRegistrationNumbers(person={}){
 const entries=[
  ["Employee number",person.employeeNumber],
  ["Staff number",person.staffNumber],
  ["Personnel number",person.personnelNumber],
  ["Admission number",person.admissionNumber],
  ["Admission number",person.admissionNo],
  ["Member number",person.memberNumber],
  ["Membership number",person.membershipNumber],
  ["Membership number",person.membershipNo],
  ["Registration number",person.registrationNumber]
 ].map(([label,value])=>({label,value:clean(value)}));
 const seen=new Set();
 return entries.filter(item=>{const key=normalize(item.value);if(!key||seen.has(key))return false;seen.add(key);return true;});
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
