import React from "react";
const panel={maxWidth:760,margin:"24px auto",padding:20,border:"1px solid var(--border)",borderRadius:12,background:"var(--surface-raised)",color:"var(--text)"};
export default function PaymentSheetAuthoriserPage(){
 return <main style={panel} data-payment-sheet-authoriser-page="true">
  <h2>Payment Sheet authorisation requires sign-in</h2>
  <p>Authoriser invitation links cannot display payment details or submit decisions. Sign in to IRPA-DBGS and open the Payment Sheet authorisation inbox. The Gateway verifies your account against the currently selected Executive Director or active ED delegation before showing signed payee rows.</p>
 </main>;
}
