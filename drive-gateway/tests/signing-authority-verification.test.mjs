import test from "node:test";
import assert from "node:assert/strict";
import {createGatewaySigningAuthorityVerifier} from "../src/signingAuthorityVerification.mjs";

const opaque=()=>crypto.randomUUID().replace(/-/g,"");
const principal=()=>crypto.randomUUID();
const firestoreDocument=(path,fields)=>({name:"projects/fixture-project/databases/(default)/documents/"+path,fields});
const plain=document=>document?.fields||null;
const activeAppointment=(title,uid=principal())=>firestoreDocument("employees/"+uid,{
  uid,status:"Active",authorityStatus:"Current",role:title,
  ...(title==="Executive Director"?{authUid:uid}:{}),
  currentAppointment:{title,current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",...(title==="Executive Director"?{positionUid:"IRPA-PCU-POS-ED-TEST"}:{})},
  displayName:"Registered office identity",
  readableConfidentialityLevels:["L1","L2"],designatedL3:false
});

function makeVerifier({principalUid=principal(),adminProfile=null,linkedEmployees=[],directMembers=[],directEmployees=[],authUidEmployees=[],userUidEmployees=[],firebaseUidEmployees=[],delegations=[],officeRecords=[]}={}){
  const calls=[];
  const documentByPath=new Map([
    ["adminProfiles/"+principalUid,adminProfile],
    ["members/"+principalUid,null],
    ["employees/"+principalUid,null],
    ["pcuTenants/irpa/jobDescriptions/jd-executive-director",firestoreDocument("pcuTenants/irpa/jobDescriptions/jd-executive-director",{
      id:"jd-executive-director",positionId:"executive-director",title:"Executive Director",
      positionUid:"IRPA-PCU-POS-ED-TEST",positionIdentityKey:"PCU_POSITION_UID",
      uidLifecycle:"PERMANENT",identityPurpose:"ORGANISATION_SYSTEM_OWNER",
      ownerIdentityDesignation:"EXECUTIVE_DIRECTOR"
    })],
    ...officeRecords.map(record=>[String(record.name).split("/").pop()&&"employees/"+String(record.name).split("/").pop(),record])
  ]);
  const getFirestoreDocument=async(_env,path,token)=>{
    assert.equal(token,"privileged-firestore-token");
    return documentByPath.get(path)||null;
  };
  const getFirestoreDocumentsByField=async(_env,collection,field,value,token,limit)=>{
    assert.equal(token,"privileged-firestore-token");
    calls.push({collection,field,value,limit});
    if(field==="uid"&&collection==="members")return directMembers.filter(row=>plain(row)?.uid===value);
    if(field==="uid"&&collection==="employees")return [...directEmployees,...officeRecords].filter(row=>plain(row)?.uid===value);
    if(collection==="employees"&&field==="authUid"&&value===principalUid)return authUidEmployees.filter(row=>plain(row)?.authUid===value);
    if(collection==="employees"&&field==="userUid"&&value===principalUid)return userUidEmployees.filter(row=>plain(row)?.userUid===value);
    if(collection==="employees"&&field==="firebaseUid"&&value===principalUid)return firebaseUidEmployees.filter(row=>plain(row)?.firebaseUid===value);
    if(collection==="employees"&&["administratorUid","adminUid","linkedAdministratorUid"].includes(field)&&value===principalUid)return linkedEmployees.filter(row=>plain(row)?.[field]===value);
    if(collection==="employees"&&field==="administratorUid"&&value===principalUid)return linkedEmployees;
    if(collection==="approverDelegations"&&field==="employeeUid"&&value===principalUid)return delegations;
    return[];
  };
  const verify=createGatewaySigningAuthorityVerifier({
    getFirestoreAdminAccessToken:async()=> "privileged-firestore-token",
    getFirestoreDocument,getFirestoreDocumentsByField,firestoreDocumentToPlain:plain,logger:{error(){}}
  });
  return{verify,calls,principalUid};
}

test("active Administrator profile resolves the ED appointment through its explicit Employee Register link",async()=>{
  const principalUid=principal();
  const employee=activeAppointment("Executive Director",opaque());
  const employeeFields={...plain(employee),administratorUid:principalUid};
  const linked=firestoreDocument(employee.name.split("/").slice(-2).join("/"),employeeFields);
  const h=makeVerifier({principalUid,adminProfile:firestoreDocument("adminProfiles/"+principalUid,{active:true}),linkedEmployees:[linked]});
  const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.verified,true);
  assert.equal(result.authorityRole,"Executive Director");
  assert.equal(result.authoritySourceCollection,"employees");
  assert.equal(result.authoritySourceRecordId,employee.name.split("/").pop());
  assert.equal(result.authorityCapacity,"holder");
  assert.equal(result.authorityDisplayName,"Registered office identity");
  assert.equal(result.authorityAppointmentTitle,"Executive Director");
  assert.equal(result.verificationMethod,"Permanent PCU Executive Director system-owner identity");
  assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field==="administratorUid"&&call.value===principalUid));
});

