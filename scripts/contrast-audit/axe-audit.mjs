import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import axe from 'axe-core';

const outDir='docs/contrast-baseline';
const shotDir=path.join(outDir,'screenshots');
fs.mkdirSync(shotDir,{recursive:true});
const baseUrl=process.env.CONTRAST_AUDIT_URL||'http://127.0.0.1:4173';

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
const source=sourceFiles.map(p=>fs.readFileSync(p,'utf8')).join('\n');
const appSource=fs.readFileSync('src/App.jsx','utf8');
const apiKey=source.match(/apiKey\s*:\s*['"]([^'"]+)['"]/)?.[1]||'';
const projectId=source.match(/projectId\s*:\s*['"]([^'"]+)['"]/)?.[1]||'';

// IRPA uses an in-app portal/module navigator, not URL-per-portal routing.
// Read the actual NAV, PORTAL_ROLLER_GROUPS and CONFIGURED_MODULES definitions.
const modules=new Set();
const navBlock=appSource.match(/const NAV=\{([\s\S]*?)\};const PORTAL_CHILDREN=/);
if(navBlock) {
  for(const group of navBlock[1].matchAll(/[A-Z]+:\[([^\]]*)\]/g)) {
    for(const item of group[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
  }
}
const groupBlock=appSource.match(/const PORTAL_ROLLER_GROUPS=(\[[\s\S]*?\]);\s*function sortNavigationItems/);
if(groupBlock) for(const item of groupBlock[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
const configuredBlock=appSource.match(/const CONFIGURED_MODULES=\[([^\]]*)\]/);
if(configuredBlock) for(const item of configuredBlock[1].matchAll(/"([^"]+)"/g)) modules.add(item[1]);
if(!navBlock||!groupBlock||!configuredBlock) throw new Error('Could not parse one or more authoritative SPA navigation registries in src/App.jsx.');
const portalModules=[...modules].filter(Boolean);
const report={
  generatedAt:new Date().toISOString(),
  baseUrl,
  routeModel:'SPA modules from src/App.jsx NAV, PORTAL_ROLLER_GROUPS and CONFIGURED_MODULES; no guessed URLs or API paths',
  authStub:{attempted:true,identity:'contrast-audit@example.invalid',role:'Administrator',method:'test-only Vite response patch for src/firebase/auth.js observeAuthState; synthetic user supplied to the app bootstrap; no production credentials or records',patchApplied:false},
  portalModules,
  screensReached:[],
  screensNotReached:[],
  violations:[],
  errors:[],
  notMeasured:['Dynamic Department Portal Builder instances are Firestore-record-defined; the audit mocks Firestore empty and does not read production portal definitions.']
};
const tags=['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'];
async function runAxe(page,screen) {
  if(!await page.evaluate(()=>Boolean(window.axe))) await page.addScriptTag({content:axe.source});
  const result=await page.evaluate(async tags=>await window.axe.run(document,{runOnly:{type:'tag',values:tags}}),tags);
  for(const v of result.violations) report.violations.push({
    screen, id:v.id, impact:v.impact, description:v.description, help:v.help,
    nodes:v.nodes.length,
    targets:v.nodes.slice(0,40).map(n=>({target:n.target,summary:n.failureSummary}))
  });
}

let browser;
try {
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});

  // First audit the unauthenticated entry page at /, including its real labels.
  const loginContext=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const loginPage=await loginContext.newPage();
  await loginPage.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:15000});
  await loginPage.waitForTimeout(900);
  const loginVisible=await loginPage.locator('.auth-screen').count();
  if(loginVisible) {
    await loginPage.screenshot({path:path.join(shotDir,'00-sign-in.png'),fullPage:true,timeout:12000});
    report.screensReached.push({screen:'Sign-in entry',route:'/',screenshot:'screenshots/00-sign-in.png',mode:'unauthenticated'});
    await runAxe(loginPage,'/');
  } else {
    report.screensNotReached.push({screen:'Sign-in entry',route:'/',reason:'The unauthenticated entry did not render .auth-screen; it may have restored an existing browser session.'});
  }
  await loginContext.close();

  // The authenticated context is synthetic and exists only in this Playwright harness.
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const page=await context.newPage();
  await page.addInitScript(({apiKey,projectId,portalModules})=>{
    const now=Date.now();
    const user={
      uid:'contrast-audit-user',
      email:'contrast-audit@example.invalid',
      emailVerified:true,
      displayName:'Contrast Audit Fixture',
      isAnonymous:false,
      tenantId:null,
      providerData:[],
      getIdToken:async()=> 'audit-token',
      getIdTokenResult:async()=>({claims:{admin:true,irpaRoles:['Administrator'],role:'Administrator'}})
    };
    const verification={};
    for(const portal of portalModules) verification[portal]={
      dataType:'governance',environment:'TRIAL',portal,verifiedAt:new Date(now).toISOString()
    };
    verification.Dashboard={dataType:'governance',environment:'TRIAL',portal:'Dashboard',verifiedAt:new Date(now).toISOString()};
    try {
      sessionStorage.setItem('irpaPortalDataEntryVerifications',JSON.stringify(verification));
      sessionStorage.setItem('irpaDataEnvironment','TRIAL');
      sessionStorage.setItem('irpaIdentityDataEnvironment','ACTUAL');
      sessionStorage.setItem('irpaDataEnvironmentTarget','Dashboard');
      sessionStorage.setItem('irpaDataTypeVerified','governance');
      sessionStorage.setItem('irpaDataEnvironmentSelectedAt',new Date(now).toISOString());
    } catch {}
    window.__IRPA_CONTRAST_AUDIT__={enabled:true,user,projectId,fixtureOnly:true};
  },{apiKey,projectId,portalModules});

  // Intercept only the browser module response in this test context. The repository's
  // production auth module and every production authorization check remain unchanged.
  await page.route(url=>new URL(url).pathname.endsWith('/src/firebase/auth.js'),async route=>{
    const response=await route.fetch();
    const original=await response.text();
    const patched=original.replace(
      /return\s+onAuthStateChanged\(auth,\s*callback\);/,
      'queueMicrotask(() => callback(window.__IRPA_CONTRAST_AUDIT__?.user || null)); return () => {};'
    );
    if(patched===original) {
      report.errors.push('Auth fixture patch failed: observeAuthState return statement was not found in the Vite-transformed src/firebase/auth.js response.');
      await route.fulfill({response});
      return;
    }
    report.authStub.patchApplied=true;
    await route.fulfill({response,body:patched});
  });

  await page.route(/identitytoolkit\.googleapis\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({localId:'contrast-audit-user',email:'contrast-audit@example.invalid',displayName:'Contrast Audit Fixture',idToken:'audit-token',refreshToken:'audit-refresh-token',expiresIn:'3600',registered:true})}));
  await page.route(/securetoken\.googleapis\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({access_token:'audit-token',expires_in:'3600',token_type:'Bearer',refresh_token:'audit-refresh-token',user_id:'contrast-audit-user',project_id:projectId})}));
  await page.route(/firestore\.googleapis\.com/,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({documents:[],readTime:new Date().toISOString()})}));
  await page.route(/firebasestorage\.googleapis\.com/,route=>route.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:{code:404,message:'No audit fixture object'}})}));

  await page.goto(baseUrl,{waitUntil:'domcontentloaded',timeout:15000});
  try {
    await page.locator('.app-shell').waitFor({state:'visible',timeout:12000});
  } catch {
    const body=(await page.locator('#root').innerText({timeout:3000}).catch(()=>'' )).trim();
    const reason=report.authStub.patchApplied
      ?'Synthetic observeAuthState callback was patched, but the app shell did not appear; root text: '+body.slice(0,350)
      :'Synthetic auth callback was not injected into the loaded Vite module; Firebase onAuthStateChanged remained the live observer.';
    report.errors.push(reason);
    for(const module of portalModules) report.screensNotReached.push({screen:module,route:'portal:'+module,reason});
    await context.close();
    throw new Error(reason);
  }

  // The root shell is the Dashboard entry in the authenticated SPA.
  await page.screenshot({path:path.join(shotDir,'001-Dashboard.png'),fullPage:true,timeout:12000});
  report.screensReached.push({screen:'Dashboard',route:'portal:Dashboard',screenshot:'screenshots/001-Dashboard.png',mode:'synthetic-admin'});
  await runAxe(page,'Dashboard');

  let index=1;
  for(const module of portalModules) {
    if(module==='Dashboard') continue;
    index++;
    try {
      await page.evaluate(name=>window.dispatchEvent(new CustomEvent('irpa:navigate',{detail:{module:name}})),module);
      await page.waitForFunction(name=>
        Array.from(document.querySelectorAll('.active-portal-content[data-active-portal-content]'))
          .some(el=>el.getAttribute('data-active-portal-content')===name),
        module,{timeout:8000}
      );
      await page.waitForTimeout(500);
      const gateCount=await page.locator('[data-irpa-field-gate]').count();
      if(gateCount) {
        report.screensNotReached.push({screen:module,route:'portal:'+module,reason:'FieldEntryDataGate remained visible despite a TRIAL-only test fixture.'});
        continue;
      }
      const safe=module.replace(/[^a-z0-9_-]+/gi,'-').slice(0,64)||'portal';
      const shot='screenshots/'+String(index).padStart(3,'0')+'-'+safe+'.png';
      await page.screenshot({path:path.join(shotDir,shot),fullPage:true,timeout:12000}).catch(e=>report.errors.push('Screenshot '+module+': '+e.message));
      report.screensReached.push({screen:module,route:'portal:'+module,screenshot:shot,mode:'synthetic-admin'});
      await runAxe(page,module);
    } catch(e) {
      report.screensNotReached.push({screen:module,route:'portal:'+module,reason:'SPA navigation or screen render failed: '+String(e.message||e).slice(0,350)});
    }
  }
  await context.close();
} catch(e) {
  if(!report.errors.some(x=>x===String(e.message||e))) report.errors.push('Browser audit failed: '+String(e.message||e));
} finally {
  if(browser) await browser.close().catch(()=>{});
}

