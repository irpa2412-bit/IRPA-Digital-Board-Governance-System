import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
const walk = dir => readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
test("public image assets have valid signatures and SVGs contain no corrupt image data",()=>{
 for(const path of walk("public")){
  if(/\.(png|jpe?g)$/i.test(path)){
   const b=readFileSync(path);
   if(/\.png$/i.test(path)) assert.ok(b.length>=24&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&b.toString("ascii",12,16)==="IHDR",path);
   else assert.ok(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255,path);
  }
  if(/\.svg$/i.test(path)){
   const s=readFileSync(path,"utf8");
   for(const m of s.matchAll(/data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)/g)){
    const b=Buffer.from(m[2].replace(/\s/g,""),"base64");
    assert.ok(m[1]==="png"?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):b[0]===255&&b[1]===216&&b[2]===255,path);
   }
  }
 }
});
test("letterhead remains text-only and PDF issuance has a non-blocking fallback",()=>{
 const svg=readFileSync("public/assets/letterhead.svg","utf8");
 const component=readFileSync("src/documents/IrpaDocumentIssueWorkspace.jsx","utf8");
 assert.doesNotMatch(svg,/<image\b/i);
 assert.doesNotMatch(svg,/data:image\//i);
 assert.match(component,/IRPA_LETTERHEAD_IMAGE_FALLBACK/);
 assert.match(component,/Image assets are decorative/);
 assert.match(component,/return null/);
});
test("no source or public asset references the corrupt legacy JPG",()=>{
 for(const path of [...walk("public"),...walk("src")]){
  if(/\.(svg|jsx|js|mjs|json|html|css)$/i.test(path)) assert.doesNotMatch(readFileSync(path,"utf8"),/\/irpa-logo\.jpg/i,path);
 }
});

test("committed IRPA logo matches the recorded SHA-256 when present",()=>{
 if(!existsSync("public/irpa-logo.png")) return;
 const actual=createHash("sha256").update(readFileSync("public/irpa-logo.png")).digest("hex");
 assert.equal(actual,"26b5295739c8e860ec5dba22d57c45ef88d738d319e66dde0d8a456bbf43126a");
});
