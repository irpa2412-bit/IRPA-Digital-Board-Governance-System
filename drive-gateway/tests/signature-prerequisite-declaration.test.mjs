import test from "node:test";
import assert from "node:assert/strict";
import {SIGNATURE_DECLARATION_OPTIONS,isExternalSignatureDeclaration,validateSignaturePrerequisiteDeclaration} from "../../src/authorization/signaturePrerequisiteDeclaration.mjs";

test("prerequisite declaration accepts only the two owner-defined values",()=>{
 assert.deepEqual(SIGNATURE_DECLARATION_OPTIONS,["Internal completion","Requires external signature"]);
 assert.equal(validateSignaturePrerequisiteDeclaration({type:"Internal completion"}).type,"Internal completion");
 assert.throws(()=>validateSignaturePrerequisiteDeclaration({type:"Skip"}),{code:"SIGNATURE_DECLARATION_INVALID"});
});

test("prerequisite declaration blocks absent selections",()=>{
 for(const value of [undefined,null,"",{}])assert.throws(()=>validateSignaturePrerequisiteDeclaration(value),{code:"SIGNATURE_DECLARATION_REQUIRED"});
});

test("internal completion has no external signer identity",()=>{
 const result=validateSignaturePrerequisiteDeclaration({type:"Internal completion",externalSignerName:"Ignore",externalSignerRole:"Ignore",externalSignerEmail:"ignore@example.org"});
 assert.equal(isExternalSignatureDeclaration(result.type),false);
 assert.deepEqual(result,{type:"Internal completion",externalSignerName:null,externalSignerRole:null,externalSignerEmail:null});
});

test("external signature requires signer name, role and a valid email",()=>{
 assert.throws(()=>validateSignaturePrerequisiteDeclaration({type:"Requires external signature",externalSignerName:"A",externalSignerRole:"B"}),{code:"EXTERNAL_SIGNER_DETAILS_REQUIRED"});
 assert.throws(()=>validateSignaturePrerequisiteDeclaration({type:"Requires external signature",externalSignerName:"A",externalSignerRole:"B",externalSignerEmail:"not-an-email"}),{code:"EXTERNAL_SIGNER_EMAIL_INVALID"});
 const result=validateSignaturePrerequisiteDeclaration({type:"Requires external signature",externalSignerName:" A ",externalSignerRole:" Partner ",externalSignerEmail:"Review@Example.org "});
 assert.deepEqual(result,{type:"Requires external signature",externalSignerName:"A",externalSignerRole:"Partner",externalSignerEmail:"review@example.org"});
});
