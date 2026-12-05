import {chromium} from "playwright";
import {spawn,spawnSync} from "node:child_process";
import {mkdir,writeFile} from "node:fs/promises";
const base="http://127.0.0.1:4174",email="irpa-browser-fixture-admin@example.test",password="FixtureOnly-Password-2026!";
const routes=["Dashboard","IT Operations","Role Descriptions","Job Description Administration","Induction and Orientation","Induction Applications","Board Members Registration","Members & Personnel","Invitations","Meetings","Resolutions","Voting","Actions","Documents","Policies and Strategic Plans","Signature Platform","Decisions","Risk Register","Authorization & Approvals","Employee Payments","Research, Statistics and Knowledge","Finance Portfolio","Procurement","Reports","Audit Trail","Grant Intelligence & Funding Opportunities","Communication & Media","GIS Mapping","Downloads","Settings","Add Administrator","Department and Archive Registry","Department Portal Builder","External Auditor Portal","Auditors & Special Invitees","Administrative Profiles & Archives","Meeting Room","Participants","My Documents","Department Documents","Shared With Me","Signing Workspace","Post-Signature Work","Final Archive","Upload Document","Retrieve Archived Documents"];
const run=(cmd,args,env=process.env)=>{const r=spawnSync(cmd,args,{stdio:"inherit",env});if(r.status!==0)throw Error(cmd+" failed: "+r.status);};
const md=v=>String(v??"").replace(/\|/g,"\\|").replace(/\r?\n/g," ");
async function ready(server){for(let i=0;i<60;i++){if(server.exitCode!==null)throw Error("Preview exited");try{if((await fetch(base)).ok)return;}catch{}await new Promise(r=>setTimeout(r,1000));}throw Error("Preview readiness timeout");}
async function gates(page){
 const env=page.getByRole("dialog",{name:"Data Environment Gate"});
 if(await env.count()&&await env.isVisible().catch(()=>false)){const t=env.getByRole("button",{name:/TRIAL DATA/});if(await t.count())await t.click();const b=env.getByRole("button",{name:/Enter Trial Data Gate/});if(await b.count())await b.click();}
 const field=page.locator("[data-irpa-field-gate]");
 if(await field.count()&&await field.isVisible().catch(()=>false)){const a=field.getByRole("radio",{name:/Documents, correspondence and files/}),b=field.getByRole("radio",{name:/Trial data/});if(await a.count())await a.check();if(await b.count())await b.check();const c=field.getByRole("button",{name:"Confirm environment and continue"});if(await c.count())await c.click();}
}
async function signIn(page){await page.goto(base+"/?adminModule=Dashboard");const e=page.locator('.auth-card input[type="email"]');if(await e.count()){await e.fill(email);await page.locator('.auth-card input[type="password"]').fill(password);await page.getByRole("button",{name:"Sign In Securely"}).click();}await page.locator(".topbar h2").waitFor({state:"visible",timeout:45000});await gates(page);}
async function sample(page,portal,scheme){
 return page.evaluate(({portal,scheme})=>{
  const parse=s=>{const m=String(s||"").match(/rgba?\(([^)]+)\)/i);if(!m)return null;const p=m[1].replace(/\//g," ").split(/[\s,]+/).filter(Boolean);if(p.length<3)return null;const c=x=>x.endsWith("%")?parseFloat(x)*2.55:parseFloat(x),a=p[3]===undefined?1:parseFloat(p[3]);return{r:c(p[0]),g:c(p[1]),b:c(p[2]),a};};
  const mix=(f,b)=>{const a=f.a,o=a+b.a*(1-a);return o?{r:(f.r*a+b.r*b.a*(1-a))/o,g:(f.g*a+b.g*b.a*(1-a))/o,b:(f.b*a+b.b*b.a*(1-a))/o,a:o}:{r:0,g:0,b:0,a:0};};
  const lum=c=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b);};
  const cr=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  const sel=e=>e.id?"#"+CSS.escape(e.id):e.tagName.toLowerCase()+(e.classList.length?"."+[...e.classList].slice(0,2).map(CSS.escape).join("."):"");
  const probe=document.createElement("span");probe.style.cssText="position:fixed;left:-9999px;background:Canvas";document.body.appendChild(probe);const canvas=parse(getComputedStyle(probe).backgroundColor)||{r:255,g:255,b:255,a:1};probe.remove();
  const rows=[],rules=[];
  for(const e of document.body.querySelectorAll("*")){
   if(["SCRIPT","STYLE","NOSCRIPT"].includes(e.tagName))continue;
   const txt=[...e.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent||"").join(" ").replace(/\s+/g," ").trim();
   if(!txt||!e.getClientRects().length)continue;const own=getComputedStyle(e);if(own.display==="none"||own.visibility==="hidden")continue;
   const chain=[];for(let n=e;n&&n.nodeType===1;n=n.parentElement)chain.unshift(n);
   let bg={...canvas},grad="",op=1,opInfo=[];
   for(const n of chain){const s=getComputedStyle(n),v=parseFloat(s.opacity||"1");op*=Number.isFinite(v)?v:1;if(v<.999)opInfo.push(sel(n)+"="+v.toFixed(2));if(s.backgroundImage&&s.backgroundImage!=="none")grad=(s.backgroundImage.includes("gradient")?"gradient ":"image ")+sel(n);const layer=parse(s.backgroundColor);if(layer&&layer.a>0)bg=mix(layer,bg);}
   const fgText=own.webkitTextFillColor&&own.webkitTextFillColor!=="currentColor"?own.webkitTextFillColor:own.color,fg=parse(fgText);if(fg&&fg.a<.999){op*=fg.a;opInfo.push("text alpha "+fg.a.toFixed(2));}
   let value=null,unknown=!fg?"unknown text colour":grad?"unknown "+grad:op<.999?"unknown opacity":"";
   if(fg&&!unknown)value=cr(fg,bg);
   const heading=document.querySelector(".topbar h2")?.textContent?.trim()||"heading unavailable";
   rows.push({portal,page:heading+" ["+scheme+"]",selector:sel(e)+' :: "'+txt.slice(0,48)+'"',fg:fgText,bg:grad?"UNKNOWN ("+grad+")":"rgb("+Math.round(bg.r)+","+Math.round(bg.g)+","+Math.round(bg.b)+")",value,unknown,op,opInfo:opInfo.join("; ")||"1.00"});
  }
  const scan=rs=>{for(const r of rs){if(r.cssRules){try{scan([...r.cssRules]);}catch{}}if(!r.style||!r.selectorText)continue;const f=parse(r.style.getPropertyValue("color")),b=parse(r.style.getPropertyValue("background-color"));if(f&&b&&f.a===1&&b.a===1&&cr(f,b)<=1.5)rules.push({selector:r.selectorText,color:r.style.getPropertyValue("color"),background:r.style.getPropertyValue("background-color"),ratio:cr(f,b)});}};
  for(const s of document.styleSheets){try{scan([...s.cssRules]);}catch{}}
  return{rows,rules,heading:document.querySelector(".topbar h2")?.textContent?.trim()||"",active:[...document.querySelectorAll("[data-active-portal-content],.content-area,.dashboard-content-area,.page")].some(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"&&(el.innerText||"").trim().length>0;})};
 },{portal,scheme});
}
async function main(){
 const env={...process.env,VITE_USE_FIREBASE_EMULATORS:"true"};run("npm",["run","build"],env);
 const server=spawn("npm",["run","preview","--","--host","127.0.0.1","--port","4174","--strictPort"],{env,stdio:"ignore"});
 const browser=await chromium.launch({headless:true}),rows=[],rules=[],issues=[];let visited=0;
 try{await ready(server);for(const scheme of ["light","dark"]){const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme});const page=await context.newPage();await page.route("**/*",r=>{const u=new URL(r.request().url());return["localhost","127.0.0.1"].includes(u.hostname)?r.continue():r.abort();});await signIn(page);
 for(const portal of routes){try{await page.goto(base+"/?adminModule="+encodeURIComponent(portal),{waitUntil:"domcontentloaded",timeout:45000});await gates(page);await page.waitForTimeout(250);const x=await sample(page,portal,scheme);visited++;rows.push(...x.rows);rules.push(...x.rules.map(r=>({...r,portal,scheme})));if(!x.active||!x.heading)issues.push(scheme+" / "+portal+": portal content or heading not visible");}catch(e){issues.push(scheme+" / "+portal+": "+(e.message||String(e)));}}
 await context.close();}}finally{await browser.close();server.kill("SIGTERM");}
 rows.sort((a,b)=>a.value===null?(b.value===null?0:1):b.value===null?-1:a.value-b.value);
 const low=rows.filter(x=>x.op<.75),near=rows.filter(x=>x.value!==null&&x.value<=1.5),unknown=rows.filter(x=>x.value===null);
 const out=["# Readability and contrast audit","","- Bundle: production Vite build, served through Vite preview","- Viewport: 390 × 844","- Colour schemes: light and dark","- Session: existing Firebase Emulator administrator fixture","- Routes visited: "+visited+" / "+(routes.length*2),"- Visible text elements measured: "+rows.length,"- Numeric contrast results: "+(rows.length-unknown.length),"- Unknown contrast (opacity/gradient/image/unparseable): "+unknown.length,"- Effective opacity below 0.75: "+low.length,"- Computed near-equal foreground/background pairs (≤1.5:1): "+near.length,"- CSS rules with explicit near-equal colour/background (≤1.5:1): "+rules.length,"","## Contrast results ranked worst first","","| Portal | Page | Selector | Text colour | Background | Contrast | Opacity |","|---|---|---|---|---|---:|---:|"];
 for(const x of rows)out.push("| "+[x.portal,x.page,x.selector,x.fg,x.bg,x.value===null?"Unknown ("+x.unknown+")":x.value.toFixed(2)+":1",x.op.toFixed(2)+(x.opInfo==="1.00"?"":" ("+x.opInfo+")")].map(md).join(" | ")+" |");
 out.push("","## Effective opacity below 0.75","");if(!low.length)out.push("None detected.");else for(const x of low)out.push("- "+md(x.portal+" / "+x.page+" / "+x.selector+" — "+x.op.toFixed(3)));
 out.push("","## Equal or near-equal foreground/background pairs","");if(!near.length)out.push("None detected.");else for(const x of near)out.push("- "+md(x.portal+" / "+x.page+" / "+x.selector+" — "+x.fg+" on "+x.bg+" ("+x.value.toFixed(2)+":1)"));
 out.push("","## CSS rules with explicit near-equal colours","");if(!rules.length)out.push("None detected.");else for(const x of rules)out.push("- "+md(x.portal+" ["+x.scheme+"] "+x.selector+" { color: "+x.color+"; background-color: "+x.background+" } "+x.ratio.toFixed(2)+":1"));
 out.push("","## Route coverage issues","");if(!issues.length)out.push("All requested routes exposed active portal content and a page heading.");else for(const x of issues)out.push("- "+md(x));
 out.push("","## Ten worst measured rows","");for(const x of rows.slice(0,10))out.push("- "+md(x.portal+" / "+x.page+" / "+x.selector+" — "+(x.value===null?x.unknown:x.value.toFixed(2)+":1")));
 out.push("","Audit only; no application CSS, tokens or runtime files changed.","");
 await mkdir("docs/reports",{recursive:true});await writeFile("docs/reports/readability-audit.md",out.join("\n"));
 console.log("READABILITY_AUDIT_SUMMARY "+JSON.stringify({viewport:"390x844",schemes:["light","dark"],routes:visited,expectedRoutes:routes.length*2,visibleTextElements:rows.length,numericContrastRows:rows.length-unknown.length,unknownContrastRows:unknown.length,opacityBelow075:low.length,nearEqualPairs:near.length,nearEqualCssRules:rules.length,routeIssues:issues.length}));
 console.log("READABILITY_AUDIT_WORST_10 "+JSON.stringify(rows.slice(0,10)));
 if(issues.length)console.log("READABILITY_AUDIT_ROUTE_ISSUES "+JSON.stringify(issues));
}
main().catch(e=>{console.error("READABILITY_AUDIT_FATAL",e.stack||e);process.exitCode=1;});
