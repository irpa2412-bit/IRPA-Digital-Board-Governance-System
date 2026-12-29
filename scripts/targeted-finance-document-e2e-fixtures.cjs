const crypto=require("node:crypto");
const fs=require("node:fs");
const {initializeApp,cert,deleteApp}=require("firebase-admin/app");
const {getAuth}=require("firebase-admin/auth");
const {getFirestore}=require("firebase-admin/firestore");
const PROJECT_ID="irpa-digital-board-governance";
const RUN_ID=String(process.env.GITHUB_RUN_ID||"");
if(!/^\d{1,20}$/.test(RUN_ID))throw new Error("INVALID_TARGETED_FIXTURE_RUN_ID");
const sa=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT||"{}");
if(sa.project_id!==PROJECT_ID)throw new Error("TARGETED_FIXTURE_SERVICE_ACCOUNT_PROJECT_MISMATCH");
const app=initializeApp({credential:cert(sa),projectId:PROJECT_ID},"irpa-targeted-finance-"+RUN_ID);
const auth=getAuth(app),db=getFirestore(app);
const identity={uid:"zz-targeted-finance-"+RUN_ID+"-ed",email:"zz-targeted-finance-"+RUN_ID+"-ed@example.invalid",name:"IRPA Targeted Finance E2E Executive Director"};
async function setup(){
 const ref=db.collection("members").doc(identity.uid),snap=await ref.get();
 if(snap.exists){const x=snap.data()||{};if(x.email!==identity.email||x.fixture!==true||x.fixtureRunId!==RUN_ID||x.recordOrigin!=="TRIAL")throw new Error("TARGETED_MEMBER_FIXTURE_CONFLICT");}
 let user;
 try{user=await auth.getUser(identity.uid);if(user.email!==identity.email||user.customClaims?.irpaE2EFixture!==true||user.customClaims?.irpaFixtureRunId!==RUN_ID)throw new Error("TARGETED_AUTH_FIXTURE_CONFLICT");}
 catch(e){if(e.code!=="auth/user-not-found")throw e;user=await auth.createUser({uid:identity.uid,email:identity.email,emailVerified:true,disabled:false,displayName:identity.name});}
 const password=crypto.randomBytes(32).toString("base64url")+"Aa1!";
 await auth.updateUser(identity.uid,{password,emailVerified:true,disabled:false,displayName:identity.name});
 await auth.setCustomUserClaims(identity.uid,{...(user.customClaims||{}),irpaE2EFixture:true,irpaFixtureRunId:RUN_ID,irpaFixtureRole:"Executive Director",irpaRoles:["Executive Director"]});
 await ref.set({uid:identity.uid,email:identity.email,name:identity.name,role:"Executive Director",roles:["Executive Director"],assignedRoles:["Executive Director"],status:"Active",registrationStatus:"Activated",fixture:true,recordOrigin:"TRIAL",environment:"TRIAL",fixtureRunId:RUN_ID,createdFor:"targeted-finance-documents-e2e"},{merge:false});
 for(const [key,value] of Object.entries({IRPA_TARGETED_ED_EMAIL:identity.email,IRPA_TARGETED_ED_PASSWORD:password}))fs.appendFileSync(process.env.GITHUB_ENV,key+"="+value+"\n",{mode:0o600});
 console.log("TARGETED_FINANCE_FIXTURE=READY; one synthetic Executive Director identity; run="+RUN_ID);
}
async function cleanup(){
 const ref=db.collection("members").doc(identity.uid),snap=await ref.get();
 if(snap.exists){const x=snap.data()||{};if(x.email===identity.email&&x.fixture===true&&x.fixtureRunId===RUN_ID&&x.recordOrigin==="TRIAL")await ref.delete();}
 try{const u=await auth.getUser(identity.uid);if(u.email===identity.email&&u.customClaims?.irpaE2EFixture===true&&u.customClaims?.irpaFixtureRunId===RUN_ID)await auth.deleteUser(identity.uid);}catch(e){if(e.code!=="auth/user-not-found")throw e;}
 console.log("TARGETED_FINANCE_FIXTURE=CLEANED; only the run-scoped synthetic ED identity was eligible.");
}
(async()=>{try{const mode=process.argv[2];if(mode==="setup")await setup();else if(mode==="cleanup")await cleanup();else throw new Error("USAGE setup|cleanup");}finally{await deleteApp(app);}})().catch(e=>{console.error("TARGETED_FINANCE_FIXTURE=FAIL "+e.message);process.exitCode=1;});
