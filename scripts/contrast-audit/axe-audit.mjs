import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';

const outDir='docs/contrast-baseline';
const shotDir=path.join(outDir,'screenshots');
fs.mkdirSync(shotDir,{recursive:true});
const baseUrl=process.env.CONTRAST_AUDIT_URL||'http://127.0.0.1:4173';
const report={generatedAt:new Date().toISOString(),baseUrl,authStub:{attempted:true,identity:'contrast-audit@example.invalid',role:'Administrator',method:'Firebase local-persistence seed plus mocked Identity Toolkit/Secure Token/Firestore HTTP responses; no production credentials or data'},screensReached:[],screensNotReached:[],violations:[],errors:[]};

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
const apiKey=source.match(/apiKey\s*:\s*['"]([^'"]+)['"]/)?.[1]||'';
const projectId=source.match(/projectId\s*:\s*['"]([^'"]+)['"]/)?.[1]||'';
const routes=new Set(['/']);
for(const m of source.matchAll(/<Route\b[^>]*\bpath\s*=\s*['"]([^'"]+)['"]/g)) {
  const p=m[1].trim();
  if(p.startsWith('/')&&!p.includes(':')&&!p.includes('*')) routes.add(p);
}
for(const m of source.matchAll(/\bpath\s*:\s*['"]([^'"]+)['"]/g)) {
  const p=m[1].trim();
  if(p.startsWith('/')&&!p.includes(':')&&!p.includes('*')) routes.add(p);
}
const moduleCandidates=[];
for(const f of pageFiles) {
  const base=path.basename(f).replace(/\.(?:jsx?|tsx?)$/,'');
  if(/^(index|app|login|dashboard)$/i.test(base)) continue;
  const slug=base.replace(/([a-z0-9])([A-Z])/g,'$1-$2').replace(/([A-Z])([A-Z][a-z])/g,'$1-$2').toLowerCase();
  moduleCandidates.push({module:f,guess:'/'+slug});
}
const candidates=[...routes].map(route=>({route,source:'router'}));
for(const item of moduleCandidates) if(!routes.has(item.guess)) candidates.push({route:item.guess,source:'page-module-guess',module:item.module});
report.portalPageModules=pageFiles.length;
report.routerPathsDiscovered=[...routes];
report.candidateCount=candidates.length;
report.limits=['Page-module URL guesses are exploratory only; a guessed URL is not treated as a confirmed route.','Firestore mock returns empty query/document data to avoid exposing or depending on real records; screens requiring populated records may remain gated.','Contrast findings from axe-core are automated evidence, not a substitute for manual review of gradients, images, hover/focus states, and dynamic content.'];

let browser;
try {
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const page=await context.newPage();
  await page.addInitScript(({apiKey,projectId})=>{
    const now=Date.now();
    const payload={iss:'https://securetoken.google.com/'+(projectId||'audit-project'),aud:projectId||'audit-project',auth_time:Math.floor(now/1000),user_id:'contrast-audit-user',sub:'contrast-audit-user',iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3600,email:'contrast-audit@example.invalid',email_verified:true,firebase:{identities:{email:['contrast-audit@example.invalid']},sign_in_provider:'custom'},role:'Administrator',roles:['Administrator']};
    const enc=s=>btoa(unescape(encodeURIComponent(JSON.stringify(s)))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
    const token=enc({alg:'none',typ:'JWT'})+'.'+enc(payload)+'.audit-signature';
    const user={uid:'contrast-audit-user',email:'contrast-audit@example.invalid',emailVerified:true,displayName:'Contrast Audit Fixture',isAnonymous:false,tenantId:null,providerData:[{providerId:'password',uid:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',email:'contrast-audit@example.invalid',phoneNumber:null,photoURL:null}],stsTokenManager:{refreshToken:'audit-refresh-token',accessToken:token,expirationTime:now+3600000},createdAt:String(now),lastLoginAt:String(now),apiKey,appName:'[DEFAULT]'};
    try {
      localStorage.setItem('irpa-contrast-audit-fixture',JSON.stringify({uid:user.uid,email:user.email,role:'Administrator',active:true}));
      sessionStorage.setItem('irpa-contrast-audit-session',JSON.stringify({authenticated:true,user}));
      if(apiKey) localStorage.setItem('firebase:authUser:'+apiKey+':[DEFAULT]',JSON.stringify(user));
      window.__IRPA_CONTRAST_AUDIT__={enabled:true,user,projectId,fixtureOnly:true};
    } catch {}
  },{apiKey,projectId});
  await page.route(/identitytoolkit\\.googleapis\\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({localId:'contrast-audit-user',email:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',idToken:'audit-token',refreshToken:'audit-refresh-token',expiresIn:'3600',registered:true})}));
  await page.route(/securetoken\\.googleapis\\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({access_token:'audit-token',expires_in:'3600',token_type:'Bearer',refresh_token:'audit-refresh-token',user_id:'contrast-audit-user',project_id:projectId})}));
  await page.route(/firestore\\.googleapis\\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({documents:[],readTime:new Date().toISOString()})}));
  await page.route(/firebasestorage\\.googleapis\\.com/,route=>route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:404,message:'No audit fixture object'}})}));

  let rootReady=false;
  try {
    await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:15000});
    await page.waitForTimeout(1800);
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
const md=['# Playwright + axe-core contrast baseline','','Generated: '+report.generatedAt,'','- Page modules discovered: **'+report.portalPageModules+'**','- Router paths discovered: **'+report.routerPathsDiscovered.length+'**','- Candidate screens tested: **'+report.candidateCount+'**','- Screens reached: **'+report.reachedCount+'**','- Screens not reached: **'+report.notReachedCount+'**','- axe violations: **'+report.violationCount+'**','- Affected axe nodes (capped at 30 targets per violation in JSON): **'+report.axeNodeCount+'**','', '## Authentication and fixtures','',report.authStub.method,'','This is a synthetic browser fixture only. It does not authenticate against production or prove server-side authorization. Firestore reads return empty fixture results; data-dependent screens may remain unavailable.','', '## Screens reached','','| Screen | Route | Result | Screenshot |','|---|---|---|---|',...reachedRows,'','## Screens not reached','','| Screen | Route | Reason |','|---|---|---|',...notRows,'','## axe-core findings','','| Route | Rule | Impact | Nodes | Help |','|---|---|---|---:|---|',...violationRows,'','## Errors and manual-review limitations','',...report.errors.map(e=>'- '+e),...report.limits.map(e=>'- '+e),''].join('\n');
fs.writeFileSync(path.join(outDir,'axe-audit.md'),md);
console.log('Axe audit: reached '+report.reachedCount+', not reached '+report.notReachedCount+', violations '+report.violationCount);
