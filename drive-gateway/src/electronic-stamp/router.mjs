async function deny(context,user,reasonCode,message,authorityRole=""){
 const event={userUid:String(user?.uid||""),authorityRole:String(authorityRole||""),action:"STAMP_AUTHORIZATION_DENIED",reasonCode,timestamp:context.clock().toISOString()};
 await context.audit.write("stamp-denied-"+context.id(),event);
 return Response.json({ok:false,error:message,code:reasonCode},{status:403});
}

export async function handleElectronicStampRoute(request,context){
 if(!context||typeof context.authenticate!=="function"||typeof context.verifyStampCapability!=="function"){
  return Response.json({ok:false,error:"Electronic stamp authorization context is unavailable."},{status:503});
 }
 const user=await context.authenticate(request);
 const sessionId=String(request.headers.get("x-irpa-session-id")||request.headers.get("x-irpa-access-session")||"").trim();
 if(!sessionId)return deny(context,user,"ACCESS_AUTHORITY_REQUIRED","Select your access authority first.");
 let resolution;
 try{resolution=await context.verifyStampCapability({...user,accessAuthoritySessionId:sessionId});}
 catch(error){
  const reasonCode=String(error?.code||"ACCESS_AUTHORITY_CAPABILITY_REQUIRED");
  const messages={
   ACCESS_AUTHORITY_REQUIRED:"Select your access authority first.",
   ACCESS_AUTHORITY_MISMATCH:"The current access authority does not permit this action.",
   ACCESS_AUTHORITY_CAPABILITY_REQUIRED:"The selected access authority does not have the institutional-stamp capability.",
   STAMP_AUTH_ACCOUNT_DISABLED:"Disabled Firebase accounts cannot manage document stamps.",
   STAMP_EMAIL_UNVERIFIED:"A verified Firebase identity is required for document stamps."
  };
  return deny(context,user,reasonCode,messages[reasonCode]||"Institutional stamp authorization could not be verified.",resolution?.authorityRole||"");
 }
 return Response.json({ok:false,error:"Electronic stamp module is not installed."},{status:501});
}
