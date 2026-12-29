import test from "node:test";
import assert from "node:assert/strict";
import { signatureDraftOwnershipAllowed } from "../src/signatureDraftPolicy.mjs";

const actor=()=>crypto.randomUUID();
const opaque=()=>crypto.randomUUID().replace(/-/g,"");

test("office-owned source access follows the selected profile, never the Administrator bypass or login identity",()=>{
 const actorUid=actor(),ownerProfileId=opaque(),anotherProfileId=opaque();
 const source={ownerUid:actorUid,profileId:ownerProfileId};
 assert.equal(signatureDraftOwnershipAllowed(source,actorUid,true,anotherProfileId),false);
 assert.equal(signatureDraftOwnershipAllowed(source,actorUid,false,ownerProfileId),true);
 assert.equal(signatureDraftOwnershipAllowed(source,actor(),true,anotherProfileId),false);
});

test("legacy source access remains unchanged while the office-attribution flag is OFF",()=>{
 const actorUid=actor(),source={ownerUid:actorUid};
 assert.equal(signatureDraftOwnershipAllowed(source,actorUid,false),true);
 assert.equal(signatureDraftOwnershipAllowed(source,actor(),true),true);
 assert.equal(signatureDraftOwnershipAllowed(source,actor(),false),false);
});
