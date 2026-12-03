import React,{useState} from "react";
import {toWebMercator} from "../utils/gisMapUtils";

export default function GISNoKeyMap({points=[],center,zoom,preview,onSelect,selectedId}){
 const [tileError,setTileError]=useState(false);
 const c=toWebMercator(center.latitude,center.longitude,zoom),tx=Math.floor(c.x/256),ty=Math.floor(c.y/256),tiles=[];
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const x=tx+dx,y=ty+dy,n=Math.pow(2,zoom);if(y>=0&&y<n)tiles.push({key:dx+"-"+dy,url:"https://tile.openstreetmap.org/"+zoom+"/"+(((x%n)+n)%n)+"/"+y+".png",x:500+x*256-c.x,y:280+y*256-c.y})}
 const pos=p=>{const q=toWebMercator(p.latitude,p.longitude,zoom);return {x:500+q.x-c.x,y:280+q.y-c.y}},active=points.find(p=>p.id===selectedId);
 return <div className="gis-map-canvas" role="region" aria-label="OpenStreetMap with IRPA field markers">
  <svg viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid slice" aria-label="Field locations map">
   <rect width="1000" height="560" fill="#e8edf0"/>
   {tiles.map(t=><image key={t.key} href={t.url} x={t.x} y={t.y} width="256" height="256" onError={()=>setTileError(true)}/>)}
   {points.map(p=>{const q=pos(p);if(q.x< -10||q.x>1010||q.y< -10||q.y>570)return null;const sample=p.recordOrigin==="SAMPLE",trial=p.recordOrigin==="TRIAL";return <g key={p.id} transform={"translate("+q.x+" "+q.y+")"} onClick={()=>onSelect(p)} role="button" aria-label={"Show "+p.locationName} style={{cursor:"pointer"}}><circle r={p.id===selectedId?17:13} fill={sample?"#64748b":trial?"#d97706":"#1769aa"} stroke="white" strokeWidth="4"/><circle r="4" fill="white"/><text x="18" y="-12" fontSize="15" fontWeight="700" fill="#172033" stroke="white" strokeWidth="4" paintOrder="stroke">{sample?"SAMPLE · ":trial?"TRIAL · ":""}{p.locationName.slice(0,22)}</text></g>})}
   {preview&&<g transform={"translate("+pos(preview).x+" "+pos(preview).y+")"}><circle r="18" fill="#7c3aed" fillOpacity=".2" stroke="#7c3aed" strokeWidth="3" strokeDasharray="5 4"/><circle r="7" fill="#7c3aed"/><text x="22" y="-15" fontSize="15" fontWeight="700" fill="#5b21b6" stroke="white" strokeWidth="4" paintOrder="stroke">PREVIEW · NOT SAVED</text></g>}
  </svg>
  {active&&<div className="gis-map-popup" role="status"><strong>{active.recordOrigin==="SAMPLE"?"SAMPLE · ":active.recordOrigin==="TRIAL"?"TRIAL · ":""}{active.locationName}</strong><span>{active.project} · {active.activity}</span><span>{Number(active.latitude).toFixed(6)}, {Number(active.longitude).toFixed(6)}</span></div>}
  {tileError&&<div className="gis-map-warning" role="status">Some OpenStreetMap tiles failed to load. Markers and the register remain available; check your connection.</div>}
 </div>
}
