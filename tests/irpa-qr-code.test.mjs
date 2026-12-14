import test from "node:test";
import assert from "node:assert/strict";
import {encodeQrMatrix} from "../src/documents/qrCode.mjs";

test("IRPA QR verification payload produces a standards-sized version 5 matrix",()=>{
 const url="https://irpa-google-drive-gateway.irpa-governance.workers.dev/v/"+"a".repeat(40);
 assert.equal(new TextEncoder().encode(url).length,104);
 const matrix=encodeQrMatrix(url);
 assert.equal(matrix.length,37);
 assert.ok(matrix.every(row=>row.length===37));
 assert.equal(matrix[0][0],true);
 assert.equal(matrix[0][6],true);
 assert.equal(matrix[6][0],true);
 assert.equal(matrix[3][3],true);
 assert.equal(matrix[1][1],false);
});

test("IRPA QR encoder accepts the full version 5-L byte capacity and rejects overflow",()=>{
 assert.equal(encodeQrMatrix("x".repeat(106)).length,37);
 assert.throws(()=>encodeQrMatrix("x".repeat(107)),/exceeds QR version 5-L capacity/);
});

test("distinct public verification tokens produce distinct QR matrices",()=>{
 const first=encodeQrMatrix("https://irpa-google-drive-gateway.irpa-governance.workers.dev/v/"+"a".repeat(40));
 const second=encodeQrMatrix("https://irpa-google-drive-gateway.irpa-governance.workers.dev/v/"+"b".repeat(40));
 assert.notDeepEqual(first,second);
});
