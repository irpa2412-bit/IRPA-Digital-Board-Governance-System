import React,{useEffect,useRef,useState}from"react";
import*as pdfjsLib from"pdfjs-dist";
import{renderPdfPageToCanvas,describePdfPageError}from"../utils/pdfPageRendering.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/build/pdf.worker.mjs",import.meta.url).toString();

export default function PaymentSheetCompletePdfViewer({src,label="Complete signed Payment Sheet"}){
 const[loading,setLoading]=useState(true),[pdf,setPdf]=useState(null),[errors,setErrors]=useState({}),[renderedPages,setRenderedPages]=useState({}),[loadError,setLoadError]=useState("");
 const canvases=useRef([]);
 useEffect(()=>{
  let alive=true,task=null;
  setLoading(true);setPdf(null);setErrors({});setRenderedPages({});setLoadError("");
  (async()=>{
   try{
    const response=await fetch(src,{credentials:"omit",cache:"no-store"});
    if(!response.ok)throw new Error("Gateway PDF fetch failed with HTTP "+response.status+".");
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.length<5||String.fromCharCode(...bytes.subarray(0,5))!=="%PDF-")throw new Error("Gateway response is not a valid PDF.");
    task=pdfjsLib.getDocument({data:bytes});
    const loaded=await task.promise;
    if(!alive)return;
    setPdf(loaded);setLoading(false);
   }catch(error){
    if(alive){const detail=describePdfPageError(error);setLoadError("The complete signed document could not be opened: "+detail.name+": "+detail.message);setLoading(false);}
   }
  })();
  return()=>{alive=false;task?.destroy?.()};
 },[src]);
 useEffect(()=>{
  if(!pdf)return;
  let alive=true;const controller=new AbortController();
  (async()=>{
   const failures={};let nextPage=1;
   const renderWorker=async()=>{
    while(alive&&!controller.signal.aborted){
     const number=nextPage++;if(number>pdf.numPages)return;
     const canvas=canvases.current[number-1];
     if(!canvas){failures[number]="The page canvas was not created.";continue;}
     const startedAt=performance.now();
     try{
      await renderPdfPageToCanvas(pdf,number,canvas,{maxWidth:960,maxPixels:3000000,signal:controller.signal});
      if(alive)setRenderedPages(previous=>({...previous,[number]:Math.round(performance.now()-startedAt)}));
     }catch(error){if(error?.name!=="AbortError"){const detail=describePdfPageError(error);failures[number]=detail.name+": "+detail.message;}}
    }
   };
   await Promise.all(Array.from({length:Math.min(2,pdf.numPages)},()=>renderWorker()));
   if(alive)setErrors(failures);
  })();
  return()=>{alive=false;controller.abort()};
 },[pdf]);
 return <section aria-label={label} style={{width:"100%",display:"grid",gap:12,margin:"12px 0"}}>
  {loading&&<p role="status">Loading and rendering every signed document page…</p>}
  {loadError&&<p role="alert" style={{padding:12,border:"1px solid #b91c1c",color:"#991b1b",overflowWrap:"anywhere"}}>{loadError}</p>}
  {pdf&&Array.from({length:pdf.numPages},(_,index)=>index+1).map(number=><section key={number} style={{width:"100%",border:"1px solid var(--border)",borderRadius:8,overflow:"hidden",background:"#fff"}}>
   <p style={{margin:0,padding:"8px 12px",background:"var(--surface)",color:"var(--text)",fontWeight:700}}>Page {number} of {pdf.numPages}</p>
   <div style={{width:"100%",overflow:"auto",padding:8,background:"#fff"}}>
    <canvas ref={node=>{canvases.current[number-1]=node;}} aria-label={"Payment Sheet page "+number} data-rendered={typeof renderedPages[number]==="number"?"true":"false"} data-render-ms={renderedPages[number]??""} style={{display:"block",width:"100%",maxWidth:960,height:"auto",margin:"0 auto",background:"#fff"}}/>
    {errors[number]&&<p role="alert" style={{padding:12,color:"#991b1b",overflowWrap:"anywhere"}}>Page {number} could not be displayed: {errors[number]}</p>}
   </div>
  </section>)}
 </section>;
}
