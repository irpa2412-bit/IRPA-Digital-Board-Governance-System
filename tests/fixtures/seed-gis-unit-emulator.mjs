import {initializeTestEnvironment} from "@firebase/rules-unit-testing";
const projectId="demo-irpa-dgbs";
const env=await initializeTestEnvironment({projectId,firestore:{rules:""}});
await env.withSecurityRulesDisabled(async ctx=>{await ctx.firestore().doc("employees/gis-unit-browser").set({uid:"gis-unit-browser",name:"Browser GIS Analyst",status:"Active",role:"GIS Analyst",roles:["GIS Analyst"]});});
await env.cleanup();
console.log("GIS Unit emulator profile seeded.");