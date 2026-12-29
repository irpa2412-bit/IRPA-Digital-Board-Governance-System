import fs from "node:fs";
import path from "node:path";
import {inflateSync} from "node:zlib";

const output=path.resolve(process.cwd(),"artifacts/independent-visual-readability");
export const failures=[];
export const coverage=[];
export const blockedRequests=[];

function decodePng(buffer){
 let offset=8,width=0,height=0,channels=0,colorType=0,depth=0,interlace=0;const parts=[];
 while(offset<buffer.length){
  const length=buffer.readUInt32BE(offset),type=buffer.toString("ascii",offset+4,offset+8),data=buffer.subarray(offset+8,offset+8+length);offset+=length+12;
  if(type==="IHDR"){width=data.readUInt32BE(0);height=data.readUInt32BE(4);depth=data[8];colorType=data[9];channels=colorType===2?3:colorType===6?4:0;interlace=data[12]}
  if(type==="IDAT")parts.push(data);if(type==="IEND")break;
 }
 if(depth!==8||![3,4].includes(channels)||interlace)throw new Error("Rendered screenshot PNG format is unsupported.");
 const stride=width*channels,raw=inflateSync(Buffer.concat(parts)),pixels=Buffer.alloc(height*stride);let cursor=0;
 for(let y=0;y<height;y++){const filter=raw[cursor++];for(let x=0;x<stride;x++){
  const value=raw[cursor++],left=x>=channels?pixels[y*stride+x-channels]:0,up=y?pixels[(y-1)*stride+x]:0,upperLeft=y&&x>=channels?pixels[(y-1)*stride+x-channels]:0;let decoded=value;
  if(filter===1)decoded=(value+left)&255;else if(filter===2)decoded=(value+up)&255;else if(filter===3)decoded=(value+Math.floor((left+up)/2))&255;else if(filter===4){const p=left+up-upperLeft,pa=Math.abs(p-left),pb=Math.abs(p-up),pc=Math.abs(p-upperLeft);decoded=(value+(pa<=pb&&pa<=pc?left:pb<=pc?up:upperLeft))&255}else if(filter!==0)throw new Error("Unsupported PNG filter.");
  pixels[y*stride+x]=decoded;
 }}return{width,height,channels,stride,pixels};
}
function cssRgb(value){
 const text=String(value||"").trim(),hex=text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
 if(hex){const raw=hex[1].length===3?[...hex[1]].map(x=>x+x).join(""):hex[1];return[0,2,4].map(i=>parseInt(raw.slice(i,i+2),16)).concat(1)}
 const m=text.match(/^rgba?\(\s*([\d.]+%?)[, ]+([\d.]+%?)[, ]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);if(!m)return null;
 const rgb=m.slice(1,4).map(v=>v.endsWith("%")?Math.round(parseFloat(v)*2.55):parseFloat(v)),a=m[4]===undefined?1:m[4].endsWith("%")?parseFloat(m[4])/100:parseFloat(m[4]);return[...rgb,Math.max(0,Math.min(1,a))];
}
function luminance(rgb){const v=rgb.slice(0,3).map(n=>{const c=n/255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]}
function contrast(a,b){const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
function composite(fg,bg,alpha){const a=Math.max(0,Math.min(1,alpha*(fg[3]??1)));return fg.slice(0,3).map((v,i)=>Math.round(v*a+bg[i]*(1-a)))}
function sampleBackground(image,rect){
 const x0=Math.max(0,Math.floor(rect.x)),y0=Math.max(0,Math.floor(rect.y)),x1=Math.min(image.width,Math.ceil(rect.x+rect.width)),y1=Math.min(image.height,Math.ceil(rect.y+rect.height));
 if(x1<=x0||y1<=y0)return null;const counts=new Map(),sx=Math.max(1,Math.floor((x1-x0)/180)),sy=Math.max(1,Math.floor((y1-y0)/90));
 for(let y=y0;y<y1;y+=sy)for(let x=x0;x<x1;x+=sx){const i=y*image.stride+x*image.channels,k=[image.pixels[i],image.pixels[i+1],image.pixels[i+2]].join(",");counts.set(k,(counts.get(k)||0)+1)}
 const common=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0];return common?common.split(",").map(Number):null;
}
function elementKey(e){return[e.selector,e.text,Math.round(e.rect.x),Math.round(e.rect.y),Math.round(e.rect.width),Math.round(e.rect.height)].join("|")}
function stateFailure(ctx,state,element,reason,ratio=null){failures.push({role:ctx.role,fixture:ctx.fixture||"",portal:ctx.portal,screen:ctx.portal,viewport:ctx.viewport,theme:ctx.theme,state,element:element.selector+" "+element.text,ratio,reason,screenshot:null})}
async function measureViewport(page,ctx,state){
 const image=decodePng(await page.screenshot({fullPage:false}));
 const elements=await page.evaluate(()=>{
  const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth};
  const selector=e=>e.id?"#"+e.id:e.tagName.toLowerCase()+"."+String(e.className||"").toString().trim().split(/\s+/).filter(Boolean).slice(0,2).join(".");
  const opacity=e=>{let a=1;for(let p=e;p;p=p.parentElement)a*=Math.max(0,Math.min(1,parseFloat(getComputedStyle(p).opacity)||0));return a};
  const clipped=e=>{const r=e.getBoundingClientRect(),out=[];for(let p=e.parentElement;p;p=p.parentElement){const s=getComputedStyle(p),b=p.getBoundingClientRect();if(/hidden|clip|auto|scroll/.test(s.overflowX+" "+s.overflowY)&&(r.left<b.left||r.top<b.top||r.right>b.right||r.bottom>b.bottom))out.push({x:b.x,y:b.y,w:b.width,h:b.height})}return out};
  const result=[];
  for(const e of document.querySelectorAll("body *")){if(e.children.length||!e.textContent.trim()||!visible(e))continue;const r=e.getBoundingClientRect(),s=getComputedStyle(e),hit=document.elementFromPoint(Math.max(0,Math.min(innerWidth-1,r.left+r.width/2)),Math.max(0,Math.min(innerHeight-1,r.top+r.height/2)));result.push({text:e.textContent.trim().slice(0,120),selector:selector(e),rect:{x:r.x,y:r.y,width:r.width,height:r.height},font:parseFloat(s.fontSize)||0,weight:parseInt(s.fontWeight,10)||400,color:s.color,backgroundColor:s.backgroundColor,alpha:opacity(e),clipped:clipped(e),hit:!!hit&&(hit===e||e.contains(hit)||hit.contains(e)),viewportWidth:innerWidth})}
  for(const e of document.querySelectorAll("input[placeholder],textarea[placeholder]")){if(!visible(e)||String(e.value||"")!=="")continue;const r=e.getBoundingClientRect(),s=getComputedStyle(e),p=getComputedStyle(e,"::placeholder"),hit=document.elementFromPoint(Math.max(0,Math.min(innerWidth-1,r.left+r.width/2)),Math.max(0,Math.min(innerHeight-1,r.top+r.height/2)));result.push({text:String(e.placeholder||"").slice(0,120),selector:selector(e)+"::placeholder",rect:{x:r.x,y:r.y,width:r.width,height:r.height},font:parseFloat(p.fontSize||s.fontSize)||0,weight:parseInt(p.fontWeight||s.fontWeight,10)||400,color:p.color,backgroundColor:s.backgroundColor,alpha:opacity(e)*(parseFloat(p.opacity)||1),clipped:clipped(e),hit:!!hit&&(hit===e||hit.contains(e)),viewportWidth:innerWidth,placeholder:true})}
  return result;
 });
 const bad=[];
 for(const e of elements){const bg=sampleBackground(image,e.rect)||cssRgb(e.backgroundColor),fg=cssRgb(e.color);if(!bg||!fg){bad.push({element:e,ratio:null,reason:"Rendered foreground or background pixels could not be measured."});continue}
  const ratio=contrast(composite(fg,bg,e.alpha),bg),large=e.font>=24||(e.font>=18.66&&e.weight>=700),why=[];
  if(ratio<(large?3:4.5))why.push("contrast "+ratio.toFixed(2)+":1 below "+(large?"3:1":"4.5:1"));if(e.font<12)why.push("text smaller than 12px");
  if(e.rect.x<0||e.rect.x+e.rect.width>e.viewportWidth)why.push("horizontal off-screen overflow");if(e.clipped.length)why.push("clipped by overflow ancestor");if(!e.hit)why.push("obscured by another element");
  if(why.length)bad.push({element:e,ratio:+ratio.toFixed(2),reason:why.join("; ")});
 }
 for(const item of bad)stateFailure(ctx,state,item.element,item.reason,item.ratio);
 return{elements,bad};
}
async function scanNormal(page,ctx){
 const viewport=page.viewportSize()||{width:1280,height:800},height=await page.evaluate(()=>Math.max(document.documentElement.scrollHeight,document.body?.scrollHeight||0,innerHeight)),step=Math.max(320,Math.floor(viewport.height*.78)),positions=[],all=new Map();
 for(let y=0;y<height;y+=step)positions.push(y);const max=Math.max(0,height-viewport.height);if(!positions.includes(max))positions.push(max);
 for(const y of positions){await page.evaluate(position=>window.scrollTo(0,position),y);await page.waitForTimeout(40);const m=await measureViewport(page,ctx,"normal");for(const e of m.elements)all.set(elementKey(e),e)}
 const containers=await page.evaluate(()=>{const found=[];[...document.querySelectorAll("body *")].forEach((e,index)=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();if(r.width>0&&r.height>0&&e.clientHeight>0&&e.scrollHeight>e.clientHeight+40&&/(auto|scroll)/.test(s.overflowY)&&r.bottom>0&&r.top<innerHeight){e.setAttribute("data-irpa-visual-audit-scroll",String(index));found.push({index,height:e.scrollHeight})}});return found.slice(0,12)});
 for(const box of containers){const locator=page.locator('[data-irpa-visual-audit-scroll="'+box.index+'"]'),step=Math.max(240,Math.floor(viewport.height*.7));for(let y=0;y<box.height;y+=step){await locator.evaluate((e,pos)=>{e.scrollTop=pos},y);await page.waitForTimeout(30);const m=await measureViewport(page,ctx,"normal-scroll-container");for(const e of m.elements)all.set(elementKey(e),e)}await locator.evaluate(e=>{e.scrollTop=0}).catch(()=>{})}
 await page.evaluate(()=>{document.querySelectorAll("[data-irpa-visual-audit-scroll]").forEach(e=>e.removeAttribute("data-irpa-visual-audit-scroll"));window.scrollTo(0,0)});
 return[...all.values()];
}
async function firstUsable(page,selector,excludeNavigation=false){
 const list=page.locator(selector),count=await list.count();for(let i=0;i<count;i++){const item=list.nth(i);if(!await item.isVisible().catch(()=>false)||await item.isDisabled().catch(()=>false))continue;if(excludeNavigation&&await item.evaluate(e=>!!e.closest(".desktop-webapp-navigation-roller,.mobile-global-nav")).catch(()=>true))continue;return item}return null;
}
async function firstHoverable(page,selector){
 const list=page.locator(selector),count=await list.count();
 for(let i=0;i<count;i++){
  const item=list.nth(i);
  if(!await item.isVisible().catch(()=>false)||await item.isDisabled().catch(()=>false))continue;
  const receivesPointer=await item.evaluate(element=>{
   const rect=element.getBoundingClientRect();
   if(rect.width<=0||rect.height<=0)return false;
   const x=Math.min(window.innerWidth-1,Math.max(0,rect.left+rect.width/2));
   const y=Math.min(window.innerHeight-1,Math.max(0,rect.top+rect.height/2));
   const hit=document.elementFromPoint(x,y);
   return Boolean(hit&&(hit===element||element.contains(hit)));
  }).catch(()=>false);
  if(receivesPointer)return item;
 }
 return null;
}
async function markState(ctx,state,status,reason=""){ctx.stateCoverage[state]=status;if(status==="failed")failures.push({role:ctx.role,fixture:ctx.fixture||"",portal:ctx.portal,screen:ctx.portal,viewport:ctx.viewport,theme:ctx.theme,state,element:"interaction-state",ratio:null,reason,screenshot:null})}
export async function inspectPage(page,ctx){
 await page.evaluate(()=>document.querySelectorAll("[data-irpa-visual-audit-marker]").forEach(e=>e.remove()));
 const original=await page.evaluate(()=>({x:scrollX,y:scrollY})),audit={...ctx,stateCoverage:{}},normalElements=await scanNormal(page,audit);
 await markState(audit,"normal","tested");
 const hover=await firstHoverable(page,"button:visible:not(:disabled),a:visible[href],[role=button]:visible:not([aria-disabled=true])");
 if(hover){try{await hover.hover({timeout:1500});await page.waitForTimeout(50);await measureViewport(page,audit,"hover");await markState(audit,"hover","tested")}catch(e){await markState(audit,"hover","failed","Could not render hover state: "+e.message)}}else await markState(audit,"hover","not-present");
 const focus=await firstUsable(page,"button:visible:not(:disabled),a:visible[href],input:visible:not(:disabled),select:visible:not(:disabled),textarea:visible:not(:disabled),[tabindex]:visible:not([tabindex='-1'])");
 if(focus){try{await focus.focus({timeout:1500});await page.waitForTimeout(40);await measureViewport(page,audit,"focus");await markState(audit,"focus","tested")}catch(e){await markState(audit,"focus","failed","Could not render focus state: "+e.message)}}else await markState(audit,"focus","not-present");
 const select=await firstUsable(page,"select:visible",true),checkable=select?null:await firstUsable(page,"input[type=checkbox]:visible:not(:disabled),input[type=radio]:visible:not(:disabled)",true);
 if(select){try{const options=await select.locator("option").evaluateAll(es=>es.map(e=>({value:e.value,disabled:e.disabled}))),current=await select.inputValue(),next=options.find(o=>!o.disabled&&o.value!==current);if(next){await select.selectOption(next.value);await page.waitForTimeout(40);await measureViewport(page,audit,"selected");await markState(audit,"selected","tested");await markState(audit,"dropdown","tested");await select.selectOption(current).catch(()=>{})}else{await markState(audit,"selected","not-present");await markState(audit,"dropdown","not-present")}}catch(e){await markState(audit,"selected","failed","Could not render selected option: "+e.message);await markState(audit,"dropdown","failed","Could not render dropdown: "+e.message)}}
 else if(checkable){try{const checked=await checkable.isChecked();await checkable.setChecked(!checked);await page.waitForTimeout(40);await measureViewport(page,audit,"selected");await markState(audit,"selected","tested");await markState(audit,"dropdown","not-present");await checkable.setChecked(checked).catch(()=>{})}catch(e){await markState(audit,"selected","failed","Could not render selected control: "+e.message);await markState(audit,"dropdown","not-present")}}
 else{await markState(audit,"selected","not-present");await markState(audit,"dropdown","not-present")}
 const disabled=page.locator("button:visible:disabled,input:visible:disabled,select:visible:disabled,textarea:visible:disabled,[aria-disabled=true]:visible");
 if(await disabled.count()){await measureViewport(page,audit,"disabled");await markState(audit,"disabled","tested")}else await markState(audit,"disabled","not-present");
 const placeholder=await firstUsable(page,"input[placeholder]:visible,textarea[placeholder]:visible");
 if(placeholder){try{const value=await placeholder.inputValue().catch(()=>"");if(value)await placeholder.fill("");await page.waitForTimeout(30);await measureViewport(page,audit,"placeholder");await markState(audit,"placeholder","tested");if(value)await placeholder.fill(value).catch(()=>{})}catch(e){await markState(audit,"placeholder","failed","Could not render placeholder: "+e.message)}}else await markState(audit,"placeholder","not-present");
 const email=await firstUsable(page,'input[type="email"]:visible:not(:disabled)'),required=email?null:await firstUsable(page,"input[required]:visible:not(:disabled),textarea[required]:visible:not(:disabled)");
 if(email||required){const field=email||required;try{const value=await field.inputValue().catch(()=>"");if(email)await field.fill("not-an-email");else if(value)await field.fill("");await field.evaluate(e=>e.blur());await field.evaluate(e=>{if(e.form&&!e.form.checkValidity())e.form.reportValidity()});await page.waitForTimeout(40);await measureViewport(page,audit,"error");await markState(audit,"error","tested");await field.fill(value).catch(()=>{})}catch(e){await markState(audit,"error","failed","Could not render validation state: "+e.message)}}else await markState(audit,"error","not-present");
 const popup=await firstUsable(page,'button[aria-haspopup="dialog"]:visible,button[aria-haspopup="menu"]:visible,[role="button"][aria-haspopup]:visible');
 if(popup){try{await popup.click({timeout:1500});await page.waitForTimeout(60);await measureViewport(page,audit,"popup");await markState(audit,"popup","tested");await page.keyboard.press("Escape").catch(()=>{})}catch(e){await markState(audit,"popup","failed","Could not open and inspect popup: "+e.message)}}else await markState(audit,"popup","not-present");
 const forms=page.locator("form:visible,input:visible,select:visible,textarea:visible");await markState(audit,"form",await forms.count()?"tested":"not-present");
 await page.evaluate(({x,y})=>window.scrollTo(x,y),original);
 const key=(ctx.role+"_"+(ctx.fixture||"")+"_"+ctx.portal+"_"+ctx.viewport+"_"+ctx.theme).replace(/[^a-z0-9_-]/gi,"_");fs.mkdirSync(output,{recursive:true});
 const pageFailures=failures.filter(f=>f.role===ctx.role&&(f.fixture||"")===(ctx.fixture||"")&&f.portal===ctx.portal&&f.viewport===ctx.viewport&&f.theme===ctx.theme&&!f.screenshot);
 if(pageFailures.length){
  await page.evaluate(rows=>rows.forEach(row=>{if(row.element==="interaction-state"){const banner=document.createElement("div");banner.textContent="VISUAL AUDIT FAIL: "+row.reason;banner.setAttribute("data-irpa-visual-audit-marker","true");banner.style.cssText="position:fixed;z-index:2147483647;top:4px;left:4px;right:4px;padding:10px;background:#b00020;color:#fff;border:3px solid #fff;font:bold 14px sans-serif";document.body.append(banner);return}
   const text=row.element.split(" ").slice(1).join(" "),element=[...document.querySelectorAll("body *")].find(e=>e.children.length===0&&e.textContent.trim().slice(0,120)===text);if(!element)return;const r=element.getBoundingClientRect(),m=document.createElement("div");m.setAttribute("data-irpa-visual-audit-marker","true");m.style.cssText="position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #ff1744;background:rgba(255,23,68,.12);left:"+r.left+"px;top:"+r.top+"px;width:"+r.width+"px;height:"+r.height+"px";document.body.append(m)}),pageFailures);
  await page.screenshot({path:path.join(output,key+"-FAIL.png")});
 }else await page.screenshot({path:path.join(output,key+"-PASS.png")});
 for(const failure of pageFailures)failure.screenshot=key+(pageFailures.length?"-FAIL.png":"-PASS.png");
 await page.evaluate(()=>document.querySelectorAll("[data-irpa-visual-audit-marker]").forEach(e=>e.remove()));
 coverage.push({role:ctx.role,fixture:ctx.fixture||"",portal:ctx.portal,viewport:ctx.viewport,theme:ctx.theme,elements:normalElements.length,states:audit.stateCoverage,screenshot:key+(pageFailures.length?"-FAIL.png":"-PASS.png")});
 return normalElements;
}
