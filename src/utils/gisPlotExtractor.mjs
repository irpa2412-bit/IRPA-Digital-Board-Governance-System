const EARTH_RADIUS_M=6371008.8;
const toRad=value=>value*Math.PI/180;
export function validatePosition(position){
 if(!Array.isArray(position)||position.length<2)throw new Error("Each plot vertex must contain longitude and latitude.");
 const [longitude,latitude]=position.map(Number);
 if(!Number.isFinite(longitude)||longitude< -180||longitude>180||!Number.isFinite(latitude)||latitude< -90||latitude>90)throw new Error("Coordinates must be WGS 84 longitude,latitude within valid bounds.");
 return [longitude,latitude];
}
export function normalizePlotFeatures(input){
 const source=input?.type==="FeatureCollection"?input.features:input?.type==="Feature"?[input]:input?.type&&input.coordinates?[{type:"Feature",properties:{},geometry:input}]:null;
 if(!Array.isArray(source))throw new Error("The file does not contain GeoJSON features.");
 const features=[];
 for(const feature of source){
  const geometry=feature?.geometry;
  if(!geometry)continue;
  if(!["Point","MultiPoint","LineString","MultiLineString","Polygon","MultiPolygon"].includes(geometry.type))continue;
  const mapCoords=coords=>Array.isArray(coords)&&typeof coords[0]==="number"?validatePosition(coords):coords.map(mapCoords);
  const coordinates=mapCoords(geometry.coordinates);
  if(geometry.type==="Polygon"||geometry.type==="MultiPolygon"){
   const polygons=geometry.type==="Polygon"?[coordinates]:coordinates;
   for(const polygon of polygons){if(!Array.isArray(polygon[0])||polygon[0].length<4)throw new Error("A plot boundary needs at least three vertices plus its closing vertex.");const first=polygon[0][0],last=polygon[0].at(-1);if(first[0]!==last[0]||first[1]!==last[1])polygon[0].push([...first]);}
  }
  features.push({type:"Feature",properties:{...(feature.properties||{})},geometry:{type:geometry.type,coordinates}});
 }
 if(!features.length)throw new Error("No supported point, line or plot-boundary geometry was found.");
 return {type:"FeatureCollection",features};
}
function parseKml(xmlText){
 const xml=new DOMParser().parseFromString(xmlText,"application/xml");
 if(xml.querySelector("parsererror"))throw new Error("The KML file is not valid XML.");
 const features=[];
 for(const placemark of xml.getElementsByTagName("Placemark")){
  const properties={name:placemark.getElementsByTagName("name")[0]?.textContent?.trim()||"Imported plot",description:placemark.getElementsByTagName("description")[0]?.textContent?.trim()||""};
  const geometry=placemark.getElementsByTagName("Polygon")[0]||placemark.getElementsByTagName("LineString")[0]||placemark.getElementsByTagName("Point")[0];
  if(!geometry)continue;
  const polygon=geometry.tagName==="Polygon";
  const line=geometry.tagName==="LineString";
  const coordsNode=polygon?(geometry.getElementsByTagName("outerBoundaryIs")[0]?.getElementsByTagName("coordinates")[0]):geometry.getElementsByTagName("coordinates")[0];
  const raw=coordsNode?.textContent?.trim()||"";
  const positions=raw.split(/\s+/).map(token=>token.split(",").slice(0,2).map(Number)).filter(pair=>pair.length===2&&pair.every(Number.isFinite)).map(validatePosition);
  if(!positions.length)continue;
  const coordinates=polygon?[positions]:positions;
  features.push({type:"Feature",properties,geometry:{type:polygon?"Polygon":line?"LineString":"Point",coordinates:polygon?coordinates:line?coordinates:coordinates[0]}});
 }
 return normalizePlotFeatures({type:"FeatureCollection",features});
}
function parseGpx(xmlText){
 const xml=new DOMParser().parseFromString(xmlText,"application/xml");
 if(xml.querySelector("parsererror"))throw new Error("The GPX file is not valid XML.");
 const features=[];
 for(const point of xml.querySelectorAll("wpt")){
  const lat=Number(point.getAttribute("lat")),lon=Number(point.getAttribute("lon"));
  features.push({type:"Feature",properties:{name:point.querySelector("name")?.textContent||"GPX waypoint"},geometry:{type:"Point",coordinates:[lon,lat]}});
 }
 for(const line of [...xml.querySelectorAll("trkseg"),...xml.querySelectorAll("rte")]){
  const positions=[...line.querySelectorAll("trkpt,rtept")].map(p=>[Number(p.getAttribute("lon")),Number(p.getAttribute("lat"))]);
  if(positions.length>1)features.push({type:"Feature",properties:{name:"GPX track / route"},geometry:{type:"LineString",coordinates:positions}});
 }
 return normalizePlotFeatures({type:"FeatureCollection",features});
}
export async function importPlotFile(file){
 const name=String(file?.name||"").toLowerCase();
 if(name.endsWith(".geojson")||name.endsWith(".json"))return normalizePlotFeatures(JSON.parse(await file.text()));
 if(name.endsWith(".kml"))return parseKml(await file.text());
 if(name.endsWith(".gpx"))return parseGpx(await file.text());
 if(name.endsWith(".kmz")){
  const {default:JSZip}=await import("jszip");
  const zip=await JSZip.loadAsync(await file.arrayBuffer());
  const kmlFiles=Object.values(zip.files).filter(item=>!item.dir&&item.name.toLowerCase().endsWith(".kml"));
  if(!kmlFiles.length)throw new Error("The KMZ archive contains no KML document.");
  return parseKml(await kmlFiles[0].async("text"));
 }
 throw new Error("Supported imports: KML, KMZ, GeoJSON and GPX. For Google Maps, export a boundary from Google My Maps as KML/KMZ; ordinary Maps links provide a point only.");
}
export function parseGoogleMapsReference(value){
 const text=String(value||"").trim();
 if(!text)return null;
 const patterns=[/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/,/[?&](?:q|query|ll|center)=(-?\d+(?:\.\d+)?)[,%2C]+(-?\d+(?:\.\d+)?)/i,/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/];
 for(const pattern of patterns){const match=text.match(pattern);if(match){const latitude=Number(match[1]),longitude=Number(match[2]);validatePosition([longitude,latitude]);return {type:"Feature",properties:{name:"Google Maps location reference",source:"Google Maps URL / coordinates"},geometry:{type:"Point",coordinates:[longitude,latitude]}};}}
 throw new Error("Could not read coordinates from this Maps reference. Paste a coordinate pair or import a KML/KMZ boundary exported from Google My Maps or Google Earth.");
}
export function haversineDistance(a,b){
 const [lon1,lat1]=a,[lon2,lat2]=b,dl=toRad(lon2-lon1),dp=toRad(lat2-lat1);
 const h=Math.sin(dp/2)**2+Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dl/2)**2;
 return 2*EARTH_RADIUS_M*Math.asin(Math.sqrt(h));
}
export function polygonMetrics(featureCollection){
 let area=0,perimeter=0,vertices=0;
 const addRing=ring=>{vertices+=Math.max(0,ring.length-1);for(let i=1;i<ring.length;i++)perimeter+=haversineDistance(ring[i-1],ring[i]);let sum=0;for(let i=0;i<ring.length-1;i++){const [x1,y1]=ring[i],[x2,y2]=ring[i+1];sum+=toRad(x2-x1)*(2+Math.sin(toRad(y1))+Math.sin(toRad(y2)));}return Math.abs(sum*EARTH_RADIUS_M*EARTH_RADIUS_M/2);};
 for(const feature of featureCollection.features){const g=feature.geometry;if(g.type==="Polygon"){g.coordinates.forEach((ring,index)=>{const ringArea=addRing(ring);area+=index===0?ringArea:-ringArea;});}else if(g.type==="MultiPolygon"){for(const polygon of g.coordinates)polygon.forEach((ring,index)=>{const ringArea=addRing(ring);area+=index===0?ringArea:-ringArea;});}}
 return {areaM2:Math.max(0,area),areaHa:Math.max(0,area)/10000,perimeterM:perimeter,vertices};
}
export function featureCollectionCentroid(fc){
 const points=[];const walk=value=>{if(Array.isArray(value)&&typeof value[0]==="number")points.push(value);else if(Array.isArray(value))value.forEach(walk);};
 fc.features.forEach(f=>walk(f.geometry.coordinates));
 if(!points.length)return null;
 return [points.reduce((s,p)=>s+p[0],0)/points.length,points.reduce((s,p)=>s+p[1],0)/points.length];
}

