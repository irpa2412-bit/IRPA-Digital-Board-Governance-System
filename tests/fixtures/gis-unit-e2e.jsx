import React,{useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {signInWithEmailAndPassword} from "firebase/auth";
import {auth} from "../../src/firebase/config";
import GISUnitPortal from "../../src/pages/GISUnitPortal";
function Fixture(){const[ready,setReady]=useState(false),[error,setError]=useState("");useEffect(()=>{sessionStorage.setItem("irpaDataEnvironment","TRIAL");sessionStorage.setItem("irpaDataEnvironmentTarget","GIS Unit");signInWithEmailAndPassword(auth,"gis-unit-browser@example.test","GISUnitFixture-Password-2026!").then(()=>setReady(true)).catch(e=>setError(e.message))},[]);if(error)return <p role="alert">{error}</p>;if(!ready)return <p role="status">Signing in to GIS Unit emulator fixture…</p>;return <GISUnitPortal profile={{name:"Browser GIS Analyst",role:"GIS Analyst",roles:["GIS Analyst"]}} employee={{name:"Browser GIS Analyst",status:"Active",role:"GIS Analyst"}} selectedAuthority="GIS Analyst"/>}
createRoot(document.getElementById("root")).render(<Fixture/>);