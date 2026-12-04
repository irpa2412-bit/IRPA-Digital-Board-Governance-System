import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import {DOMParser as XmlDomParser} from "@xmldom/xmldom";
import {exportPlotGeoJson,exportPlotKml,importPlotFile,normalizePlotFeatures,polygonMetrics} from "../src/utils/gisPlotExtractor.mjs";

// The production parser uses the browser DOMParser API. Adapt xmldom's real XML
// parser to that small API surface so these tests parse actual XML fixtures in Node.
class FixtureDOMParser {
 parseFromString(source,mimeType){
  const document=new XmlDomParser().parseFromString(source,mimeType);
  const install=node=>{
   const nativeGetElementsByTagName=node.getElementsByTagName?.bind(node);
   if(nativeGetElementsByTagName)node.getElementsByTagName=name=>Array.from(nativeGetElementsByTagName(name));
   node.querySelectorAll=selector=>selector.split(",").flatMap(tag=>Array.from(node.getElementsByTagName(tag.trim())));
   node.querySelector=selector=>node.querySelectorAll(selector)[0]||null;
   for(const child of Array.from(node.childNodes||[]))if(child.nodeType===1)install(child);
  };
  install(document);
  return document;
 }
}
globalThis.DOMParser=FixtureDOMParser;

const polygon={type:"Feature",properties:{name:"Mlimani test plot",site:"Longido"},geometry:{type:"Polygon",coordinates:[[[36.6995,-3.2005],[36.7005,-3.2005],[36.7005,-3.1995],[36.6995,-3.1995],[36.6995,-3.2005]]]}};
const asFile=(name,content)=>({name,text:async()=>content});
const asBinaryFile=(name,bytes)=>({name,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
const kmlFixture='<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Imported KML plot</name><Polygon><outerBoundaryIs><LinearRing><coordinates>36.6995,-3.2005,0 36.7005,-3.2005,0 36.7005,-3.1995,0 36.6995,-3.1995,0 36.6995,-3.2005,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>';
const gpxFixture='<?xml version="1.0"?><gpx version="1.1" creator="IRPA"><wpt lat="-3.2" lon="36.7"><name>Survey start</name></wpt><trk><name>Boundary walk</name><trkseg><trkpt lat="-3.2005" lon="36.6995"/><trkpt lat="-3.2005" lon="36.7005"/><trkpt lat="-3.1995" lon="36.7005"/></trkseg></trk></gpx>';

test("imports a real KML polygon file and retains its boundary coordinates",async()=>{
 const imported=await importPlotFile(asFile("plot.kml",kmlFixture));
 assert.equal(imported.features.length,1);
 assert.equal(imported.features[0].properties.name,"Imported KML plot");
 assert.equal(imported.features[0].geometry.type,"Polygon");
 assert.equal(imported.features[0].geometry.coordinates[0].length,5);
});
test("imports a KMZ archive created with JSZip and reads its embedded KML",async()=>{
 const zip=new JSZip();
 zip.file("doc.kml",kmlFixture);
 const bytes=await zip.generateAsync({type:"nodebuffer"});
 const imported=await importPlotFile(asBinaryFile("plot.kmz",bytes));
 assert.equal(imported.features.length,1);
 assert.equal(imported.features[0].properties.name,"Imported KML plot");
 assert.equal(imported.features[0].geometry.type,"Polygon");
});
test("imports a real GPX file containing a waypoint and track segment",async()=>{
 const imported=await importPlotFile(asFile("survey.gpx",gpxFixture));
 assert.equal(imported.features.length,2);
 assert.equal(imported.features[0].geometry.type,"Point");
 assert.deepEqual(imported.features[0].geometry.coordinates,[36.7,-3.2]);
 assert.equal(imported.features[1].geometry.type,"LineString");
 assert.equal(imported.features[1].geometry.coordinates.length,3);
});
test("imports GeoJSON from a file-like input and preserves the plot feature",async()=>{
 const imported=await importPlotFile(asFile("plot.geojson",JSON.stringify({type:"FeatureCollection",features:[polygon]})));
 assert.equal(imported.features.length,1);
 assert.deepEqual(imported.features[0].geometry.coordinates,polygon.geometry.coordinates);
 assert.equal(imported.features[0].properties.name,"Mlimani test plot");
});
test("exports KML and reparses the generated XML as a polygon",async()=>{
 const normalized=normalizePlotFeatures(polygon);
 const exported=exportPlotKml(normalized);
 assert.match(exported,/<kml[\s>]/);
 const parsed=await importPlotFile(asFile("roundtrip.kml",exported));
 assert.equal(parsed.features[0].geometry.type,"Polygon");
 assert.deepEqual(parsed.features[0].geometry.coordinates[0][0],[36.6995,-3.2005]);
});
test("exports GeoJSON and parses the generated JSON output",async()=>{
 const normalized=normalizePlotFeatures(polygon);
 const exported=exportPlotGeoJson(normalized);
 const parsed=JSON.parse(exported);
 assert.equal(parsed.type,"FeatureCollection");
 assert.deepEqual(parsed.features[0].geometry.coordinates,polygon.geometry.coordinates);
 const roundTrip=await importPlotFile(asFile("roundtrip.geojson",exported));
 assert.equal(roundTrip.features[0].properties.name,"Mlimani test plot");
});
test("measures a 100 m by 100 m square near -3.2, 36.7 within 0.5 percent",()=>{
 const radius=6371008.8,latitude=-3.2,longitude=36.7,half=50;
 const dLat=half/radius*180/Math.PI;
 const dLon=half/(radius*Math.cos(latitude*Math.PI/180))*180/Math.PI;
 const square={type:"Feature",properties:{name:"100 metre validation square"},geometry:{type:"Polygon",coordinates:[[
  [longitude-dLon,latitude-dLat],[longitude+dLon,latitude-dLat],
  [longitude+dLon,latitude+dLat],[longitude-dLon,latitude+dLat],
  [longitude-dLon,latitude-dLat]
 ]]}};
 const area=polygonMetrics(normalizePlotFeatures(square)).areaM2;
 assert.ok(Math.abs(area-10000)/10000<=0.005,`Expected 10,000 m² ±0.5%, received ${area.toFixed(3)} m²`);
});
