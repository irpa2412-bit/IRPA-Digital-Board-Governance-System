import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {exportGeoJSON,exportKml,importPlotFile,normalizePlotFeatures,polygonMetrics} from "../src/utils/gisPlotExtractor.mjs";
class N {
 constructor(tag,attrs={},text=""){this.tagName=tag;this.attrs=attrs;this.textContent=text;this.children=[];}
 getAttribute(k){return this.attrs[k]??null;}
 getElementsByTagName(tag){const a=[];const walk=n=>n.children.forEach(c=>{if(c.tagName===tag)a.push(c);walk(c)});walk(this);return a;}
 querySelectorAll(sel){return sel.split(",").flatMap(s=>this.getElementsByTagName(s.trim()));}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
}
globalThis.DOMParser=class {parseFromString(src){const root=new N("#doc"),stack=[root];for(const tok of (String(src).match(/<[^>]+>|[^<]+/g)||[])){if(tok.startsWith("<?")||tok.startsWith("<!"))continue;if(tok.startsWith("</")){if(stack.length>1)stack.pop();continue;}if(tok.startsWith("<")){const m=tok.match(/^<([\\w:.-]+)([^>]*)>/);if(!m)continue;const attrs={};for(const a of m[2].matchAll(/([\\w:-]+)="([^"]*)"/g))attrs[a[1]]=a[2];const n=new N(m[1].split(":").pop(),attrs);stack.at(-1).children.push(n);if(!tok.endsWith("/>"))stack.push(n);}else stack.at(-1).textContent+=tok.trim();}return {getElementsByTagName:t=>root.getElementsByTagName(t),querySelector:s=>root.querySelector(s),querySelectorAll:s=>root.querySelectorAll(s)};}};
const lat=-3.2,lon=36.7,R=6371008.8,dLat=100/(R*Math.PI/180),dLon=100/(R*Math.cos(lat*Math.PI/180)*Math.PI/180);
const feature={type:"Feature",properties:{name:"Arusha 100m square"},geometry:{type:"Polygon",coordinates:[[[lon,lat],[lon+dLon,lat],[lon+dLon,lat+dLat],[lon,lat+dLat],[lon,lat]]]}};
const geo={type:"FeatureCollection",features:[feature]};
const kml='<?xml version="1.0"?><kml><Document><Placemark><name>Fixture plot</name><Polygon><outerBoundaryIs><LinearRing><coordinates>36.7,-3.2,0 36.701,-3.2,0 36.701,-3.201,0 36.7,-3.201,0 36.7,-3.2,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>';
const gpx='<?xml version="1.0"?><gpx><wpt lat="-3.2" lon="36.7"><name>Waypoint</name></wpt><trk><trkseg><trkpt lat="-3.2" lon="36.7"/><trkpt lat="-3.201" lon="36.701"/></trkseg></trk></gpx>';
function fixture(name,content){const b=Buffer.from(content);return {name,text:async()=>content,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};}
test("imports KML file fixture",async()=>{const fc=await importPlotFile(fixture("plot.kml",kml));assert.equal(fc.features[0].geometry.type,"Polygon");});
test("imports KMZ generated with JSZip",async()=>{const z=new JSZip();z.file("doc.kml",kml);const b=await z.generateAsync({type:"nodebuffer"});const fc=await importPlotFile({name:"plot.kmz",arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)});assert.equal(fc.features[0].geometry.type,"Polygon");});
test("imports GPX waypoint and track fixture",async()=>{const fc=await importPlotFile(fixture("field.gpx",gpx));assert.equal(fc.features.length,2);assert.equal(fc.features[0].geometry.type,"Point");assert.equal(fc.features[1].geometry.type,"LineString");});
test("imports GeoJSON file fixture",async()=>{const fc=await importPlotFile(fixture("plot.geojson",JSON.stringify(geo)));assert.equal(fc.features[0].geometry.type,"Polygon");});
test("100m x 100m square near Arusha is within 0.5 percent of 10000m2",()=>{const area=polygonMetrics(normalizePlotFeatures(geo)).areaM2;assert.ok(Math.abs(area-10000)/10000<=0.005,"measured area "+area+" is outside 0.5 percent tolerance");});
test("export handlers produce parseable GeoJSON and KML",async()=>{const fc=normalizePlotFeatures(geo);assert.deepEqual(JSON.parse(exportGeoJSON(fc)).features[0].geometry,fc.features[0].geometry);const xml=exportKml(fc);assert.match(xml,/<kml/);const back=await importPlotFile(fixture("export.kml",xml));assert.equal(back.features[0].geometry.type,"Polygon");assert.equal(back.features[0].geometry.coordinates[0].length,5);});
