import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import {createEnvelope,openEmailSigning,openSigning,validateEnvelopeFields,validateFieldValues} from "../src/signing.mjs";

const bytes=new TextEncoder().encode("%PDF-1.7\nIRPA signer assignment regression fixture");
const hash=createHash("sha256").update(bytes).digest("hex");
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test("Gateway envelope creation and openSigning retain three shared-email identities and nine assigned fields",async()=>{
  const document={id:"DOC-FIELD-ASSIGNMENT",ownerUid:"owner-uid",status:"Stored",primaryStorageId:"source",sha256:hash,fileSize:bytes.byteLength,title:"Assignment regression"};
  const store={};
  const invitations=[];
  const ctx={
    env:{IRPA_ENVIRONMENT:"test"},
    config:{ttlDays:7,emailLinkTtlDays:7,appUrl:"https://irpa.example.test"},
    now:()=>new Date("2026-11-19T12:00:00.000Z"),
    storage:{get:async id=>id==="source"?bytes:null},
    sendInvitation:async message=>{invitations.push(message);},
    meta:{
      get:async(collection,id)=>collection==="documents"&&id===document.id?document:collection==="envelopes"?store[id]||null:null,
      create:async(collection,id,value)=>{if(collection==="envelopes")store[id]={...value,_v:1};},
      update:async(collection,id,patch)=>{Object.assign(store[id],patch);store[id]._v++;}
    }
  };
  const recipients=[
    {identityType:"email-link",email:"shared@example.test",name:"Person A",roleAssignments:[{role:"Chair"}],order:1},
    {identityType:"email-link",email:"shared@example.test",name:"Person B",roleAssignments:[{role:"Secretary"}],order:1},
    {identityType:"email-link",email:"shared@example.test",name:"Person C",roleAssignments:[{role:"Treasurer"}],order:1}
  ];
  const fields=recipients.flatMap((recipient,index)=>Array.from({length:3},(_,n)=>({
    fieldId:`S${index+1}-F${n+1}`,type:"Signature",signerId:`S${index+1}`,
    page:[1,2,3,4][(index+n)%4],x:0.4225,y:0.385,width:0.125,height:0.032,
    coordinateSpace:"visible-page-fraction-v1",required:true
  })));
  const result=await createEnvelope(ctx,{uid:"owner-uid",email:"owner@example.test",name:"Owner"},{documentId:document.id,archives:["board-governance"],signingMode:"Parallel",signers:recipients,fields});
  assert.equal(result.ok,true);
  const envelope=store[result.envelopeId];
  assert.equal(envelope.signers.length,3);
  assert.equal(new Set(envelope.signers.map(s=>s.id)).size,3);
  assert.equal(new Set(envelope.signers.map(s=>s.email)).size,1);
  assert.equal(envelope.fields.length,9);
  assert.deepEqual(envelope.fields.map(f=>f.signerId),Array.from({length:3},(_,i)=>Array(3).fill(`S${i+1}`)).flat());
  for(let i=0;i<3;i++){
    const signer=envelope.signers[i];
    assert.equal(envelope.fields.filter(f=>f.signerId===signer.id).length,3);
    const invitation=invitations.find(item=>item.signerId===signer.id);
    assert.ok(invitation, "each unique signer identity receives its own invitation");
    const token=new URL(invitation.link).searchParams.get("emailSignToken");
    assert.ok(token);
    const session=await openEmailSigning(ctx,token,"192.0.2.10");
    const opened=await openSigning(ctx,session.sessionToken,null);
    assert.equal(opened.signer.id,signer.id);
    assert.equal(opened.fields.length,3);
    assert.ok(opened.fields.every(field=>field.signerId===signer.id));
    for(const field of opened.fields){
      assert.ok(field.width>0&&field.height>0);
      assert.equal(field.page,[1,2,3,4][(i+Number(field.fieldId.slice(-1))-1)%4]);
      close(field.x,0.4225);close(field.y,0.385);close(field.width,0.125);close(field.height,0.032);
    }
  }
});

test("Gateway rejects missing, unknown, or zero-size field assignments with the exact validation error",async()=>{
  const {validateEnvelopeFields}=await import("../src/signing.mjs");
  const signers=[{id:"S1",identityType:"email-link",roleAssignments:[{role:"Chair"}]}];
  for(const field of [
    {fieldId:"missing-signer",type:"Signature",page:1,x:0.1,y:0.1,width:0.2,height:0.1},
    {fieldId:"unknown-signer",type:"Signature",signerId:"S2",page:1,x:0.1,y:0.1,width:0.2,height:0.1},
    {fieldId:"zero-width",type:"Signature",signerId:"S1",page:1,x:0.1,y:0.1,width:0,height:0.1}
  ])assert.throws(()=>validateEnvelopeFields([field],signers),{status:400,message:"A signing field is invalid or assigned to an unauthorized signer."});
});


