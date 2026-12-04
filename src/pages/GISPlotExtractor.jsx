import React,{useMemo,useState} from "react";
import {exportGeoJSON,exportKml,featureCollectionCentroid,importPlotFile,normalizePlotFeatures,parseGoogleMapsReference,polygonMetrics} from "../utils/gisPlotExtractor.mjs";
const inputStyle={width:"100%",boxSizing:"border-box",padding:"10px 12px",border:"1px solid var(--border-color,#cbd5e1)",borderRadius:8,font:"inherit",background:"var(--input-bg,#fff)",color:"var(--text-primary,#172033)"};
function download(name,content,type){const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),anchor=document.createElement("a");anchor.href=url;anchor.download=name;anchor.click();URL.revokeObjectURL(url);}
const escapeXml=value=>String(value??"").replace(/[<>&'"]/g,char=>({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[char]));
function plotSketch(fc){
 const rings=[];
 for(const feature of fc?.features||[]){const g=feature.geometry;if(g.type==="Polygon")rings.push(...g.coordinates);if(g.type==="MultiPolygon")for(const polygon of g.coordinates)rings.push(...polygon);}
 if(!rings.length)return null;
 const points=rings.flat(),xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
 let minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
 if(maxX===minX)maxX=minX+0.00001;if(maxY===minY)maxY=minY+0.00001;
 const width=800,height=460,pad=28,scale=Math.min((width-pad*2)/(maxX-minX),(height-pad*2)/(maxY-minY));
 const usedW=(maxX-minX)*scale,usedH=(maxY-minY)*scale,offsetX=(width-usedW)/2,offsetY=(height-usedH)/2;
 return rings.map(ring=>ring.map(([x,y])=>[offsetX+(x-minX)*scale,height-offsetY-(y-minY)*scale]));
}
function toKml(fc){const geometry=f=>{const g=f.geometry,coords=arr=>arr.map(p=>p.join(",")).join(" ");if(g.type==="Polygon")return "<Polygon><outerBoundaryIs><LinearRing><coordinates>"+coords(g.coordinates[0])+"</coordinates></LinearRing></outerBoundaryIs></Polygon>";if(g.type==="MultiPolygon")return g.coordinates.map(poly=>"<Polygon><outerBoundaryIs><LinearRing><coordinates>"+coords(poly[0])+"</coordinates></LinearRing></outerBoundaryIs></Polygon>").join("");if(g.type==="LineString")return "<LineString><coordinates>"+coords(g.coordinates)+"</coordinates></LineString>";if(g.type==="Point")return "<Point><coordinates>"+g.coordinates.join(",")+"</coordinates></Point>";return "";};return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+fc.features.map(f=>"<Placemark><name>"+escapeXml(f.properties?.name||"IRPA field plot")+"</name>"+geometry(f)+"</Placemark>").join("")+"</Document></kml>";}
export default function GISPlotExtractor(){
 const [plot,setPlot]=useState(null),[project,setProject]=useState(""),[site,setSite]=useState(""),[plotCode,setPlotCode]=useState(""),[team,setTeam]=useState(""),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[notes,setNotes]=useState(""),[reference,setReference]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const metrics=useMemo(()=>plot?polygonMetrics(plot):null,[plot]);
 const centroid=useMemo(()=>plot?featureCollectionCentroid(plot):null,[plot]);
 const boundaryCount=plot?.features.filter(f=>["Polygon","MultiPolygon"].includes(f.geometry.type)).length||0;
 const mapsUrl=centroid?"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(centroid[1]+","+centroid[0]):"";
 const sketch=useMemo(()=>plot?plotSketch(plot):null,[plot]);
 async function onFile(event){const file=event.target.files?.[0];if(!file)return;setBusy(true);setError("");setNotice("");try{const result=await importPlotFile(file);setPlot(result);setNotice("Imported "+result.features.length+" spatial feature(s) from "+file.name+". Review the boundary before using the measurements.");}catch(e){setError(e.message||"Unable to import this plot file.");}finally{setBusy(false);event.target.value="";}}
 function importReference(){setError("");setNotice("");try{const feature=parseGoogleMapsReference(reference);setPlot(normalizePlotFeatures(feature));setNotice("Imported a Google Maps point reference. A Maps URL does not expose a plot boundary; import a KML/KMZ boundary to measure a plot.");}catch(e){setError(e.message);}}
 function print(){if(!plot){setError("Import or capture a plot before printing.");return;}window.print();}
 const canMeasure=metrics&&boundaryCount>0;
 return <section className="panel gis-plot-extractor" aria-labelledby="gis-plot-extractor-title">
  <style>{`
   .gis-plot-extractor .gis-plot-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
   .gis-plot-extractor .gis-plot-field{display:grid;gap:6px;font-size:13px;font-weight:650}
   .gis-plot-extractor .gis-plot-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
   .gis-plot-extractor .gis-plot-actions button,.gis-plot-extractor .gis-plot-actions a{border:1px solid var(--border-color,#cbd5e1);border-radius:8px;padding:9px 12px;background:var(--surface-elevated,#f8fafc);color:var(--text-primary,#172033);font:inherit;font-weight:650;text-decoration:none;cursor:pointer}
   .gis-plot-extractor .gis-plot-report{border:1px solid var(--border-color,#cbd5e1);border-radius:10px;padding:14px;margin-top:14px}
   .gis-plot-extractor .gis-plot-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
   .gis-plot-extractor .gis-plot-metrics>div{padding:10px;border:1px solid var(--border-color,#d6dee8);border-radius:8px}
   .gis-plot-extractor .gis-plot-metrics strong{display:block;font-size:1.15rem}
   @media print{body *{visibility:hidden!important}.gis-plot-print,.gis-plot-print *{visibility:visible!important}.gis-plot-print{position:absolute!important;inset:0!important;width:100%!important;border:0!important;padding:0!important;margin:0!important;color:#111!important;background:#fff!important}.gis-plot-no-print{display:none!important}.gis-plot-extractor .gis-plot-report{border:0!important}.gis-plot-extractor .gis-plot-metrics>div{break-inside:avoid}.gis-plot-extractor table{width:100%;border-collapse:collapse}.gis-plot-extractor td,.gis-plot-extractor th{border:1px solid #777;padding:5px;text-align:left}}
  `}</style>
  <div className="panel-header gis-plot-no-print"><div><div className="brand-kicker">PLOT BOUNDARY EXTRACTION & FIELD RECORD</div><h2 id="gis-plot-extractor-title">Developed Plot Extractor & Printable Map Record</h2><span>Import a plot boundary, validate WGS 84 geometry, calculate area and perimeter, then print or export the record.</span></div></div>
  <div className="gis-plot-no-print">
   <p role="note">Indicative measurements from imported files. Not for legal or cadastral use.</p>
   <div className="gis-plot-grid">
    <label className="gis-plot-field">Import boundary file (KML, KMZ, GeoJSON, GPX)<input style={inputStyle} type="file" accept=".kml,.kmz,.geojson,.json,.gpx,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json" onChange={onFile} disabled={busy}/></label>
    <label className="gis-plot-field">Google Maps URL or coordinate pair<input style={inputStyle} value={reference} onChange={e=>setReference(e.target.value)} placeholder="Paste Maps link or latitude, longitude"/></label>
   </div>
   <div className="gis-plot-actions"><button type="button" onClick={importReference} disabled={!reference.trim()}>Read Maps reference</button>{busy&&<span role="status">Reading spatial file…</span>}</div>
   <p><strong>Google Earth:</strong> save the selected polygon or path as KML/KMZ and import it here. <strong>Google My Maps:</strong> use Export to KML/KMZ for the map or selected layer. A standard Google Maps share link usually identifies a point only; it does not provide downloadable polygon geometry. Google Earth imagery itself is not copied into the record.</p>
   {error&&<div className="error-message" role="alert">{error}</div>}{notice&&<div className="success-message" role="status">{notice}</div>}
   <div className="gis-plot-grid" style={{marginTop:12}}>
    <label className="gis-plot-field">Project / programme<input style={inputStyle} value={project} onChange={e=>setProject(e.target.value)} maxLength={160}/></label>
    <label className="gis-plot-field">Field site / location<input style={inputStyle} value={site} onChange={e=>setSite(e.target.value)} maxLength={160}/></label>
    <label className="gis-plot-field">Plot / block identifier<input style={inputStyle} value={plotCode} onChange={e=>setPlotCode(e.target.value)} maxLength={80}/></label>
    <label className="gis-plot-field">Field team / recorder<input style={inputStyle} value={team} onChange={e=>setTeam(e.target.value)} maxLength={160}/></label>
    <label className="gis-plot-field">Survey date<input style={inputStyle} type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
    <label className="gis-plot-field">Field notes<textarea style={{...inputStyle,minHeight:70}} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2000}/></label>
   </div>
   <div className="gis-plot-actions">
    <button type="button" disabled={!plot} onClick={()=>download((plotCode||"irpa-field-plot")+".geojson",exportGeoJSON(plot),"application/geo+json")}>Export GeoJSON</button>
    <button type="button" disabled={!plot} onClick={()=>download((plotCode||"irpa-field-plot")+".kml",exportKml(plot),"application/vnd.google-earth.kml+xml")}>Export KML for Google Earth</button>
    <button type="button" disabled={!plot} onClick={print}>Print / Save as PDF</button>
    {mapsUrl&&<a href={mapsUrl} target="_blank" rel="noreferrer">Open plot centre in Google Maps</a>}
   </div>
  </div>
  <div className="gis-plot-print" aria-live="polite">
   <div className="gis-plot-report">
    <h2>IRPA — Field Plot Survey Record</h2>
    <p><strong>Project:</strong> {project||"Not specified"} &nbsp; <strong>Site:</strong> {site||"Not specified"}</p>
    <p><strong>Plot ID:</strong> {plotCode||"Not specified"} &nbsp; <strong>Survey date:</strong> {date||"Not specified"}</p>
    <p><strong>Field team / recorder:</strong> {team||"Not specified"}</p>
    {!plot?<p>No plot geometry imported yet.</p>:<>
     {sketch&&<div style={{margin:"12px 0",border:"1px solid #777",borderRadius:8,padding:8}}><h3>Plot boundary sketch</h3><svg viewBox="0 0 800 460" role="img" aria-label="Imported field plot boundary sketch" style={{width:"100%",maxHeight:360,background:"#fff"}}><rect x="1" y="1" width="798" height="458" fill="none" stroke="#aaa"/>{sketch.map((ring,index)=><polygon key={index} points={ring.map(p=>p.join(",")).join(" ")} fill="#dcefe2" fillOpacity=".6" stroke="#14532d" strokeWidth="3"/>) }<text x="16" y="24" fontSize="14" fill="#111">N ↑</text><text x="16" y="444" fontSize="12" fill="#333">WGS 84 · imported boundary vertices</text></svg></div>}
     <div className="gis-plot-metrics">
      <div><span>Features</span><strong>{plot.features.length}</strong></div>
      <div><span>Plot boundaries</span><strong>{boundaryCount}</strong></div>
      <div><span>Area (hectares)</span><strong>{canMeasure?metrics.areaHa.toFixed(4):"—"}</strong></div>
      <div><span>Area (m²)</span><strong>{canMeasure?Math.round(metrics.areaM2).toLocaleString():"—"}</strong></div>
      <div><span>Perimeter</span><strong>{canMeasure?(metrics.perimeterM/1000).toFixed(3)+" km":"—"}</strong></div>
      <div><span>Boundary vertices</span><strong>{canMeasure?metrics.vertices:"—"}</strong></div>
     </div>
     {centroid&&<p><strong>Centroid (WGS 84):</strong> {centroid[1].toFixed(6)}, {centroid[0].toFixed(6)} (latitude, longitude)</p>}
     <p><strong>Geometry:</strong> {plot.features.map(f=>f.geometry.type).join(", ")}</p>
     {mapsUrl&&<p><strong>Map reference:</strong> {mapsUrl}</p>}
    </>}
    <p><strong>Field notes:</strong> {notes||"None recorded"}</p>
    <p><strong>Coordinate reference:</strong> WGS 84 · EPSG:4326 · decimal degrees</p>
    <p><strong>Source:</strong> Imported KML/KMZ, GeoJSON, GPX or manually supplied Google Maps coordinate reference. Confirm the boundary against field evidence before certification.</p>
    <p><strong>Measurement limitation:</strong> Indicative measurements from imported files. Not for legal or cadastral use.</p>
    <div className="gis-plot-no-print"><small>Area and perimeter are spherical geodesic estimates from the imported boundary. Review holes and multipart geometry in the exported GeoJSON before using figures for legal or cadastral purposes.</small></div>
    {plot&&<div><h3>Imported feature register</h3><table><thead><tr><th>#</th><th>Feature name</th><th>Geometry</th><th>Vertices / coordinates</th></tr></thead><tbody>{plot.features.map((f,index)=><tr key={index}><td>{index+1}</td><td>{f.properties?.name||"Unnamed feature"}</td><td>{f.geometry.type}</td><td>{JSON.stringify(f.geometry.coordinates).slice(0,220)}{JSON.stringify(f.geometry.coordinates).length>220?"…":""}</td></tr>)}</tbody></table></div>}
    <div style={{display:"flex",justifyContent:"space-between",gap:24,marginTop:36}}><span>Surveyed by: ____________________</span><span>Reviewed by: ____________________</span></div>
   </div>
  </div>
 </section>;
}