test("an Administrator profile alone cannot grant Executive Director authority",async()=>{
  const principalUid=principal();
  const h=makeVerifier({principalUid,adminProfile:firestoreDocument("adminProfiles/"+principalUid,{active:true})});
  await assert.rejects(
    ()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
    error=>error.status===403&&error.code==="ED_SYSTEM_OWNER_IDENTITY_UNLINKED"
  );
});

test("linked employee must itself carry the requested ED role and be active",async()=>{
  const principalUid=principal();
  const wrongRole=firestoreDocument("employees/"+opaque(),{uid:principalUid,administratorUid:principalUid,status:"Active",role:"Board Secretary"});
  const inactive=firestoreDocument("employees/"+opaque(),{uid:principalUid,administratorUid:principalUid,status:"Suspended",role:"Executive Director"});
  for(const employee of [wrongRole,inactive]){
    const h=makeVerifier({principalUid,adminProfile:firestoreDocument("adminProfiles/"+principalUid,{active:true}),linkedEmployees:[employee]});
    await assert.rejects(
      ()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
      error=>error.status===403
    );
  }
});

test("inactive Administrator profile cannot be used as an Employee Register lookup bridge",async()=>{
  const principalUid=principal();
  const employee=firestoreDocument("employees/"+opaque(),{uid:principalUid,administratorUid:principalUid,status:"Active",role:"Executive Director"});
  const h=makeVerifier({principalUid,adminProfile:firestoreDocument("adminProfiles/"+principalUid,{active:false}),linkedEmployees:[employee]});
  await assert.rejects(
    ()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
    error=>error.status===403
  );
  assert.equal(h.calls.some(call=>call.field==="administratorUid"),false);
});

test("ordinary UID-bound ED Employee Register verification remains unchanged",async()=>{
  const principalUid=principal();
  const direct=activeAppointment("Executive Director",principalUid);
  const h=makeVerifier({principalUid,directEmployees:[direct]});
  const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.verified,true);
  assert.equal(result.authoritySourceRecordId,principalUid);
  assert.equal(result.verificationMethod,"Permanent PCU Executive Director system-owner identity");
});

test("a current scoped and unrevoked ED delegation resolves to the ED appointment profile",async()=>{
  const delegateUid=principal(),edUid=principal();
  const delegate=firestoreDocument("employees/"+delegateUid,{
    uid:delegateUid,status:"Active",authorityStatus:"Current",role:"Programme Officer",
    currentAppointment:{title:"Programme Officer",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z"},
    readableConfidentialityLevels:["L1","L2"],designatedL3:false
  });
  const office=activeAppointment("Executive Director",edUid);
  const grant=firestoreDocument("approverDelegations/"+opaque(),{
    employeeUid:delegateUid,edUid,grantType:"APPROVER",portal:"DOCUMENTS",docTypes:["*"],
    status:"ACTIVE",effectiveFrom:"2020-01-01T00:00:00.000Z",effectiveTo:"2030-01-01T00:00:00.000Z",
    revoked:false
  });
  const h=makeVerifier({principalUid:delegateUid,directEmployees:[delegate],delegations:[grant],officeRecords:[office]});
  const result=await h.verify({}, {uid:delegateUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.verified,true);
  assert.equal(result.authoritySourceRecordId,edUid);
  assert.equal(result.authorityCapacity,"delegate");
  assert.equal(result.authorityDelegationVerified,true);
  assert.equal(result.authorityDelegationId,grant.name.split("/").pop());
  assert.equal(result.authorityActorSourceRecordId,delegateUid);
  assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field==="uid"&&call.value===edUid));
  assert.deepEqual(result.readableConfidentialityLevels,["L1","L2"]);
  assert.equal(result.designatedL3,false);
});

