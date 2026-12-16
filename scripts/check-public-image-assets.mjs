import { readdirSync, readFileSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join, extname } from "node:path";
const failures=[];
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
function validatePng(bytes,label,requireLogoRange=false){
 if(bytes.length<45||!bytes.subarray(0,8).equals(PNG)||bytes.toString("ascii",12,16)!=="IHDR"){failures.push(label+": invalid PNG signature/IHDR");return;}
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),depth=bytes[24],color=bytes[25];
 if(requireLogoRange&&(width<200||width>320||height<220||height>360))failures.push(label+": logo dimensions outside accepted range");
 const channels=({2:3,3:1,4:2,6:4})[color];
 if(!channels||![1,2,4,8,16].includes(depth)){failures.push(label+": unsupported PNG pixel format");return;}
 let offset=8,parts=[],iend=false;
 while(offset+12<=bytes.length){const len=bytes.readUInt32BE(offset),type=bytes.toString("ascii",offset+4,offset+8);if(offset+12+len>bytes.length){failures.push(label+": truncated PNG chunk");return;}if(type==="IDAT")parts.push(bytes.subarray(offset+8,offset+8+len));if(type==="IEND"){iend=true;break;}offset+=12+len;}
 try{if(!iend||!parts.length)throw new Error("missing IDAT/IEND");const raw=inflateSync(Buffer.concat(parts));const row=Math.ceil(width*channels*depth/8);if(raw.length!==(row+1)*height)throw new Error("decoded dimensions mismatch");for(let y=0;y<height;y++)if(raw[y*(row+1)]>4)throw new Error("invalid scanline filter");}
 catch(e){failures.push(label+": PNG decode failed: "+e.message);}
}
function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){const p=join(dir,e.name);if(e.isDirectory())walk(p);else{const ext=extname(e.name).toLowerCase(),bytes=readFileSync(p);if(ext===".png")validatePng(bytes,p,p==="public/irpa-logo.png");if(ext===".jpg"||ext===".jpeg")if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)failures.push(p+": invalid JPEG signature");if(ext===".svg"){const s=bytes.toString("utf8");for(const m of s.matchAll(/data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]+)/g)){const b=Buffer.from(m[2].replace(/\s/g,""),"base64");if(m[1]==="png")validatePng(b,p+" embedded PNG");else if(b.length<3||b[0]!==255||b[1]!==216||b[2]!==255)failures.push(p+": invalid embedded JPEG");}}}}}
walk("public");
if(!existsSync("public/irpa-logo.png"))failures.push("public/irpa-logo.png: required official logo missing");
if(failures.length){console.error(failures.join("\n"));process.exit(1);}
console.log("PUBLIC_IMAGE_ASSETS_VALID");