const escapeKml=value=>String(value??"").replace(/[<>&'"]/g,char=>({"<":"&lt;",">":"&gt;","&":"&amp;","'":"&apos;",'"':"&quot;"}[char]));
export function exportPlotKml(featureCollection){
 const geometry=feature=>{
  const g=feature.geometry,coords=positions=>positions.map(position=>position.join(",")).join(" ");
  if(g.type==="Polygon")return "<Polygon><outerBoundaryIs><LinearRing><coordinates>"+coords(g.coordinates[0])+"</coordinates></LinearRing></outerBoundaryIs></Polygon>";
  if(g.type==="MultiPolygon")return g.coordinates.map(polygon=>"<Polygon><outerBoundaryIs><LinearRing><coordinates>"+coords(polygon[0])+"</coordinates></LinearRing></outerBoundaryIs></Polygon>").join("");
  if(g.type==="LineString")return "<LineString><coordinates>"+coords(g.coordinates)+"</coordinates></LineString>";
  if(g.type==="Point")return "<Point><coordinates>"+g.coordinates.join(",")+"</coordinates></Point>";
  return "";
 };
 return '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+featureCollection.features.map(feature=>"<Placemark><name>"+escapeKml(feature.properties?.name||"IRPA field plot")+"</name>"+geometry(feature)+"</Placemark>").join("")+"</Document></kml>";
}
export function exportPlotGeoJson(featureCollection){return JSON.stringify(featureCollection,null,2);}
