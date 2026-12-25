import React from "react";
import {createRoot} from "react-dom/client";
import {auth} from "../../src/firebase/config.js";
import PaymentSheetSigningPage from "../../src/pages/PaymentSheetSigningPage.jsx";
const params=new URLSearchParams(window.location.search);
const owner=params.get("mode")==="owner";
const fakeUser={uid:owner?"owner-test":"signer-test",email:owner?"owner@example.org":"signer@example.org",emailVerified:true,reload:async()=>{},getIdToken:async()=>"payment-sheet-browser-test-token",sendEmailVerification:async()=>{}};
Object.defineProperty(auth,"currentUser",{configurable:true,enumerable:true,get:()=>fakeUser});
createRoot(document.getElementById("root")).render(owner?<PaymentSheetSigningPage ownerSheetId="PAY-test1234"/>:<PaymentSheetSigningPage signerToken="PAY-test1234.signer-one.test-token"/>);
