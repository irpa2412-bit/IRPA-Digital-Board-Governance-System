import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';

const outDir='docs/contrast-baseline';
const shotDir=path.join(outDir,'screenshots');
fs.mkdirSync(shotDir,{recursive:true});
const baseUrl=process.env.CONTRAST_AUDIT_URL||'http://127.0.0.1:4173';
const report={generatedAt:new Date().toISOString(),baseUrl,authStub:{attempted:true,identity:'contrast-audit@example.invalid',role:'Administrator',method:'Firebase IndexedDB + local-persistence seed, mocked Identity Toolkit/Secure Token/Firestore and Cloudflare Worker API responses; no production credentials or data'},screensReached:[],screensNotReached:[],violations:[],errors:[]};

function walk(dir,exts,acc=[]) {
  if(!fs.existsSync(dir)) return acc;
  for(const ent of fs.readdirSync(dir,{withFileTypes:true})) {
    const p=path.join(dir,ent.name);
    if(ent.isDirectory()) walk(p,exts,acc);
    else if(exts.some(e=>ent.name.endsWith(e))) acc.push(p);
  }
  return acc;
}
const sourceFiles=walk('src',['.js','.jsx','.ts','.tsx']);
const pageFiles=sourceFiles.filter(p=>p.replaceAll('\\','/').startsWith('src/pages/'));
const source=sourceFiles.map(p=>fs.readFileSync(p,'utf8')).join('\n');
const apiKey=source.match(/VITE_FIREBASE_API_KEY\s*\|\|\s*['"]([^'"]+)['"]/)?.[1]||source.match(/AIza[0-9A-Za-z_-]{30,}/)?.[0]||'';
const projectId=source.match(/VITE_FIREBASE_PROJECT_ID\s*\|\|\s*['"]([^'"]+)['"]/)?.[1]||'irpa-digital-board-governance';
const routes=new Set(['/']);
for(const m of source.matchAll(/<Route\b[^>]*\bpath\s*=\s*['"]([^'"]+)['"]/g)) {
  const p=m[1].trim();
  if(p.startsWith('/')&&!p.includes(':')&&!p.includes('*')) routes.add(p);
}
const moduleCandidates=[...new Set([...source.matchAll(/active===["']([^"']+)["']&&</g)].map(match=>match[1]).filter(name=>name!=="Dashboard"))];
const candidates=[...routes].map(route=>({route,source:'router'}));
report.portalPageModules=pageFiles.length;
report.portalModulesDiscovered=moduleCandidates;
report.routerPathsDiscovered=[...routes];
report.candidateCount=candidates.length+moduleCandidates.length;
report.limits=['Portal modules are opened through the application's actual navigation controls; page-module filenames are not treated as URL routes.','Firestore mock returns empty query/document data to avoid exposing or depending on real records; screens requiring populated records may remain gated.','Contrast findings from axe-core are automated evidence, not a substitute for manual review of gradients, images, hover/focus states, and dynamic content.'];

let browser;
try {
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const page=await context.newPage();
  await page.addInitScript(({apiKey,projectId})=>{
    const now=Date.now();
    const payload={iss:'https://securetoken.google.com/'+(projectId||'audit-project'),aud:projectId||'audit-project',auth_time:Math.floor(now/1000),user_id:'contrast-audit-user',sub:'contrast-audit-user',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,email:'contrast-audit@example.invalid',email_verified:true,firebase:{identities:{email:['contrast-audit@example.invalid']},sign_in_provider:'custom'},admin:true,irpaRoles:['Administrator'],role:'Administrator',roles:['Administrator']};
    const enc=s=>btoa(unescape(encodeURIComponent(JSON.stringify(s)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
    const token=enc({alg:'none',typ:'JWT'})+'.'+enc(payload)+'.audit-signature';
    const user={uid:'contrast-audit-user',email:'contrast-audit@example.invalid',emailVerified:true,displayName:'Contrast Audit Fixture',isAnonymous:false,tenantId:null,providerData:[{providerId:'password',uid:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',email:'contrast-audit@example.invalid',phoneNumber:null,photoURL:null}],stsTokenManager:{refreshToken:'audit-refresh-token',accessToken:token,expirationTime:now+3600000},createdAt:String(now),lastLoginAt:String(now),apiKey,appName:'[DEFAULT]'};
    try {
      localStorage.setItem('irpa-contrast-audit-fixture',JSON.stringify({uid:user.uid,email:user.email,role:'Administrator',active:true}));
      sessionStorage.setItem('irpa-contrast-audit-session',JSON.stringify({authenticated:true,user}));
      if(apiKey) {
        const storageKey='firebase:authUser:'+apiKey+':[DEFAULT]';
        localStorage.setItem(storageKey,JSON.stringify(user));
        const request=indexedDB.open('firebaseLocalStorageDb',1);
        request.onupgradeneeded=()=>{const database=request.result;if(!database.objectStoreNames.contains('firebaseLocalStorage'))database.createObjectStore('firebaseLocalStorage',{keyPath:'fbase_key'});};
        request.onsuccess=()=>{try{const database=request.result;const transaction=database.transaction('firebaseLocalStorage','readwrite');transaction.objectStore('firebaseLocalStorage').put({fbase_key:storageKey,value:user});}catch{}};
      }
      sessionStorage.setItem('irpaDataEnvironment','TRIAL');
      window.__IRPA_CONTRAST_AUDIT__={enabled:true,user,projectId,fixtureOnly:true};
    } catch {}
  },{apiKey,projectId});
  await page.route(/identitytoolkit\.googleapis\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({localId:'contrast-audit-user',email:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',idToken:'audit-token',refreshToken:'audit-refresh-token',expiresIn:'3600',registered:true})}));
  const auditToken=(()=>{const enc=s=>Buffer.from(JSON.stringify(s)).toString('base64url');return enc({alg:'none',typ:'JWT'})+'.'+enc({iss:'https://securetoken.google.com/'+(projectId||'audit-project'),aud:projectId||'audit-project',sub:'contrast-audit-user',user_id:'contrast-audit-user',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600,email:'contrast-audit@example.invalid',email_verified:true,admin:true,irpaRoles:['Administrator']})+'.fixture';})();
  await page.route(/securetoken\.googleapis\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({access_token:auditToken,expires_in:'3600',token_type:'Bearer',refresh_token:'audit-refresh-token',user_id:'contrast-audit-user',project_id:projectId})}));
  await page.route(/\/api\//,async route=>{const url=new URL(route.request().url());if(url.pathname.endsWith('/api/auth/login-context'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,uid:'contrast-audit-user',roles:['Administrator'],authorities:['Administrator'],admin:{active:true},administrator:{active:true},identityResolution:'CONTRAST_AUDIT_FIXTURE'})});return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,items:[],records:[],data:[],total:0})});});
  await page.route(/firestore\.googleapis\.com/,async route=>{const url=new URL(route.request().url());const path=decodeURIComponent(url.pathname);if(path.endsWith('/documents/adminProfiles/contrast-audit-user'))return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({name:'projects/'+projectId+'/databases/(default)/documents/adminProfiles/contrast-audit-user',fields:{uid:{stringValue:'contrast-audit-user'},email:{stringValue:'contrast-audit@example.invalid'},role:{stringValue:'Administrator'},active:{booleanValue:true}}})});if(path.includes(':runQuery')||route.request().method()==='POST')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({documents:[],readTime:new Date().toISOString()})});return route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:404,status:'NOT_FOUND',message:'No synthetic audit record'}})});});
  await page.route(/firebasestorage\.googleapis\.com/,route=>route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:404,message:'No audit fixture object'}})}));

  let rootReady=false;
  try {
    const seedUser={uid:'contrast-audit-user',email:'contrast-audit@example.invalid',emailVerified:true,displayName:'Contrast Audit Fixture',isAnonymous:false,tenantId:null,providerData:[{providerId:'password',uid:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',email:'contrast-audit@example.invalid',phoneNumber:null,photoURL:null}],stsTokenManager:{refreshToken:'audit-refresh-token',accessToken:auditToken,expirationTime:Date.now()+3600000},createdAt:String(Date.now()),lastLoginAt:String(Date.now()),apiKey,appName:'[DEFAULT]'};
    const seedHtml='<html><body><script>const user='+JSON.stringify(seedUser)+';const key="firebase:authUser:"+user.apiKey+":[DEFAULT]";const open=indexedDB.open("firebaseLocalStorageDb",1);open.onupgradeneeded=()=>{if(!open.result.objectStoreNames.contains("firebaseLocalStorage"))open.result.createObjectStore("firebaseLocalStorage",{keyPath:"fbase_key"});};open.onsuccess=()=>{const db=open.result;const tx=db.transaction("firebaseLocalStorage","readwrite");tx.objectStore("firebaseLocalStorage").put({fbase_key:key,value:user});tx.oncomplete=()=>{localStorage.setItem(key,JSON.stringify(user));sessionStorage.setItem("irpaDataEnvironment","TRIAL");location.replace("/")};};</script></body></html>';
    await page.route('**/__contrast_audit_seed__',route=>route.fulfill({status:200,contentType:'text/html',body:seedHtml}));
    await page.goto(new URL('/__contrast_audit_seed__',baseUrl).toString(),{waitUntil:'domcontentloaded',timeout:15000});
    await page.waitForURL(url=>new URL(url).pathname==='/',{timeout:10000});
    await page.waitForTimeout(5000);
    const rootText=(await page.locator('#root').innerText({timeout:4000}).catch(()=>'' )).trim();
    const rootUrl=new URL(page.url()).pathname;
    rootReady=Boolean(rootText);
    if(rootReady) {
      await page.screenshot({path:path.join(shotDir,'00-entry-screen.png'),fullPage:true,timeout:15000});
      report.screensReached.push({screen:'Entry / initial application screen',route:'/',actualPath:rootUrl,reason:'Application root rendered with audit fixture session',screenshot:'screenshots/00-entry-screen.png'});
      await page.addScriptTag({content:axe.source});
      const result=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
      for(const v of result.violations) report.violations.push({route:'/',id:v.id,impact:v.impact,description:v.description,help:v.help,nodes:v.nodes.length,targets:v.nodes.slice(0,30).map(n=>({target:n.target,summary:n.failureSummary}))});
    } else report.errors.push('The root page loaded but #root contained no rendered text.');
  } catch(e) { report.errors.push('Root navigation failed: '+String(e.message||e)); }

  let index=0;
  for(const candidate of candidates) {
    if(candidate.route==='/') continue;
    index++;
    const label=candidate.module?path.basename(candidate.module):candidate.route;
    const safe=String(label).replace(/[^a-z0-9_-]+/gi,'-').slice(0,70)||'screen';
    try {
      await page.goto(new URL(candidate.route,baseUrl).toString(),{waitUntil:'domcontentloaded',timeout:9000});
      await page.waitForTimeout(650);
      const actualPath=new URL(page.url()).pathname;
      const body=(await page.locator('#root').innerText({timeout:2500}).catch(()=>'' )).trim();
      const loginVisible=/(sign in|log in|email address|password)/i.test(body)&&/(login|sign-in|auth)/i.test(actualPath+' '+body.slice(0,300));
      const notFound=/(page not found|404 not found|no route matches)/i.test(body);
      if(body&&actualPath===candidate.route&&!notFound&&!loginVisible) {
        const shot='screenshots/'+String(index).padStart(3,'0')+'-'+safe+'.png';
        await page.screenshot({path:path.join(outDir,shot),fullPage:true,timeout:12000}).catch(e=>report.errors.push('Screenshot '+candidate.route+': '+e.message));
        await page.addScriptTag({content:axe.source});
        const result=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
        for(const v of result.violations) report.violations.push({route:candidate.route,id:v.id,impact:v.impact,description:v.description,help:v.help,nodes:v.nodes.length,targets:v.nodes.slice(0,30).map(n=>({target:n.target,summary:n.failureSummary}))});
        report.screensReached.push({screen:label,route:candidate.route,actualPath,screenshot:shot,source:candidate.source});
      } else {
        let reason=!body?'No rendered #root content':actualPath!==candidate.route?'Redirected to '+actualPath:(notFound?'Route rendered a not-found state':(loginVisible?'Authentication gate remained visible despite audit fixture':'Route did not render a verifiable screen'));
        report.screensNotReached.push({screen:label,route:candidate.route,reason,source:candidate.source});
      }
    } catch(e) {
      report.screensNotReached.push({screen:label,route:candidate.route,reason:'Navigation/test error: '+String(e.message||e).slice(0,400),source:candidate.source});
    }
  }
  if(rootReady && !/email address|sign in securely/i.test((await page.locator('#root').innerText().catch(()=>'')))) {
    let moduleIndex=0;
    for(const moduleName of moduleCandidates) {
      moduleIndex++;
      const safe=String(moduleName).replace(/[^a-z0-9_-]+/gi,'-').slice(0,70)||'portal';
      try {
        const navButton=page.locator('button').filter({hasText:moduleName}).first();
        if(!(await navButton.isVisible().catch(()=>false))) {
          report.screensNotReached.push({screen:moduleName,route:'app-navigation:'+moduleName,reason:'Module navigation control is not available to the synthetic Administrator fixture',source:'app-navigation'});
          continue;
        }
        await navButton.click({timeout:2500});
        await page.waitForTimeout(500);
        const body=(await page.locator('#root').innerText({timeout:2500}).catch(()=>'' )).trim();
        if(!body || /email address|sign in securely/i.test(body.slice(0,400))) {
          report.screensNotReached.push({screen:moduleName,route:'app-navigation:'+moduleName,reason:'Authentication or authority gate remained visible',source:'app-navigation'});
          continue;
        }
        const shot='screenshots/'+String(100+moduleIndex).padStart(3,'0')+'-'+safe+'.png';
        await page.screenshot({path:path.join(outDir,shot),fullPage:true,timeout:12000}).catch(e=>report.errors.push('Screenshot '+moduleName+': '+e.message));
        await page.addScriptTag({content:axe.source});
        const result=await page.evaluate(async()=>await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
        for(const v of result.violations) report.violations.push({route:'app-navigation:'+moduleName,id:v.id,impact:v.impact,description:v.description,help:v.help,nodes:v.nodes.length,targets:v.nodes.slice(0,30).map(n=>({target:n.target,summary:n.failureSummary}))});
        report.screensReached.push({screen:moduleName,route:'app-navigation:'+moduleName,actualPath:new URL(page.url()).pathname,screenshot:shot,source:'app-navigation'});
      } catch(e) {
        report.screensNotReached.push({screen:moduleName,route:'app-navigation:'+moduleName,reason:'Navigation/test error: '+String(e.message||e).slice(0,400),source:'app-navigation'});
      }
    }
  } else {
    for(const moduleName of moduleCandidates) report.screensNotReached.push({screen:moduleName,route:'app-navigation:'+moduleName,reason:'Synthetic Firebase fixture did not establish an authenticated portal session',source:'app-navigation'});
  }
  await context.close();
} catch(e) {
  report.errors.push('Browser launch or audit setup failed: '+String(e.message||e));
  for(const c of candidates) if(c.route!=='/') report.screensNotReached.push({screen:c.module?path.basename(c.module):c.route,route:c.route,reason:'Audit setup failed before navigation: '+String(e.message||e),source:c.source});
} finally {
  if(browser) await browser.close().catch(()=>{});
}
report.reachedCount=report.screensReached.length;
report.notReachedCount=report.screensNotReached.length;
report.violationCount=report.violations.length;
report.axeNodeCount=report.violations.reduce((n,v)=>n+v.nodes,0);
fs.writeFileSync(path.join(outDir,'axe-audit.json'),JSON.stringify(report,null,2)+'\n');
const reachedRows=report.screensReached.map(s=>'| '+s.screen+' | '+s.route+' | reached | '+(s.screenshot||'—')+' |');
const notRows=report.screensNotReached.map(s=>'| '+s.screen+' | '+s.route+' | '+s.reason.replace(/\|/g,'\\|')+' |');
const violationRows=report.violations.map(v=>'| '+v.route+' | '+v.id+' | '+(v.impact||'unknown')+' | '+v.nodes+' | '+v.help.replace(/\|/g,'\\|')+' |');
const md=['# Playwright + axe-core contrast baseline','','Generated: '+report.generatedAt,'','- Page modules discovered: **'+report.portalPageModules+'**','- Router paths discovered: **'+report.routerPathsDiscovered.length+'**','- Portal modules discovered: **'+report.portalModulesDiscovered.length+'**\n- Portal modules discovered: **'+report.portalModulesDiscovered.length+'**','- Candidate screens tested: **'+report.candidateCount+'**','- Screens reached: **'+report.reachedCount+'**','- Screens not reached: **'+report.notReachedCount+'**','- axe violations: **'+report.violationCount+'**','- Affected axe nodes (capped at 30 targets per violation in JSON): **'+report.axeNodeCount+'**','', '## Authentication and fixtures','',report.authStub.method,'','This is a synthetic browser fixture only. It does not authenticate against production or prove server-side authorization. Firestore and Cloudflare Worker calls are intercepted and return synthetic fixtures; data-dependent screens may remain gated.','', '## Screens reached','','| Screen | Route | Result | Screenshot |','|---|---|---|---|',...reachedRows,'','## Screens not reached','','| Screen | Route | Reason |','|---|---|---|',...notRows,'','## axe-core findings','','| Route | Rule | Impact | Nodes | Help |','|---|---|---|---:|---|',...violationRows,'','## Errors and manual-review limitations','',...report.errors.map(e=>'- '+e),...report.limits.map(e=>'- '+e),''].join('\n');
fs.writeFileSync(path.join(outDir,'axe-audit.md'),md);
console.log('Axe audit: reached '+report.reachedCount+', not reached '+report.notReachedCount+', violations '+report.violationCount);
