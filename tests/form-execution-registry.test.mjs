import test from "node:test";
import assert from "node:assert/strict";
import {IRPA_DOCUMENT_TYPES} from "../src/documents/irpaDocumentTypes.mjs";
import {ORGANIZATIONAL_REQUEST_CATEGORIES} from "../src/authorization/organizationalApplicationRegistry.mjs";
import {buildExecutableFormCatalog,formTemplateFingerprintPayload,FORM_TEMPLATE_APPROVAL_SCOPE} from "../src/authorization/formExecutionRegistry.mjs";

test("the executable catalogue contains every registered issue form but excludes the read-only Document Register",()=>{
 const forms=buildExecutableFormCatalog(),documents=forms.filter(form=>form.group==="DOCUMENTS");
 for(const [key,spec] of Object.entries(IRPA_DOCUMENT_TYPES)){
  if(spec.registration===false)assert.equal(documents.some(form=>form.formKey===key),false,key+" is read-only");
  else assert.ok(documents.some(form=>form.formKey===key),key+" is registered for execution");
 }
 assert.equal(documents.length,Object.values(IRPA_DOCUMENT_TYPES).filter(spec=>spec.registration!==false).length);
});

test("staff catalogue contains the existing staff workflow types and Special Leave remains an alias of the existing leave route",()=>{
 const forms=buildExecutableFormCatalog().filter(form=>form.group==="STAFF");
 for(const key of ["SALARY_REQUEST","SALARY_ADVANCE_REQUEST","SPECIAL_LOAN_REQUEST","LEAVE_APPLICATION","LEAVE_EXTENSION_REQUEST","LEAVE_CANCELLATION_REQUEST","RETURN_FROM_LEAVE_NOTICE","ALLOWANCE_REQUEST","PER_DIEM_REQUEST","REIMBURSEMENT_REQUEST","TRAVEL_EXPENSE_CLAIM","EMERGENCY_LOAN_REQUEST","OTHER_EMPLOYEE_PAYMENT","FUNDS_AVAILABILITY_CONFIRMATION","SPECIAL_LEAVE_FORM"]){
  assert.ok(forms.some(form=>form.formKey===key),key+" is in the ED-office form roller");
 }
 const special=forms.find(form=>form.formKey==="SPECIAL_LEAVE_FORM");
 assert.equal(special.workflowType,"LEAVE_APPLICATION");
 assert.equal(special.preset.leaveType,"Special leave");
 assert.deepEqual(special.fields.find(field=>field.name==="leaveType").options,["Special leave"]);
});

test("every organisational request category is included with its category-specific schema",()=>{
 const forms=buildExecutableFormCatalog().filter(form=>form.group==="ORGANISATIONAL");
 assert.deepEqual(forms.map(form=>form.formKey),ORGANIZATIONAL_REQUEST_CATEGORIES);
 for(const form of forms){
  assert.ok(form.fields.length>0,form.label+" has a preview layout");
  assert.ok(form.workflowPath.startsWith("/#/organisational-forms/"));
 }
});

test("every form has an original portal workflow link and a stable, content-sensitive fingerprint payload",()=>{
 const forms=buildExecutableFormCatalog();
 assert.equal(new Set(forms.map(form=>form.id)).size,forms.length,"form IDs are unique");
 for(const form of forms){
  assert.ok(form.workflowPath.startsWith("/#/"),form.id);
  assert.ok(form.sourcePortal,form.id+" retains its portal");
  assert.ok(form.authorisationScope===FORM_TEMPLATE_APPROVAL_SCOPE);
  assert.ok(formTemplateFingerprintPayload(form).includes(form.label));
  assert.ok(form.fields.every(field=>field.name&&field.label&&field.type),form.id+" has named layout fields");
 }
 const sample=forms[0],changed={...sample,fields:[...sample.fields,{name:"newField",label:"New field",type:"text"}]};
 assert.notEqual(formTemplateFingerprintPayload(sample),formTemplateFingerprintPayload(changed));
});