test("No submission without completion: every assigned field is retained for finalisation",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const specimen="data:image/png;base64,AAAA";
  const fields=validateEnvelopeFields([
    {fieldId:"SIGN-1",type:"Signature",signerId:"S1",required:true,page:1,x:0.1,y:0.1,width:0.2,height:0.1},
    {fieldId:"INIT-1",type:"Initials",signerId:"S1",required:true,page:2,x:0.1,y:0.1,width:0.2,height:0.1},
    {fieldId:"TEXT-1",type:"Text",signerId:"S1",required:true,page:2,x:0.1,y:0.2,width:0.4,height:0.1},
    {fieldId:"CHECK-1",type:"Checkbox",signerId:"S1",required:true,page:3,x:0.1,y:0.2,width:0.1,height:0.1},
    {fieldId:"DATE-1",type:"Date",signerId:"S1",required:true,page:3,x:0.2,y:0.2,width:0.3,height:0.1},
    {fieldId:"OPTIONAL-1",type:"Remarks",signerId:"S1",required:false,page:4,x:0.1,y:0.1,width:0.4,height:0.1},
    {fieldId:"NUMBER-1",type:"Number",signerId:"S1",required:true,page:4,x:0.1,y:0.2,width:0.2,height:0.1},
    {fieldId:"COMMENT-1",type:"Comment",signerId:"S1",required:true,page:4,x:0.1,y:0.3,width:0.4,height:0.1},
    {fieldId:"NAME-1",type:"Name",signerId:"S1",required:true,page:4,x:0.1,y:0.4,width:0.4,height:0.1},
    {fieldId:"TITLE-1",type:"Title",signerId:"S1",required:true,page:4,x:0.1,y:0.5,width:0.4,height:0.1}
  ],[signer]);
  const applications=fields.filter(field=>["SIGN-1","INIT-1"].includes(field.fieldId)).map(field=>({
    fieldId:field.fieldId,confirmed:true,page:field.page,x:field.x,y:field.y,width:field.width,height:field.height,
    coordinateSpace:field.coordinateSpace,value:specimen
  }));
  const values={"TEXT-1":"Completed text","CHECK-1":"true","DATE-1":"2026-12-22T14:00:00.000Z","OPTIONAL-1":"Optional note","NUMBER-1":"42","COMMENT-1":"Reviewed","NAME-1":"Amina Example","TITLE-1":"Programme Officer"};
  const completed=validateFieldValues(fields,signer,values,{type:"drawn",value:specimen},applications);
  assert.deepEqual(completed,{
    "SIGN-1":specimen,"INIT-1":specimen,"TEXT-1":"Completed text","CHECK-1":"true",
    "DATE-1":"2026-12-22T14:00:00.000Z","OPTIONAL-1":"Optional note",
    "NUMBER-1":"42","COMMENT-1":"Reviewed","NAME-1":"Amina Example","TITLE-1":"Programme Officer"
  });
});

test("No submission without completion: missing assigned signature, initials, text or checkbox is rejected",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const fields=validateEnvelopeFields([
    {fieldId:"SIGN-1",type:"Signature",signerId:"S1",required:true,page:1,x:0.1,y:0.1,width:0.2,height:0.1},
    {fieldId:"TEXT-1",type:"Text",signerId:"S1",required:true,page:1,x:0.2,y:0.1,width:0.2,height:0.1},
    {fieldId:"CHECK-1",type:"Checkbox",signerId:"S1",required:true,page:1,x:0.3,y:0.1,width:0.1,height:0.1}
  ],[signer]);
  assert.throws(()=>validateFieldValues(fields,signer,{"TEXT-1":"Done","CHECK-1":"true"},{type:"drawn",value:"data:image/png;base64,AAAA"},[]),/Tap the assigned signature field and confirm it before signing/);
  const field=fields.find(item=>item.fieldId==="SIGN-1");
  const application={fieldId:"SIGN-1",confirmed:true,page:field.page,x:field.x,y:field.y,width:field.width,height:field.height,coordinateSpace:field.coordinateSpace,value:"data:image/png;base64,AAAA"};
  assert.throws(()=>validateFieldValues(fields,signer,{"CHECK-1":"true"},{type:"drawn",value:application.value},[application]),/Complete the assigned text field/);
  assert.throws(()=>validateFieldValues(fields,signer,{"TEXT-1":"Done"},{type:"drawn",value:application.value},[application]),/Complete the assigned checkbox field/);
});

