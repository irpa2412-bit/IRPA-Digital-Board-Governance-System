import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
const walk = dir => readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
function inspectPng(buffer,path){
 assert.ok(buffer.length>=45&&buffer.subarray(0,8).equals(PNG),path+" must have a PNG signature");
 assert.equal(buffer.toString("ascii",12,16),"IHDR",path+" must contain an IHDR chunk");
 const width=buffer.readUInt32BE(16),height=buffer.readUInt32BE(20),depth=buffer[24],color=buffer[25];
 assert.ok(width>=200&&width<=320&&height>=220&&height<=360,path+" dimensions must be in the approved logo range");
 assert.ok([2,3,4,6].includes(color)&&[1,2,4,8,16].includes(depth),path+" must use a supported PNG pixel format");
 let offset=8,compressed=[],ended=false;
 while(offset+12<=buffer.length){const length=buffer.readUInt32BE(offset),type=buffer.toString("ascii",offset+4,offset+8);assert.ok(offset+12+length<=buffer.length,path+" has a truncated PNG chunk");if(type==="IDAT")compressed.push(buffer.subarray(offset+8,offset+8+length));if(type==="IEND"){ended=true;break;}offset+=12+length;}
 assert.ok(ended&&compressed.length,path+" must contain IDAT and IEND chunks");
 const raw=inflateSync(Buffer.concat(compressed));
 const channels=({2:3,3:1,4:2,6:4})[color],rowBytes=Math.ceil(width*channels*depth/8);
 assert.equal(raw.length,(rowBytes+1)*height,path+" must fully decode to the declared dimensions");
 for(let y=0;y<height;y++)assert.ok(raw[y*(rowBytes+1)]<=4,path+" contains an invalid PNG row filter");
 return {width,height};
}
test("public image assets have valid signatures and SVGs contain no corrupt image data",()=>{
 for(const path of walk("public")){
  if(/\.png$/i.test(path)) inspectPng(readFileSync(path),path);
  if(/\.jpe?g$/i.test(path)){const b=readFileSync(path);assert.ok(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255,path);}
  if(/\.svg$/i.test(path)){const s=readFileSync(path,"utf8");for(const m of s.matchAll(/data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)/g)){const b=Buffer.from(m[2].replace(/\s/g,""),"base64");assert.ok(m[1]==="png"?b.subarray(0,8).equals(PNG):b[0]===255&&b[1]===216&&b[2]===255,path);if(m[1]==="png")inspectPng(b,path+" embedded PNG");}}
 }
});
test("IRPA institutional letterhead embeds the genuine emblem and fails closed when unavailable",()=>{
 const svg=readFileSync("public/assets/letterhead.svg","utf8"),component=readFileSync("src/documents/IrpaDocumentIssueWorkspace.jsx","utf8"),output=readFileSync("src/documents/irpaFormDocumentOutput.mjs","utf8");
 assert.ok(svg.includes("<image"),"letterhead must embed the emblem");
 assert.ok(svg.includes("data:image/png;base64,"),"letterhead must embed a PNG emblem");
 assert.ok(output.includes("async function loadLetterheadPng()"));
 assert.ok(output.includes("The approved 16 December IRPA letterhead could not be loaded."));
 assert.ok(output.includes("await loadLetterheadPng()"));
 assert.ok(output.includes("pdf.embedPng(await loadLetterheadPng())"));
 assert.ok(!component.includes("IRPA_LETTERHEAD_IMAGE_FALLBACK"));
 assert.ok(!component.includes("Image assets are decorative"));
});
test("all three institutional SVG identities embed the same valid PNG emblem",()=>{
 for(const path of ["public/assets/letterhead.svg","public/irpa-logo.svg","public/irpa-brand.svg"]){const svg=readFileSync(path,"utf8");const m=svg.match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/);assert.ok(m,path+" must embed the emblem");inspectPng(Buffer.from(m[1],"base64"),path);}
});
test("no source or public asset references the corrupt legacy JPG",()=>{
 for(const path of [...walk("public"),...walk("src")])if(/\.(svg|jsx|js|mjs|json|html|css)$/i.test(path))assert.doesNotMatch(readFileSync(path,"utf8"),/\/irpa-logo\.jpg/i,path);
});
