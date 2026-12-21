import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
const root=process.cwd(), timeoutMs=20*60*1000;
const emulatorSuites=new Set(["test:meeting-category","test:finance-policy","test:security-rules"]);
const redact=v=>String(v??"").replace(/(authorization\s*[:=]\s*bearer\s+)[^\s,;]+/gi,"$1[REDACTED]").replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret|private_key)\s*[:=]\s*)[^\s,;]+/gi,"$1[REDACTED]").replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g,"[REDACTED_API_KEY]").replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,"[REDACTED_GITHUB_TOKEN]").replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,"[REDACTED_EMAIL]").replace(/\b(?:\+?\d[\d ()-]{7,}\d)\b/g,"[REDACTED_PHONE]");
function pick(t,ps,f="not reported"){for(const p of ps){const m=t.match(p);if(m?.[1])return redact(m[1].trim()).slice(0,300);}return f;}
export function parseFailureOutput(output,suiteName,exitCode){
 const lines=String(output||"").split(/\r?\n/),failures=[],starts=[];
 for(let i=0;i<lines.length;i++)if(/^\s*not ok\s+\d+\s+-\s+/.test(lines[i]))starts.push(i);
 for(let n=0;n<starts.length;n++){
  const i=starts[n],block=lines.slice(i,starts[n+1]??Math.min(lines.length,i+100)).join("\n"),title=lines[i].replace(/^\s*not ok\s+\d+\s+-\s+/,"").trim();
  const location=pick(block,[/location:\s*['"]?((?:[^'"\r\n]*\/)?(?:tests|drive-gateway|functions|src)\/[^'"\r\n]+?\.(?:mjs|cjs|js|jsx|ts|tsx):\d+(?::\d+)?)/i,/(?:at\s+)?((?:tests|drive-gateway|functions|src)\/[^\s:]+\.(?:mjs|cjs|js|jsx|ts|tsx):\d+(?::\d+)?)/i],"");
  const loc=location.match(/^(.*?):(\d+)(?::\d+)?$/),operator=pick(block,[/^\s*operator:\s*(.+)$/im],"");
  failures.push({suite:suiteName,file:loc?loc[1]:"",line:loc?Number(loc[2]):null,assertion:redact(title+(operator?" ["+operator+"]":"")).slice(0,300),error:pick(block,[/^\s*error:\s*(.+)$/im,/^\s*(AssertionError(?:\s*\[[^\]]+\])?:[^\r\n]+)$/im,/^\s*(Error:\s*[^\r\n]+)$/im],"Assertion failed; see test output."),expected:pick(block,[/^\s*expected:\s*(.+)$/im,/^\s*Expected:\s*(.+)$/im]),actual:pick(block,[/^\s*actual:\s*(.+)$/im,/^\s*Received:\s*(.+)$/im,/^\s*Actual:\s*(.+)$/im])});
 }
 for(let i=0;i<lines.length;i++){
  const m=lines[i].match(/^\s*\d+\)\s+(?:\[[^\]]+\]\s+)?[›>]\s+(.+?\.(?:mjs|cjs|js|jsx|ts|tsx)):(\d+):(\d+)\s+[›>]\s+(.+)$/);
  if(!m)continue;const block=lines.slice(i,Math.min(lines.length,i+45)).join("\n");
  failures.push({suite:suiteName,file:m[1],line:Number(m[2]),assertion:redact(m[4].trim()).slice(0,300),error:pick(block,[/Error:\s*(.+)$/im],"Playwright assertion failed."),expected:pick(block,[/^\s*Expected:\s*(.+)$/im]),actual:pick(block,[/^\s*Received:\s*(.+)$/im])});
 }
 if(exitCode!==0&&!failures.length)failures.push({suite:suiteName,file:"",line:null,assertion:"Suite-level failure",error:pick(lines.join("\n"),[/^(Error:.*)$/im,/^.*(Executable doesn't exist.*)$/im,/^.*(Cannot find module.*)$/im,/^.*(command not found.*)$/im],"Suite exited non-zero without a structured assertion."),expected:"exit code 0",actual:"exit code "+exitCode});
 return failures;
}
function discover(repoRoot){
 const suites=[];
 for(const dir of ["","drive-gateway","functions"]){
  const file=path.join(repoRoot,dir,"package.json");if(!fs.existsSync(file))continue;
  const pkg=JSON.parse(fs.readFileSync(file,"utf8"));
  for(const name of Object.keys(pkg.scripts||{})){if(!name.startsWith("test:")||name==="test:all"||name.startsWith("test:all:"))continue;suites.push({name:(dir?dir+"/":"")+name,script:name,dir});}
  if(dir==="drive-gateway"&&pkg.scripts?.test)suites.push({name:"drive-gateway:test (complete Gateway suite)",script:"test",dir});
 }
 return suites;
}
function runSuite(repoRoot,suite){
 const args=["--prefix",path.join(repoRoot,suite.dir),"run",suite.script,"--silent"],emulator=!suite.dir&&emulatorSuites.has(suite.script),started=Date.now();
 const run=emulator?spawnSync("npx",["firebase","emulators:exec","--config","firebase.emulator.test.json","--only","auth,firestore","--project","demo-irpa-dgbs","npm "+args.map(x=>JSON.stringify(x)).join(" ")],{cwd:repoRoot,encoding:"utf8",timeout:timeoutMs,maxBuffer:40*1024*1024,env:{...process.env,CI:"true"}}):spawnSync("npm",args,{cwd:repoRoot,encoding:"utf8",timeout:timeoutMs,maxBuffer:40*1024*1024,env:{...process.env,CI:"true"}});
 const output=(run.stdout||"")+"\n"+(run.stderr||""),status=run.error?(run.error.code==="ETIMEDOUT"?124:1):(run.status??1);
 return{name:suite.name,script:suite.script,dir:suite.dir,status,seconds:Number(((Date.now()-started)/1000).toFixed(1)),failures:parseFailureOutput(output,suite.name,status),output:redact(output).slice(-12000)};
}
function installDeps(repoRoot){
 for(const dir of ["","drive-gateway","functions"]){if(!fs.existsSync(path.join(repoRoot,dir,"package-lock.json")))continue;const r=spawnSync("npm",["ci","--prefix",path.join(repoRoot,dir),"--no-audit","--no-fund"],{cwd:repoRoot,encoding:"utf8",timeout:timeoutMs,maxBuffer:20*1024*1024});if(r.status!==0)throw new Error("Baseline npm ci failed in "+(dir||"root")+": "+redact((r.stderr||r.stdout||"").slice(-1200)));}
 const b=spawnSync("npm",["install","--no-save","--package-lock=false","--legacy-peer-deps","playwright@1.56.1"],{cwd:repoRoot,encoding:"utf8",timeout:10*60*1000,maxBuffer:20*1024*1024});if(b.status!==0)throw new Error("Baseline Playwright install failed: "+redact((b.stderr||b.stdout||"").slice(-1200)));
}
function classify(f,b){
 const t=[f.error,f.assertion,f.expected,f.actual].join(" ");
 if(/retired staging workflow|staging (?:environment|endpoint|project).{0,80}(?:retired|disabled|unavailable|not deployed|404)|(?:retired|disabled|unavailable).{0,80}staging|STAGING_[A-Z0-9_]+.{0,80}(?:missing|not set|undefined)|staging.*(?:no action is executed|no staging action)/i.test(t))return{causeClass:"stale staging",confidence:"high",evidence:"Failure explicitly references a retired, disabled, or unavailable staging target."};
 if(b?.status===0)return{causeClass:"caused by this PR",confidence:"high",evidence:"The same suite passed on the PR base SHA and failed on the PR head SHA."};
 if(b?.status!==undefined)return{causeClass:"genuine defect",confidence:"high",evidence:"The same suite also failed on the PR base SHA; this failure predates the PR."};
 return{causeClass:"genuine defect",confidence:"provisional",evidence:"Base-SHA comparison could not be completed; classification is provisional."};
}
const cell=v=>String(v??"—").replace(/\|/g,"\\|").replace(/\r?\n/g," ").slice(0,500)||"—";
async function main(){
 const suites=discover(root),results=[];
 for(let i=0;i<suites.length;i++){const r=runSuite(root,suites[i]);results.push(r);process.stdout.write("["+(i+1)+"/"+suites.length+"] "+r.name+": "+(r.status===0?"PASS":"FAIL")+" ("+r.failures.length+" recorded)\n");}
 const failures=results.flatMap(r=>r.failures.map(f=>({...f,base:null}))),baseSha=process.env.BASE_SHA||"";let baseDir="";
 if(failures.length&&baseSha){
  baseDir=fs.mkdtempSync(path.join(os.tmpdir(),"irpa-test-register-base-"));fs.rmSync(baseDir,{recursive:true,force:true});
  try{
   execFileSync("git",["worktree","add","--detach",baseDir,baseSha],{cwd:root,stdio:"pipe"});installDeps(baseDir);
   const names=[...new Set(failures.map(f=>f.suite))],baseResults=new Map();
   for(const name of names){const s=suites.find(x=>x.name===name);if(!s||!fs.existsSync(path.join(baseDir,s.dir,"package.json"))){baseResults.set(name,{status:0,skipped:true});continue;}const p=JSON.parse(fs.readFileSync(path.join(baseDir,s.dir,"package.json"),"utf8"));if(!p.scripts?.[s.script]){baseResults.set(name,{status:0,skipped:true});continue;}baseResults.set(name,runSuite(baseDir,s));}
   for(const f of failures){const b=baseResults.get(f.suite);f.base=b?{status:b.status,output:b.output||""}:null;Object.assign(f,classify(f,b));}
  }catch(e){for(const f of failures){Object.assign(f,classify(f,null));f.baselineError=redact(e.message).slice(0,400);}}
  finally{try{execFileSync("git",["worktree","remove","--force",baseDir],{cwd:root,stdio:"pipe"});}catch{}fs.rmSync(baseDir,{recursive:true,force:true});}
 }else for(const f of failures)Object.assign(f,classify(f,null));
 const runId=process.env.GITHUB_RUN_ID||"local",sha=process.env.GITHUB_SHA||"unknown",url=process.env.GITHUB_SERVER_URL&&process.env.GITHUB_REPOSITORY?process.env.GITHUB_SERVER_URL+"/"+process.env.GITHUB_REPOSITORY+"/actions/runs/"+runId:"not available";
 const lines=["# Test failure register","","- Workflow run: ["+runId+"]("+url+")","- PR head SHA: "+sha,"- Base SHA: "+(baseSha||"not supplied"),"- Suites attempted: **"+results.length+"**","- Suites passed: **"+results.filter(x=>x.status===0).length+"**","- Suites failed: **"+results.filter(x=>x.status!==0).length+"**","- Recorded failures: **"+failures.length+"**","","## Failure register","","| Test file:line | Test / assertion | Expected | Actual | Cause class | Baseline evidence |","|---|---|---|---|---|---|"];
 if(!failures.length)lines.push("| — | No failures detected across the discovered test suites. | — | — | — | — |");
 for(const f of failures){const loc=f.file?f.file+(f.line?":"+f.line:""):f.suite+" (suite-level; source location unavailable)";lines.push("| "+[loc,f.assertion+": "+f.error,f.expected,f.actual,f.causeClass,f.evidence+(f.baselineError?" "+f.baselineError:"")].map(cell).join(" | ")+" |");}
 lines.push("","## Suite results","","| Suite | Result | Seconds | Recorded failures |","|---|---:|---:|---:|");
 for(const r of results)lines.push("| "+cell(r.name)+" | "+(r.status===0?"PASS":"FAIL")+" | "+r.seconds+" | "+r.failures.length+" |");
 lines.push("","Cause classes are evidence-based: stale staging requires explicit retired/unavailable staging evidence; caused by this PR requires the same suite to pass on the base SHA; genuine defect means the same suite also fails on the base SHA. Provisional classifications are labelled as such.","");
 const report=lines.join("\n");fs.mkdirSync(path.join(root,"diagnostics"),{recursive:true});fs.writeFileSync(path.join(root,"diagnostics/test-failure-register.md"),report);
 fs.writeFileSync(path.join(root,"diagnostics/test-failure-register.json"),JSON.stringify({runId,runUrl:url,headSha:sha,baseSha,suiteCount:results.length,passedSuites:results.filter(x=>x.status===0).length,failedSuites:results.filter(x=>x.status!==0).length,failureCount:failures.length,failures,suites:results.map(({output,...x})=>x)},null,2)+"\n");
 if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,"failure_count="+failures.length+"\nfailed_suites="+results.filter(x=>x.status!==0).length+"\n");
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,report+"\n");
 process.stdout.write("Register written: diagnostics/test-failure-register.md ("+failures.length+" failure(s)).\n");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main().catch(e=>{process.stderr.write("Test failure register runner error: "+redact(e.stack||e.message)+"\n");if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,"runner_error=true\n");process.exitCode=1;});