test("revoked, expired or out-of-scope delegation cannot establish the office owner",async()=>{
  const delegateUid=principal(),edUid=principal();
  const delegate=firestoreDocument("employees/"+delegateUid,{uid:delegateUid,status:"Active",authorityStatus:"Current",role:"Programme Officer"});
  const office=activeAppointment("Executive Director",edUid);
  const now="2020-01-01T00:00:00.000Z";
  const future="2030-01-01T00:00:00.000Z";
  const grants=[
    {employeeUid:delegateUid,edUid,grantType:"APPROVER",portal:"DOCUMENTS",docTypes:["*"],status:"ACTIVE",effectiveFrom:now,effectiveTo:future,revoked:true},
    {employeeUid:delegateUid,edUid,grantType:"APPROVER",portal:"DOCUMENTS",docTypes:["*"],status:"ACTIVE",effectiveFrom:"2000-01-01T00:00:00.000Z",effectiveTo:"2001-01-01T00:00:00.000Z"},
    {employeeUid:delegateUid,edUid,grantType:"APPROVER",portal:"FINANCE",docTypes:["*"],status:"ACTIVE",effectiveFrom:now,effectiveTo:future}
  ];
  for(const grantData of grants){
    const grant=firestoreDocument("approverDelegations/"+opaque(),grantData);
    const h=makeVerifier({principalUid:delegateUid,directEmployees:[delegate],delegations:[grant],officeRecords:[office]});
    await assert.rejects(()=>h.verify({}, {uid:delegateUid,token:"firebase-token"},"Executive Director"),error=>error.status===403);
  }
});


test("explicit Employee Register authUid link verifies the current ED appointment when uid is a PCU UID",async()=>{
  const principalUid=principal();
  const employeeUid="PCU-IRPA-ED-0001";
  const employee=firestoreDocument("employees/ed-pcu-record",{
    uid:employeeUid,authUid:principalUid,status:"Active",authorityStatus:"Current",
    currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"},
    displayName:"Registered office identity",
    readableConfidentialityLevels:["L1","L2"],designatedL3:false
  });
  const h=makeVerifier({principalUid,authUidEmployees:[employee]});
  const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.verified,true);
  assert.equal(result.authorityRole,"Executive Director");
  assert.equal(result.authoritySourceCollection,"employees");
  assert.equal(result.authoritySourceRecordId,"ed-pcu-record");
  assert.equal(result.authorityAppointmentTitle,"Executive Director");
  assert.equal(result.verificationMethod,"Permanent PCU Executive Director system-owner identity");
  assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field==="authUid"&&call.value===principalUid));
});

test("explicit Employee Register userUid and firebaseUid links are supported without email matching",async()=>{
  for(const field of ["userUid","firebaseUid"]){
    const principalUid=principal();
    const employee=firestoreDocument("employees/linked-"+field,{
      uid:"PCU-IRPA-0007",[field]:principalUid,status:"Active",authorityStatus:"Current",
      currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"}
    });
    const h=makeVerifier({principalUid,[field==="userUid"?"userUidEmployees":"firebaseUidEmployees"]:[employee]});
    const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
    assert.equal(result.verified,true,field+" must resolve from the explicit Firebase UID link");
    assert.equal(result.authoritySourceRecordId,"linked-"+field);
    assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field===field&&call.value===principalUid));
  }
});


