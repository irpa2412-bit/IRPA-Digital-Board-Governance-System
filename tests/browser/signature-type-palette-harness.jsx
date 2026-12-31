import React from "react";
import {createRoot} from "react-dom/client";
import {createUserWithEmailAndPassword,signInWithEmailAndPassword} from "firebase/auth";
import {auth,db} from "../../src/firebase/config.js";
import {doc,getDoc,setDoc} from "firebase/firestore";
import SignaturePlatformWithUpload from "../../src/pages/SignaturePlatformWithUpload.jsx";
import PaymentSheetAuthorisationInbox from "../../src/pages/PaymentSheetAuthorisationInbox.jsx";

async function authenticate(){
 const email="signature-type-gate@example.org",password="Synthetic-Signature-Type-Gate-2026";
 let credential;
 try{credential=await createUserWithEmailAndPassword(auth,email,password);}
 catch(error){if(error?.code!=="auth/email-already-in-use")throw error;credential=await signInWithEmailAndPassword(auth,email,password);}
 const token=await credential.user.getIdToken(true);
 const response=await fetch("http://127.0.0.1:4176/__test/verify-email",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({idToken:token})});
 if(!response.ok)throw new Error("Synthetic signature test identity could not be verified.");
 await credential.user.reload();
 if(!credential.user.emailVerified)throw new Error("Synthetic signature test identity is not verified.");
 const signatureUrl="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";
 const profileRef=doc(db,"signatureProfiles",credential.user.uid);\n await setDoc(profileRef,{uid:credential.user.uid,email,status:"active",signatureUrl,signatureSha256:"d3c936ebdd73f46e6422d5946044c99d524554082272019ab738800318b04892"},{merge:true});\n const savedProfile=await getDoc(profileRef);\n if(!savedProfile.exists())throw new Error("Synthetic authoriser Signature Profile was not readable after setup.");
}
const root=createRoot(document.getElementById("root"));
authenticate().then(()=>{const params=new URLSearchParams(window.location.search);if(params.get("paneOnly")==="true")root.render(<PaymentSheetAuthorisationInbox/>);else root.render(<SignaturePlatformWithUpload signerOnly={params.get("signerOnly")!=="false"}/>);}).catch(error=>root.render(<p role="alert">{error?.message||"Test identity setup failed."}</p>));
