/* Book Lab — non-destructive framing for digital covers. */
const ZERO=Object.freeze({left:0,right:0,top:0,bottom:0});
export function normalizedCrop(input){
  if(!input||typeof input!=='object')return null;
  const c={};
  for(const k of Object.keys(ZERO)){const n=Number(input[k]??0);if(!Number.isFinite(n)||n<0||n>.4)return null;c[k]=n;}
  return c.left+c.right<.75&&c.top+c.bottom<.75?c:null;
}
export function cropSource(src){
  const s=String(src||'');
  if(!s.startsWith('data:'))return s;
  let hash=2166136261;
  const step=Math.max(1,Math.floor(s.length/4096));
  for(let i=0;i<s.length;i+=step){hash=Math.imul(hash^s.charCodeAt(i),16777619);}
  return 'local:'+s.length+':'+(hash>>>0).toString(16);
}
export function savedCrop(book,src){
  const saved=book?.media?.coverCrop;
  return saved?.source===cropSource(src)&&['manual','original'].includes(saved.mode)?normalizedCrop(saved):null;
}
export function portraitCrop(w,h,target=2/3){
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return {...ZERO};
  const ratio=w/h;
  if(ratio<=target)return {...ZERO};
  const edge=Math.min(.35,(1-target/ratio)/2);
  return {...ZERO,left:edge,right:edge};
}
// Conservative detection: only continuous near-neutral light/transparent bands
// on opposing sides, with a meaningful improvement toward portrait proportions
// (or a complete frame). No dark-area trimming; valid cover art may be black.
export function detectBorderCrop(data,w,h){
  if(!data||w<48||h<48||data.length<w*h*4)return null;
  const neutral=(i)=>{
    const a=data[i+3],r=data[i],g=data[i+1],b=data[i+2];
    return a<=8||(a>=240&&Math.min(r,g,b)>=224&&Math.max(r,g,b)-Math.min(r,g,b)<=14);
  };
  const blankLine=(axis,pos)=>{
    const len=axis==='x'?h:w;let bad=0;
    for(let j=0;j<len;j++){const i=(axis==='x'?j*w+pos:pos*w+j)*4;if(!neutral(i)&&++bad>Math.floor(len*.005))return false;}
    return true;
  };
  const run=(axis,reverse)=>{
    const size=axis==='x'?w:h,limit=Math.floor(size*.37);let n=0;
    while(n<limit&&blankLine(axis,reverse?size-1-n:n))n++;
    return n===limit?0:n;
  };
  const balanced=(a,b,n)=>a>=Math.max(3,Math.ceil(n*.027))&&b>=Math.max(3,Math.ceil(n*.027))&&Math.abs(a-b)<=Math.max(3,n*.065);
  let left=run('x',false),right=run('x',true),top=run('y',false),bottom=run('y',true);
  const bx=balanced(left,right,w),by=balanced(top,bottom,h);
  if(!bx)left=right=0;if(!by)top=bottom=0;
  if(!bx&&!by)return null;
  // Do not trim thin design whitespace from already normally proportioned images.
  const before=w/h,after=(w-left-right)/(h-top-bottom);
  const score=r=>Math.abs(Math.log(r/(2/3)));
  if(after<.38||after>.94||(!(bx&&by)&&score(before)-score(after)<.11))return null;
  // The edge immediately inside the candidate bands must contain substantial
  // non-background artwork. Reject all-white pictures and sparse lettering.
  const contrast=(axis,pos)=>{
    const from=axis==='x'?top:left,to=axis==='x'?h-bottom:w-right;let count=0;
    for(let j=from;j<to;j++){const i=(axis==='x'?j*w+pos:pos*w+j)*4;if(!neutral(i))count++;}
    return count/Math.max(1,to-from);
  };
  const convincing=(axis,pos,dir)=>{
    const size=axis==='x'?w:h,n=Math.max(2,Math.round(size*.025));let highest=0;
    for(let j=0;j<n;j++){const p=pos+j*dir;if(p>=0&&p<size)highest=Math.max(highest,contrast(axis,p));}return highest>=.50;
  };
  if(bx&&(!convincing('x',left,1)||!convincing('x',w-right-1,-1)))return null;
  if(by&&(!convincing('y',top,1)||!convincing('y',h-bottom-1,-1)))return null;
  // Retain one pixel as a safety margin against compression/resampling.
  return normalizedCrop({left:Math.max(0,left-1)/w,right:Math.max(0,right-1)/w,top:Math.max(0,top-1)/h,bottom:Math.max(0,bottom-1)/h});
}
function readPixels(image){
  const scale=Math.min(1,256/Math.max(image.naturalWidth,image.naturalHeight));
  const w=Math.max(1,Math.round(image.naturalWidth*scale)),h=Math.max(1,Math.round(image.naturalHeight*scale));
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Canvas indisponível');
  ctx.drawImage(image,0,0,w,h);return {data:ctx.getImageData(0,0,w,h).data,w,h};
}
const cache=new Map();
let running=0;const queue=[];
function pump(){while(running<3&&queue.length){const job=queue.shift();running++;job().finally(()=>{running--;pump();});}}
function corsImage(src){return new Promise((resolve,reject)=>{
  const im=new Image();im.crossOrigin='anonymous';im.referrerPolicy='no-referrer';
  const timer=setTimeout(()=>{im.onload=im.onerror=null;im.removeAttribute('src');reject(Error('tempo limite'));},5000);
  im.onload=()=>{clearTimeout(timer);resolve(im);};
  im.onerror=()=>{clearTimeout(timer);reject(Error('fonte sem acesso aos pixels'));};im.src=src;
});}
export function clearCoverFrameCache(){cache.clear();}
function automaticCrop(src,displayImage){
  const key=cropSource(src);if(cache.has(key))return cache.get(key);
  const promise=new Promise(resolve=>{queue.push(async()=>{
    try{
      let pixels;
      try{pixels=readPixels(displayImage);}catch{
        if(!/^https:\/\//i.test(src))throw Error('imagem sem acesso aos pixels');
        pixels=readPixels(await corsImage(src));
      }
      resolve({crop:detectBorderCrop(pixels.data,pixels.w,pixels.h),available:true});
    }catch{resolve({crop:null,available:false});}
  });pump();});
  cache.set(key,promise);while(cache.size>400)cache.delete(cache.keys().next().value);
  return promise;
}
// The inner viewport contains a full-resolution image placed proportionally.
// No canvas export, proxy, new cover file, or distortion is introduced.
export function createCoverFrame(src,alt,{crop=null,onError=null,onLoad=null,auto=true}={}){
  const outer=document.createElement('div');outer.className='cover-frame';
  const art=document.createElement('div');art.className='cover-art';
  const img=document.createElement('img');img.alt=alt;img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';
  art.append(img);outer.append(art);
  let manual=normalizedCrop(crop),lastAuto=null,available=null,gen=0;
  function paint(c){
    if(!img.naturalWidth||!img.naturalHeight)return;
    const frame=normalizedCrop(c)||ZERO,x=1-frame.left-frame.right,y=1-frame.top-frame.bottom;
    outer.style.setProperty('--art-ratio',String(img.naturalWidth*x/(img.naturalHeight*y)));
    art.style.setProperty('--image-width',100/x+'%');art.style.setProperty('--image-height',100/y+'%');
    art.style.setProperty('--image-left',-100*frame.left/x+'%');art.style.setProperty('--image-top',-100*frame.top/y+'%');
    outer.dataset.ready='true';
  }
  async function apply(){
    const id=++gen;if(!img.naturalWidth||!img.naturalHeight)return;paint(manual||lastAuto);
    if(manual||!auto)return;
    if(available!==null)return;
    const result=await automaticCrop(src,img);if(id!==gen)return;
    available=result.available;lastAuto=result.crop;paint(manual||lastAuto);
    outer.dispatchEvent(new CustomEvent('coverframechange'));
  }
  outer.coverFrame={
    setCrop(value){manual=normalizedCrop(value);void apply();},
    getCrop(){return {...(manual||lastAuto||ZERO)};},
    getInfo(){return {width:img.naturalWidth,height:img.naturalHeight,available,automatic:!!lastAuto,manual:!!manual};},
  };
  img.addEventListener('load',()=>{void apply();onLoad?.(img);outer.dispatchEvent(new CustomEvent('coverframechange'));});
  if(onError)img.addEventListener('error',onError,{once:true});
  img.src=src;
  return outer;
}