test("ED title without a current appointment linked to the permanent PCU Position UID is rejected",async()=>{
  const principalUid=principal();
  const employee=firestoreDocument("employees/ed-designation-only",{
    uid:"PCU-IRPA-ED-0001",authUid:principalUid,status:"Active",authorityStatus:"Current",
    institutionalDesignation:"Executive Director",
    displayName:"Registered office identity"
  });
  const h=makeVerifier({principalUid,authUidEmployees:[employee]});
  await assert.rejects(()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
    error=>error.code==="ED_SYSTEM_OWNER_IDENTITY_UNLINKED");
});


test("permanent ED system-owner PCU identity authorises the linked ED without appointment letter or delegation",async()=>{
  const principalUid=principal();
  const employee=firestoreDocument("employees/ed-system-owner",{
    uid:"PCU-IRPA-ED-0001",authUid:principalUid,status:"Active",authorityStatus:"Current",
    currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"},
    displayName:"ED system owner"
  });
  const h=makeVerifier({principalUid,authUidEmployees:[employee]});
  const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.verified,true);
  assert.equal(result.authorityRole,"Executive Director");
  assert.equal(result.authorityCapacity,"holder");
  assert.equal(result.authoritySystemOwner,true);
  assert.equal(result.authorityPositionUid,"IRPA-PCU-POS-ED-TEST");
  assert.equal(result.authorityDelegationVerified,false);
  assert.equal(result.authorityDelegationId,null);
  assert.equal(result.authoritySourceRecordId,"ed-system-owner");
  assert.equal(result.verificationMethod,"Permanent PCU Executive Director system-owner identity");
  assert.ok(h.calls.some(call=>call.collection==="employees"&&call.field==="authUid"&&call.value===principalUid));
});

test("permanent ED identity takes precedence over a second employee profile sharing the same account",async()=>{
  const principalUid=principal();
  const finance=firestoreDocument("employees/finance-profile",{uid:"PCU-FIN-0002",authUid:principalUid,status:"Active",authorityStatus:"Current",currentAppointment:{title:"Finance Manager",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z"}});
  const ed=firestoreDocument("employees/ed-profile",{uid:"PCU-IRPA-ED-0001",authUid:principalUid,status:"Active",authorityStatus:"Current",currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"}});
  const h=makeVerifier({principalUid,authUidEmployees:[finance,ed]});
  const result=await h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director");
  assert.equal(result.authoritySourceRecordId,"ed-profile");
  assert.equal(result.authorityCapacity,"holder");
  assert.equal(result.authoritySystemOwner,true);
  assert.equal(result.authorityPositionUid,"IRPA-PCU-POS-ED-TEST");
  assert.equal(result.verificationMethod,"Permanent PCU Executive Director system-owner identity");
});


test("ambiguous duplicate ED Employee Register identities fail closed without selecting a substitute",async()=>{
  const principalUid=principal();
  const first=firestoreDocument("employees/ed-one",{uid:"PCU-ED-ONE",authUid:principalUid,status:"Active",authorityStatus:"Current",currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"}});
  const second=firestoreDocument("employees/ed-two",{uid:"PCU-ED-TWO",authUid:principalUid,status:"Active",authorityStatus:"Current",currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"IRPA-PCU-POS-ED-TEST"}});
  const h=makeVerifier({principalUid,authUidEmployees:[first,second]});
  await assert.rejects(()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
    error=>error.code==="ED_SYSTEM_OWNER_IDENTITY_AMBIGUOUS");
});

test("ED Employee Register appointment linked to a different PCU Position UID is not recognised",async()=>{
  const principalUid=principal();
  const wrong=firestoreDocument("employees/ed-wrong-position",{uid:"PCU-IRPA-ED-0001",authUid:principalUid,status:"Active",authorityStatus:"Current",currentAppointment:{title:"Executive Director",current:true,effectiveFrom:"2020-01-01T00:00:00.000Z",positionUid:"PCU-OTHER-POSITION"}});
  const h=makeVerifier({principalUid,authUidEmployees:[wrong]});
  await assert.rejects(()=>h.verify({}, {uid:principalUid,token:"firebase-token"},"Executive Director"),
    error=>error.code==="ED_SYSTEM_OWNER_IDENTITY_UNLINKED");
});
