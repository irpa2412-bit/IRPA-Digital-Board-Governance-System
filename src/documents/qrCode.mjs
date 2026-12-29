const VERSION=5;
const SIZE=17+4*VERSION;
const DATA_CODEWORDS=108;
const ECC_CODEWORDS=26;
const FORMAT_MASK=0x5412;
const FORMAT_POLY=0x537;

function appendBits(target,value,length){
 for(let i=length-1;i>=0;i--)target.push((value>>>i)&1);
}
function gfMultiply(x,y){
 let z=0;
 for(let i=7;i>=0;i--){
  z=(z<<1)^((z>>>7)*0x11d);
  z^=((y>>>i)&1)*x;
 }
 return z;
}
function reedSolomonGenerator(degree){
 let poly=[1];
 let root=1;
 for(let i=0;i<degree;i++){
  const next=Array(poly.length+1).fill(0);
  for(let j=0;j<poly.length;j++){
   next[j]^=poly[j];
   next[j+1]^=gfMultiply(poly[j],root);
  }
  poly=next;
  root=gfMultiply(root,2);
 }
 return poly.slice(1);
}
function reedSolomonRemainder(data,degree){
 const generator=reedSolomonGenerator(degree);
 const remainder=Array(degree).fill(0);
 for(const byte of data){
  const factor=byte^remainder[0];
  remainder.shift();remainder.push(0);
  for(let i=0;i<degree;i++)remainder[i]^=gfMultiply(generator[i],factor);
 }
 return remainder;
}
function encodeData(text){
 const bytes=Array.from(new TextEncoder().encode(String(text)));
 if(bytes.length>106)throw new Error("Verification URL exceeds QR version 5-L capacity.");
 const bits=[];
 appendBits(bits,0b0100,4);
 appendBits(bits,bytes.length,8);
 for(const byte of bytes)appendBits(bits,byte,8);
 const capacity=DATA_CODEWORDS*8;
 for(let i=0;i<Math.min(4,capacity-bits.length);i++)bits.push(0);
 while(bits.length%8)bits.push(0);
 const data=[];
 for(let i=0;i<bits.length;i+=8){let value=0;for(let j=0;j<8;j++)value=(value<<1)|bits[i+j];data.push(value);}
 for(let pad=0;data.length<DATA_CODEWORDS;pad++)data.push(pad%2===0?0xec:0x11);
 return data.concat(reedSolomonRemainder(data,ECC_CODEWORDS));
}
function makeFunctionPatterns(){
 const modules=Array.from({length:SIZE},()=>Array(SIZE).fill(false));
 const fixed=Array.from({length:SIZE},()=>Array(SIZE).fill(false));
 const set=(x,y,dark)=>{if(x>=0&&x<SIZE&&y>=0&&y<SIZE){modules[y][x]=Boolean(dark);fixed[y][x]=true;}};
 const finder=(cx,cy)=>{
  for(let dy=-1;dy<=7;dy++)for(let dx=-1;dx<=7;dx++){
   const x=cx+dx,y=cy+dy;
   const inside=dx>=0&&dx<=6&&dy>=0&&dy<=6;
   const dark=inside&&(dx===0||dx===6||dy===0||dy===6||(dx>=2&&dx<=4&&dy>=2&&dy<=4));
   set(x,y,dark);
  }
 };
 finder(0,0);finder(SIZE-7,0);finder(0,SIZE-7);
 for(let i=8;i<SIZE-8;i++){
  set(6,i,i%2===0);
  set(i,6,i%2===0);
 }
 const center=30;
 for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(center+dx,center+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1);
 for(let i=0;i<=5;i++)set(8,i,false);
 set(8,7,false);set(8,8,false);set(7,8,false);
 for(let i=9;i<15;i++)set(14-i,8,false);
 for(let i=0;i<8;i++)set(SIZE-1-i,8,false);
 for(let i=8;i<15;i++)set(8,SIZE-15+i,false);
 set(8,SIZE-8,true);
 return{modules,fixed};
}
function maskBit(mask,x,y){
 switch(mask){
  case 0:return(x+y)%2===0;
  case 1:return y%2===0;
  case 2:return x%3===0;
  case 3:return(x+y)%3===0;
  case 4:return(Math.floor(y/2)+Math.floor(x/3))%2===0;
  case 5:return(x*y)%2+(x*y)%3===0;
  case 6:return((x*y)%2+(x*y)%3)%2===0;
  case 7:return((x+y)%2+(x*y)%3)%2===0;
  default:return false;
 }
}
function formatBits(mask){
 const data=(1<<3)|mask;
 let remainder=data<<10;
 for(let i=14;i>=10;i--)if(((remainder>>>i)&1)!==0)remainder^=FORMAT_POLY<<(i-10);
 return((data<<10)|remainder)^FORMAT_MASK;
}
function writeFormat(modules,mask){
 const bits=formatBits(mask);
 const bit=i=>((bits>>>i)&1)!==0;
 for(let i=0;i<=5;i++)modules[i][8]=bit(i);
 modules[7][8]=bit(6);modules[8][8]=bit(7);modules[8][7]=bit(8);
 for(let i=9;i<15;i++)modules[8][14-i]=bit(i);
 for(let i=0;i<8;i++)modules[8][SIZE-1-i]=bit(i);
 for(let i=8;i<15;i++)modules[SIZE-15+i][8]=bit(i);
 modules[SIZE-8][8]=true;
}
function penalty(matrix){
 let score=0;
 const scan=line=>{
  let runColor=line[0],run=1;
  for(let i=1;i<line.length;i++){
   if(line[i]===runColor)run++;
   else{if(run>=5)score+=3+run-5;runColor=line[i];run=1;}
  }
  if(run>=5)score+=3+run-5;
  const str=line.map(x=>x?"1":"0").join("");
  for(let i=0;i<=str.length-11;i++){
   const part=str.slice(i,i+11);
   if(part==="10111010000"||part==="00001011101")score+=40;
  }
 };
 for(let y=0;y<SIZE;y++)scan(matrix[y]);
 for(let x=0;x<SIZE;x++)scan(matrix.map(row=>row[x]));
 for(let y=0;y<SIZE-1;y++)for(let x=0;x<SIZE-1;x++){
  const c=matrix[y][x];
  if(matrix[y][x+1]===c&&matrix[y+1][x]===c&&matrix[y+1][x+1]===c)score+=3;
 }
 let dark=0;
 for(const row of matrix)for(const cell of row)if(cell)dark++;
 score+=Math.floor(Math.abs(dark*100/(SIZE*SIZE)-50)/5)*10;
 return score;
}
export function encodeQrMatrix(text){
 const codewords=encodeData(text);
 const {modules:base,fixed}=makeFunctionPatterns();
 let bitIndex=0;
 for(let right=SIZE-1;right>=1;right-=2){
  if(right===6)right=5;
  for(let vert=0;vert<SIZE;vert++){
   const upward=((right+1)&2)===0;
   const y=upward?SIZE-1-vert:vert;
   for(let offset=0;offset<2;offset++){
    const x=right-offset;
    if(!fixed[y][x]){
     const bitIndexValue=bitIndex<codewords.length*8?((codewords[bitIndex>>>3]>>>(7-(bitIndex&7)))&1):0;
     base[y][x]=bitIndexValue!==0;
     bitIndex++;
    }
   }
  }
 }
 let best=null,bestScore=Infinity;
 for(let mask=0;mask<8;mask++){
  const candidate=base.map(row=>row.slice());
  for(let y=0;y<SIZE;y++)for(let x=0;x<SIZE;x++)if(!fixed[y][x]&&maskBit(mask,x,y))candidate[y][x]=!candidate[y][x];
  writeFormat(candidate,mask);
  const score=penalty(candidate);
  if(score<bestScore){bestScore=score;best=candidate;}
 }
 return best;
}
