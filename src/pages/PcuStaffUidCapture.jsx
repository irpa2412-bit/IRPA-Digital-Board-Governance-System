import React from "react";
import {matchStaffByRegistrationNumber,resolveStaffUidByRegistrationNumber,staffRegistrationDisplay} from "../governance/pcuStaffIdentity.mjs";

export default function PcuStaffUidCapture({label,number,onNumberChange,uid,onUidChange,staff=[]}){
 const matches=matchStaffByRegistrationNumber(staff,number);
 const selected=staff.find(person=>person.uid===uid);
 return <div className="form-field">
  <label>{label} staff admission / registration number
   <input value={number} onChange={event=>{
    const value=event.target.value;
    onNumberChange(value);
    const resolved=resolveStaffUidByRegistrationNumber(staff,value);
    onUidChange(resolved?.uid||"");
   }} placeholder="Enter registered staff number" autoComplete="off"/>
  </label>
  <label>Captured Firebase UID<input value={selected?.uid||""} readOnly placeholder="Resolved automatically from the staff number"/></label>
  {matches.length>1?<><small>More than one active record has this number. Select the correct person to capture the UID.</small>
   <select value={matches.some(person=>person.uid===uid)?uid:""} onChange={event=>onUidChange(event.target.value)}>
    <option value="">Select matching registered person</option>
    {matches.map(person=><option key={person.uid} value={person.uid}>{person.name} · {person.recordKind||"Staff/member"} · {staffRegistrationDisplay(person)}</option>)}
   </select>
  </>:matches.length===1&&selected?<small role="status">UID captured: {selected.uid} · {selected.name} · {staffRegistrationDisplay(selected)}</small>
   :number.trim()?<small role="alert">No unique active, UID-linked staff/member record matched this number. Verify the number in the Employee or Members Register.</small>
   :<small>Enter the official Employee Number or Member Registration Number to resolve the linked Firebase UID automatically.</small>}
 </div>;
}