report.reachedCount=report.screensReached.length;
report.notReachedCount=report.screensNotReached.length;
report.candidateCount=report.screensReached.length+report.screensNotReached.length;
report.violationCount=report.violations.length;
report.axeNodeCount=report.violations.reduce((n,v)=>n+v.nodes,0);
const reachedRows=report.screensReached.map(s=>'| '+s.screen+' | '+s.route+' | reached | '+(s.screenshot||'—')+' |');
const notRows=report.screensNotReached.map(s=>'| '+s.screen+' | '+s.route+' | '+s.reason.replace(/\|/g,'\\|')+' |');
const violationRows=report.violations.map(v=>'| '+v.screen+' | '+v.id+' | '+(v.impact||'unknown')+' | '+v.nodes+' | '+v.help.replace(/\|/g,'\\|')+' |');
const md=[
  '# Playwright + axe-core contrast baseline','',
  'Generated: '+report.generatedAt,'',
  '- SPA modules in authoritative registry: **'+portalModules.length+'**',
  '- Candidate screens tested (including sign-in): **'+report.candidateCount+'**',
  '- Screens reached: **'+report.reachedCount+'**',
  '- Screens not reached: **'+report.notReachedCount+'**',
  '- axe violations: **'+report.violationCount+'**',
  '- Affected axe nodes: **'+report.axeNodeCount+'**',
  '- Auth fixture module patch applied: **'+report.authStub.patchApplied+'**',
  '',
  '## Authentication and route model','',
  report.authStub.method,
  '',
  report.routeModel,
  '',
  'Firestore and Storage return empty synthetic fixture responses. No production credentials, user records or portal definitions are read.',
  '',
  '## Screens reached','',
  '| Screen | SPA route | Result | Screenshot |','|---|---|---|---|',...reachedRows,
  '',
  '## Screens not reached','',
  '| Screen | SPA route | Reason |','|---|---|---|',...notRows,
  '',
  '## axe-core findings','',
  '| Screen | Rule | Impact | Nodes | Help |','|---|---|---|---:|---|',...violationRows,
  '',
  '## Not measured and manual-review limitations','',
  ...report.notMeasured.map(x=>'- '+x),
  '- Automated axe findings do not replace manual review of gradients, images, overlays, alpha compositing, focus/hover states, dynamic data and PDF previews.',
  '',
  '## Errors','',
  ...report.errors.map(x=>'- '+x),
  ''
].join('\n');
fs.writeFileSync(path.join(outDir,'axe-audit.json'),JSON.stringify(report,null,2)+'\n');
fs.writeFileSync(path.join(outDir,'axe-audit.md'),md);
console.log('Axe audit: reached '+report.reachedCount+', not reached '+report.notReachedCount+', violations '+report.violationCount+', auth patch '+report.authStub.patchApplied);