test("Gateway Select fields accept only registered options before signing",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const fields=validateEnvelopeFields([{fieldId:"SELECT-1",type:"Select",signerId:"S1",required:true,page:1,x:0.1,y:0.1,width:0.4,height:0.1,options:["TZS","USD"]}],[signer]);
  assert.deepEqual(validateFieldValues(fields,signer,{"SELECT-1":"TZS"},{type:"typed",value:"Signer"},[]),{"SELECT-1":"TZS"});
  assert.throws(()=>validateFieldValues(fields,signer,{"SELECT-1":"EUR"},{type:"typed",value:"Signer"},[]),/listed options/);
});

test("Gateway Number fields reject negative and non-numeric values before signature submission",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const fields=validateEnvelopeFields([{fieldId:"NUMBER-1",type:"Number",signerId:"S1",required:true,page:1,x:0.1,y:0.1,width:0.2,height:0.1}],[signer]);
  assert.deepEqual(validateFieldValues(fields,signer,{"NUMBER-1":"42"},{type:"typed",value:"Signer"},[]),{"NUMBER-1":"42"});
  assert.throws(()=>validateFieldValues(fields,signer,{"NUMBER-1":"-3"},{type:"typed",value:"Signer"},[]),/non-negative number/);
  assert.throws(()=>validateFieldValues(fields,signer,{"NUMBER-1":"not-a-number"},{type:"typed",value:"Signer"},[]),/non-negative number/);
});

test("Gateway accepts an explicitly selected calendar date and rejects an invalid date",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const fields=validateEnvelopeFields([{fieldId:"DATE-1",type:"Date",signerId:"S1",required:true,page:1,x:0.1,y:0.1,width:0.3,height:0.08}],[signer]);
  assert.deepEqual(validateFieldValues(fields,signer,{"DATE-1":"2026-12-22"},{type:"typed",value:"Signer"},[]),{"DATE-1":"2026-12-22"});
  assert.throws(()=>validateFieldValues(fields,signer,{"DATE-1":"2026-02-31"},{type:"typed",value:"Signer"},[]),/Choose a valid date/);
});


test("Gateway finalisation passes every completed signer field to the all-fields PDF renderer",async()=>{
  const signing=await readFile(new URL("../src/signing.mjs",import.meta.url),"utf8");
  const pdf=await readFile(new URL("../src/pdf.mjs",import.meta.url),"utf8");
  assert.match(signing,/fieldValues:s\.fieldValues\|\|\{\}/);
  assert.match(signing,/fields:cur\.fields\|\|\[\]/);
  assert.match(pdf,/for\s*\(const field of info\.fields \|\| \[\]\)/);
  assert.match(pdf,/signer\.fieldValues\?\.\[field\.fieldId\]/);
});


test("Gateway date fields accept the explicit server timestamp request and keep signer-entered dates validated",()=>{
  const signer={id:"S1",uid:"signer-uid",roleAssignments:[{role:"Signer"}]};
  const fields=validateEnvelopeFields([{fieldId:"DATE-SERVER",type:"Date",signerId:"S1",required:true,page:1,x:0.2,y:0.3,width:0.25,height:0.06}],[signer]);
  assert.deepEqual(
    validateFieldValues(fields,signer,{"DATE-SERVER":"SERVER_TIMESTAMP_PENDING"},{type:"typed",value:"Signer"},[]),
    {"DATE-SERVER":"SERVER_TIMESTAMP_PENDING"}
  );
  assert.deepEqual(
    validateFieldValues(fields,signer,{"DATE-SERVER":"2026-12-30"},{type:"typed",value:"Signer"},[]),
    {"DATE-SERVER":"2026-12-30"}
  );
  assert.throws(
    ()=>validateFieldValues(fields,signer,{"DATE-SERVER":"SERVER_TIMESTAMP_BAD"},{type:"typed",value:"Signer"},[]),
    /Choose a valid date/
  );
});

test("PDF renderer resolves pending date fields to the signer timestamp and retains assigned name text",async()=>{
  const pdf=await readFile(new URL("../src/pdf.mjs",import.meta.url),"utf8");
  assert.match(pdf,/savedFieldValue === "SERVER_TIMESTAMP_PENDING" \? serverDateTime : savedFieldValue/);
  assert.match(pdf,/drawTextInField\(page, value, regular, fieldBox\)/);
  const signingPortal=await readFile(new URL("../../src/pages/GatewaySigningPortal.jsx",import.meta.url),"utf8");
  assert.match(signingPortal,/nextValues\[field\.fieldId\]="SERVER_TIMESTAMP_PENDING"/);
  assert.match(signingPortal,/setDeclarations\(\{name:savedProfile\?\.displayName\|\|result\.signer\?\.name/);
  assert.match(signingPortal,/Gateway date & time on submission/);
});
