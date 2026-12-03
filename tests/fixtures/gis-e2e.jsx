import React from "react";
import {createRoot} from "react-dom/client";
import {signInWithEmailAndPassword} from "firebase/auth";
import {collection,getDocs,limit,query} from "firebase/firestore";
import {auth,db} from "../../src/firebase/config.js";
import GISMappingPortal from "../../src/pages/GISMappingPortal.jsx";
const params=new URLSearchParams(location.search),identity=params.get("identity")||"gis";
const credentials={gis:["gis-e2e@example.test","GIS-e2e-Password!2026"],admin:["admin-e2e@example.test","Admin-e2e-Password!2026"],outsider:["outsider-e2e@example.test","Outsider-e2e-Password!2026"]}[identity];
async function mount(){
 try{
  await signInWithEmailAndPassword(auth,credentials[0],credentials[1]);
  window.__gisTestRead=async()=>{const snap=await getDocs(query(collection(db,"gisFieldEntries"),limit(1)));return snap.size};
  const props=identity==="admin"?{profile:{role:"Administrator",name:"Emulator Admin"},admin:true}:identity==="outsider"?{profile:{role:"Outreach Officer",name:"Unauthorised User"}}:{profile:{role:"GIS Officer",unit:"GIS & Remote Sensing Unit",name:"GIS Test User"}};
  createRoot(document.getElementById("root")).render(<GISMappingPortal {...props}/>);
  window.__gisFixtureReady=true;
 }catch(error){document.getElementById("root").textContent="Fixture sign-in failed: "+(error?.message||String(error));window.__gisFixtureError=String(error)}
}
void mount();
