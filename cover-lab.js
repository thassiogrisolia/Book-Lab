import {orderCorners,rectifyCover,coverFeatures,compareCoverFeatures} from './cover-image.js';
import {prepareCoverUpdate} from './cover-workflow.js';

// Map a unit square into a convex quadrilateral. Coordinates are image pixels.
export function rectifyPixels({width:w,height:h,data},points){
 const q=orderCorners(points);
 if(!q||!data||data.length!==4*w*h||q.some(p=>p.x<0||p.y<0||p.x>=w||p.y>=h))throw Error('Marque os quatro cantos dentro da imagem.');
 const [a,b,c,d]=q,dist=(u,v)=>Math.hypot(u.x-v.x,u.y-v.y);
 const W=Math.max(dist(a,b),dist(c,d)),H=Math.max(dist(a,d),dist(b,c));
 const scale=Math.min(1,1600/Math.max(W,H)),width=Math.round(W*scale),height=Math.round(H*scale);
 if(Math.min(width,height)<32)throw Error('Área pequena demais.');
 const dx=b.x-c.x,dy=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y;
 const sx=a.x-b.x+c.x-d.x,sy=a.y-b.y+c.y-d.y,det=dx*ey-ex*dy;
 const g=(sx*ey-ex*sy)/det,k=(dx*sy-sx*dy)/det;
 const pixels=new Uint8ClampedArray(width*height*4);
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  const u=i/(width-1),v=j/(height-1),z=1+g*u+k*v;
  const x=Math.max(0,Math.min(w-1,(a.x*(1-u-v)+b.x*(1+g)*u+d.x*(1+k)*v)/z));
  const y=Math.max(0,Math.min(h-1,(a.y*(1-u-v)+b.y*(1+g)*u+d.y*(1+k)*v)/z));
  const l=Math.floor(x),t=Math.floor(y),fx=x-l,fy=y-t;
  const p=(t*w+l)*4,r=l<w-1?4:0,s=t<h-1?4*w:0;
  for(let m=0;m<4;m++){
   const n=p+m;
   pixels[4*(j*width+i)+m]=(1-fy)*((1-fx)*data[n]+fx*data[n+r])+fy*((1-fx)*data[n+s]+fx*data[n+s+r]);
  }
 }
 return {width,height,pixels};
}

export function reviewPair({bookId,referenceId,original,crop,art,checked}){
 if(!bookId?.trim()||!referenceId?.trim()||!original||!crop||!art||[original,crop].includes(art))throw Error('Use uma recriação distinta da foto e do recorte.');
 const physical={bookId,referenceId,image:crop,qualityVerified:true,associationVerified:true,fidelityVerified:true};
 const reconstruction={bookId,referenceId,image:art,qualityVerified:checked?.quality===true,textVerified:checked?.text===true,fidelityVerified:checked?.art===true,conflict:false};
 return prepareCoverUpdate({book:{id:bookId},physical,reconstruction});
}

export function startLab(){
 const batch=document.getElementById('batch');
 if(batch){setupMarks();batch.onchange=()=>runBatch(batch);}
 const el=id=>document.getElementById(id),photo=el('photo'),crop=el('crop'),art=el('art');
 const checks=[...document.querySelectorAll('input[type=checkbox]')];
 let points=[],ref='',revision=0;
 const status=s=>el('status').textContent=s;
 function reset(){checks.forEach(x=>x.checked=false);el('save').disabled=true;el('metrics').textContent='';}
 function compare(){
  reset();
  if(!ref||!art.width)return;
  const metrics=compareCoverFeatures(coverFeatures(crop),coverFeatures(art));
  el('metrics').textContent=metrics?'Estrutura '+metrics.structuralSimilarity.toFixed(2)+' · Proporção '+metrics.aspectSimilarity.toFixed(2)+' · Distância de cor '+metrics.colorDistance.toFixed(2)+' (0 a 1). Os índices não aprovam a capa.':'Sem métricas disponíveis.';
  status('Confira o recorte, a arte e cada palavra antes de exportar.');
 }
 function ready(){ref=crypto.randomUUID();status('Referência pronta. Carregue a recriação.');compare();}
 async function read(input,target){
  const file=input.files[0];if(!file)return;
  const seq=++revision;reset();target.width=0;
  if(target===photo){points=[];ref='';crop.width=art.width=0;el('drawing').value='';el('marks').replaceChildren();}
  try{
   const img=await createImageBitmap(file);
   try{
    if(seq!==revision)return;
    const scale=Math.min(1,2400/Math.max(img.width,img.height));
    target.width=Math.round(img.width*scale);target.height=Math.round(img.height*scale);
    target.getContext('2d').drawImage(img,0,0,target.width,target.height);
   }finally{img.close();}
   if(target===art){compare();return;}
   if(globalThis.cv?.Mat){
    const r=rectifyCover(globalThis.cv,photo);
    if(r.canvas){crop.width=r.width;crop.height=r.height;crop.getContext('2d').drawImage(r.canvas,0,0);ready();return;}
   }
   const frame=photo.getContext('2d').getImageData(0,0,photo.width,photo.height);
   const auto=detectPreview(photo,frame);
   if(auto){
    const p=rectifyPixels(frame,auto);
    crop.width=p.width;crop.height=p.height;
    crop.getContext('2d').putImageData(new ImageData(p.pixels,p.width,p.height),0,0);
    points=auto;
    for(const point of points){
     const dot=document.createElement('i');
     dot.style.left=100*point.x/photo.width+'%';dot.style.top=100*point.y/photo.height+'%';
     el('marks').append(dot);
    }
    ready();status('Recorte automático sugerido. Confira os cantos ou clique na foto para refazer.');
    return;
   }
   status('Contorno incerto. Clique nos quatro cantos da capa na foto.');
  }catch(e){status(e.message+' Se a foto estiver visível, marque os quatro cantos.');}
 }
 el('source').onchange=e=>read(e.target,photo);
 el('drawing').onchange=e=>read(e.target,art);
 photo.onclick=e=>{
  if(!photo.width)return;
  if(points.length===4)points=[];
  if(!points.length){reset();ref='';crop.width=0;el('marks').replaceChildren();}
  const b=photo.getBoundingClientRect(),x=(e.clientX-b.left)/b.width,y=(e.clientY-b.top)/b.height;
  points.push({x:x*(photo.width-1),y:y*(photo.height-1)});
  const dot=document.createElement('i');dot.style.left=x*100+'%';dot.style.top=y*100+'%';el('marks').append(dot);
  status(points.length+' de 4 cantos');
  if(points.length===4)try{
   const p=rectifyPixels(photo.getContext('2d').getImageData(0,0,photo.width,photo.height),points);
   crop.width=p.width;crop.height=p.height;crop.getContext('2d').putImageData(new ImageData(p.pixels,p.width,p.height),0,0);ready();
  }catch(err){status(err.message+' Clique para recomeçar.');}
 };
 function validate(){
  el('save').disabled=true;
  if(!ref||!art.width||!checks.every(x=>x.checked))return;
  try{
   const r=reviewPair({bookId:'local-preview',referenceId:ref,original:photo.toDataURL(),crop:crop.toDataURL(),art:art.toDataURL(),checked:{art:true,text:true,quality:true}});
   el('save').disabled=r.patch?.origin!=='reconstructed';
   status('Recriação revisada para exportação local.');
  }catch(err){status(err.message);}
 }
 checks.forEach(x=>x.onchange=validate);
 el('save').onclick=()=>{validate();if(el('save').disabled)return;const a=document.createElement('a');a.href=art.toDataURL();a.download='capa-reconstruida.png';a.click();};
}

// Local proposal only. Fit four long edges across the central scanlines.
// A missing edge, clipped corner or competing frame requires manual input.
// Retry only an abstention. Never use a smaller image to override a conflict.
export function detectPreview(canvas,frame,diagnostic={},detect=detectCoverCorners){
 const found=detect(frame,diagnostic);
 const ratio=960/Math.max(frame.width,frame.height);
 if(found||diagnostic.options||ratio>=1)return found;
 const small=canvas.ownerDocument.createElement('canvas');
 try{
  const w=small.width=Math.round(frame.width*ratio),h=small.height=Math.round(frame.height*ratio);
  const ctx=small.getContext('2d');
  ctx.drawImage(canvas,0,0,w,h);
  const alt={};
  const points=detect(ctx.getImageData(0,0,w,h),alt);
  if(!points)return null;
  diagnostic.method='960 px · conferir';
  return points.map(p=>({x:(p.x+.5)*frame.width/w-.5,y:(p.y+.5)*frame.height/h-.5}));
 }finally{small.width=0;}
}

export function detectCoverCorners(frame,diagnostic={}){
 const corners=detectInitial(frame,diagnostic);
 const result=corners?checkLateralEdges(frame,corners,diagnostic):null;
 if(result!==corners)diagnostic.method='Lateral ampliada';
 const routes=diagnostic.routes;
 if(!routes||result!==corners||routes.color)return result;
 const candidates=diagnostic.options||((!routes.global||!routes.primary)&&result?[result]:[]);
 const alternatives=candidates.map(q=>refineOutline(frame,q)).filter(Boolean);
 const refined=chooseRefinement(alternatives);
 if(!refined)return result;
 routes.refined=refined;
 delete diagnostic.options;
 diagnostic.method='Bordas · conferir';
 return refined;
}

function detectInitial(frame,diagnostic){
 const {width:w,height:h,data}=frame;
 if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<96||data?.length!==w*h*4)return null;
 const initial=initialCorners(frame);
 const global=outlineProposal(frame);
 const primary=initial&&checkUpperEdge(frame,initial);
 diagnostic.routes={initial,primary,global};
 diagnostic.method=primary?'Sugestão':'Contorno global';
 if(primary&&global){
  const chosen=compareOutlines(primary,global);
  if(!chosen){diagnostic.method='Revisar limites';diagnostic.options=[primary,global];}
  else if(chosen===global)diagnostic.method='Borda ampliada';
  return chosen;
 }
 if(primary)return primary;
 if(global)return checkUpperEdge(frame,global);
 if(initial)return null;
 const color=outlineProposal(frame,true)??outlineProposal(frame,'hue');
 diagnostic.routes.color=color;
 if(color)diagnostic.method='Cor · conferir';
 return color?checkUpperEdge(frame,color):null;
}

// Permit a small outward correction on one side only. Different frames
// and large extensions need review, especially for overlapping books.
export function compareOutlines(primary,other){
 const distance=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
 const shifts=primary.map((p,i)=>{
  const q=primary[(i+1)%4],length=distance(p,q);
  const depth=(distance(p,primary[(i+3)%4])+distance(q,primary[(i+2)%4]))/2;
  return [other[i],other[(i+1)%4]].map(r=>((q.y-p.y)*(r.x-p.x)-(q.x-p.x)*(r.y-p.y))/(length*depth));
 });
 if(shifts.flat().every(x=>Math.abs(x)<.03))return primary;
 for(let i=0;i<4;i++){
  const [a,b]=shifts[i];
  if(Math.min(a,b)<.024||Math.max(a,b)>.145||Math.abs(a-b)>.055)continue;
  if(shifts.every((pair,j)=>j===i||pair.every(x=>Math.abs(x)<.025)))return other;
 }
 return null;
}
function initialCorners(frame){
 const {width:w,height:h}=frame;
 const edges=fitEdges(frame),surface=contrastCorners(frame);
 if(!edges&&!surface)return fitEdges(frame,true);
 if(!edges||!surface)return edges??surface;
 // A parallel object beside the cover may steal an entire side.
 const near=surface.map((p,i)=>Math.hypot(p.x-edges[i].x,p.y-edges[i].y)<.035*Math.min(w,h));
 if(near.every(Boolean))return edges;
 if(near.some((ok,i)=>ok&&near[(i+1)%4]))return surface;
 return null;
}
function fitEdges({width:w,height:h,data},wide=false){
 if(!Number.isInteger(w)||!Number.isInteger(h)||Math.min(w,h)<96||data?.length!==w*h*4)return null;
 function side(vertical,reverse){
  const length=vertical?w:h,span=vertical?h:w;
  const step=Math.max(1,Math.round(length/520)),tol=Math.max(2,length*.008);
  const lines=[];
  for(let i=0;i<31;i++){
   const t=Math.round(span*(.24+.52*i/30));
   const offset=x=>4*(vertical?t*w+x:x*w+t);
   const peaks=[];
   for(let j=step+1;j<length*.39;j+=step){
    const x=reverse?length-1-j:j;
    const radius=wide?step*3:step;
    if(j<=radius)continue;
    const a=offset(x-radius),b=offset(x+radius);
    const strength=Math.max(...[0,1,2].map(k=>Math.abs(data[a+k]-data[b+k])));
    if(strength>=(wide?18:28))peaks.push({x,strength});
   }
   const keep=[];
   for(const p of peaks.sort((a,b)=>b.strength-a.strength)){
    if(keep.every(q=>Math.abs(q.x-p.x)>tol))keep.push(p);
    if(keep.length===(wide?12:5))break;
   }
   lines.push({t,keep});
  }
  const fits=[];
  for(let i=0;i<10;i+=2)for(let j=21;j<31;j+=2){
   for(const a of lines[i].keep)for(const b of lines[j].keep){
    const slope=(b.x-a.x)/(lines[j].t-lines[i].t);
    if(Math.abs(slope)>.42)continue;
    const intercept=a.x-slope*lines[i].t;
    let score=0,hits=0;
    for(const row of lines){
     const predicted=slope*row.t+intercept;
     let peak;
     if(wide){
      let weight=0;
      for(const p of row.keep){
       const distance=Math.abs(p.x-predicted);
       if(distance>tol)continue;
       const value=(1+Math.min(p.strength,120)/240)*(1-.65*distance/tol);
       if(value>weight)weight=value;
      }
      if(weight){hits++;score+=weight;}
      continue;
     }
     peak=row.keep.find(p=>Math.abs(p.x-predicted)<=tol);
     if(peak){hits++;score+=1+Math.min(peak.strength,120)/240;}
    }
    if(wide?hits>=19&&score>=18:hits>=21)fits.push({slope,intercept,score,mid:slope*span/2+intercept});
   }
  }
  const best=fits.sort((a,b)=>b.score-a.score)[0];
  if(!best||fits.some(f=>f.score>=best.score*.94&&Math.abs(f.mid-best.mid)>tol*3))return null;
  return best;
 }
 const l=side(true,false),r=side(true,true),t=side(false,false),b=side(false,true);
 if(!l||!r||!t||!b)return null;
 function cross(v,u){
  const x=(v.intercept+v.slope*u.intercept)/(1-v.slope*u.slope);
  return {x,y:u.slope*x+u.intercept};
 }
 // Check the full upper edge against the colour just inside the cover.
 // Ignore neutral or multicoloured edges without consistent evidence.
 function refineTop(){
  const left=cross(l,t),right=cross(r,t),samples=[];
  const depth=Math.round(h*.08),gap=Math.max(1,Math.round(h*.004));
  function chroma(x,y){
   const j=4*(Math.round(y)*w+Math.round(x));
   return [data[j]-data[j+1],data[j+2]-data[j+1]];
  }
  for(let i=0;i<61;i++){
   const x=left.x+(right.x-left.x)*(.045+.91*i/60),y=t.intercept+t.slope*x;
   if(x<0||x>w-1||y<0||y+depth>=h-1)return;
   samples.push({x,y,c:chroma(x,y+depth)});
  }
  const med=k=>samples.map(p=>p.c[k]).sort((a,b)=>a-b)[30];
  const a=med(0),b=med(1),norm=Math.hypot(a,b);
  if(norm<38)return;
  const signal=c=>(c[0]*a+c[1]*b)/norm;
  const edges=[];
  for(const {x,y,c} of samples){
   if(signal(c)<norm*.6)continue;
   // Follow the coloured surface outwards to its first sustained boundary.
   for(let j=depth-2*gap;j>=-depth/2;j--){
    const v=Math.round(y+j);
    if(v<2*gap)break;
    if(signal(chroma(x,v+gap))>norm*.52&&signal(chroma(x,v-gap))<norm*.34&&signal(chroma(x,v-2*gap))<norm*.4){
     edges.push({x,y:v});break;
    }
   }
  }
  const tolerance=Math.max(2,h*.006);
  let best=[];
  for(const p of edges)for(const q of edges){
   if(q.x-p.x<(right.x-left.x)*.45)continue;
   const m=(q.y-p.y)/(q.x-p.x);
   if(Math.abs(m-t.slope)>.18)continue;
   const hits=edges.filter(e=>Math.abs(e.y-p.y-m*(e.x-p.x))<=tolerance);
   if(hits.length>best.length)best=hits;
  }
  if(best.length<34||best[0].x>samples[10].x||best.at(-1).x<samples[50].x)return;
  const avg=k=>best.reduce((s,p)=>s+p[k],0)/best.length;
  const x=avg('x'),y=avg('y');
  const slope=best.reduce((s,p)=>s+(p.x-x)*(p.y-y),0)/best.reduce((s,p)=>s+(p.x-x)**2,0);
  const intercept=y-slope*x;
  const shifts=[left,right].map(p=>slope*p.x+intercept-p.y);
  // Only correct a wedge of background, never trim a parallel printed band.
  if(Math.min(...shifts)<-tolerance*2||Math.min(...shifts)>2*tolerance||
     Math.max(...shifts)>depth||Math.max(...shifts)<2*tolerance)return;
  t.slope=slope;t.intercept=intercept;
 }
 refineTop();
 const points=[cross(l,t),cross(r,t),cross(r,b),cross(l,b)];
 if(points.some(p=>p.x<1||p.y<1||p.x>=w-1||p.y>=h-1))return null;
 const area=points.reduce((s,p,i)=>{const q=points[(i+1)%4];return s+p.x*q.y-p.y*q.x;},0)/2;
 return area>=w*h*.25&&area<=w*h*.98?orderCorners(points):null;
}

// Secondary detector for a light cover against a dark surround.
// Require one dominant connected surface and stable corners at two thresholds.
export function contrastCorners({width,height,data}){
 const stride=Math.max(1,Math.ceil(Math.max(width,height)/600));
 const w=Math.ceil(width/stride),h=Math.ceil(height/stride),n=w*h;
 const gray=new Uint8Array(n),rim=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*stride*(y*width+x);
  const value=gray[y*w+x]=data[i+3]===255?(data[i]+2*data[i+1]+data[i+2])/4:0;
  if(x<2||x>=w-2||y<2||y>=h-2)rim.push(value);
 }
 rim.sort((a,b)=>a-b);
 const bg=rim[Math.floor(rim.length/2)];
 if(bg>150||rim[Math.floor(rim.length*.8)]-bg>45)return null;
 function locate(threshold){
  const mask=gray.map(v=>v>=threshold?1:0),queue=new Int32Array(n);
  let found=null;
  for(let i=0;i<n;i++){
   if(!mask[i])continue;
   let count=1,clipped=false;
   queue[0]=i;mask[i]=0;
   const corners=[],scores=[-Infinity,-Infinity,-Infinity,-Infinity];
   function visit(j){if(mask[j]){mask[j]=0;queue[count++]=j;}}
   for(let k=0;k<count;k++){
    const j=queue[k],x=j%w,y=Math.floor(j/w);
    if(x<2||x>=w-2||y<2||y>=h-2)clipped=true;
    if(x)visit(j-1);
    if(x<w-1)visit(j+1);
    if(y)visit(j-w);
    if(y<h-1)visit(j+w);
    const values=[-x-y,x-y,x+y,y-x];
    for(let m=0;m<4;m++)if(values[m]>scores[m]){
     scores[m]=values[m];corners[m]={x:x*stride,y:y*stride};
    }
   }
   if(count<n*.10)continue;
   if(found||clipped||!orderCorners(corners))return null;
   const area=corners.reduce((sum,p,k)=>{
    const q=corners[(k+1)%4];return sum+p.x*q.y-p.y*q.x;
   },0)/2;
   const fill=count*stride*stride/area;
   if(area<width*height*.18||area>width*height*.94||fill<.62||fill>1.08)return null;
   found=corners;
  }
  return found;
 }
 const low=locate(bg+42),high=locate(bg+68);
 if(!low||!high||low.some((p,i)=>Math.hypot(p.x-high[i].x,p.y-high[i].y)>.022*Math.min(width,height)))return null;
 return low;
}

export async function runBatch(input,env=globalThis){
 const {document,crypto}=env;
 const files=Array.from(input.files),grid=document.getElementById('grid'),summary=document.getElementById('summary');
 if(!files.length)return;
 input.disabled=true;grid.replaceChildren();measurements.clear();samples.length=0;
 const records=[];
 let proposed=0,review=0,errors=0,changed=0,warnings=0;
 try{
  // Reload the first file last to check for cross-image state changes.
  for(const [index,file] of [...files,files[0]].entries()){
   const repeat=index===files.length;
   summary.textContent=repeat?'Repetindo a primeira foto…':'Analisando '+(index+1)+' de '+files.length;
   await new Promise(done=>setTimeout(done,0));
   const label=document.createElement('p'),thumb=document.createElement('canvas');
   if(!repeat){
    const box=document.createElement('section');box.append(label,thumb);grid.append(box);
   }
   let result;
   try{
    const img=await env.createImageBitmap(file);
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    try{
     const scale=Math.min(1,2400/Math.max(img.width,img.height));
     canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);
     ctx.drawImage(img,0,0,canvas.width,canvas.height);
    }finally{img.close();}
    const {width:w,height:h}=canvas,frame=ctx.getImageData(0,0,w,h);
    const diagnostic={};
    const points=detectPreview(canvas,frame,diagnostic);
    result=JSON.stringify(points);
    if(!repeat){
     const preview=thumb.getContext('2d');
     thumb.width=360;thumb.height=Math.round(360*h/w);
     preview.drawImage(canvas,0,0,thumb.width,thumb.height);
     label.textContent=(index+1)+' · '+(points||diagnostic.options?diagnostic.method:'Contorno incerto');

     for(const outline of (points?[points]:diagnostic.options||[])){
      preview.beginPath();
      for(const p of outline)preview.lineTo(p.x*thumb.width/w,p.y*thumb.height/h);
      preview.closePath();preview.strokeStyle='#111';preview.lineWidth=5;preview.stroke();
      preview.strokeStyle=points?'#00ffbd':outline===diagnostic.options[0]?'#ffbf36':'#fb70ff';preview.lineWidth=2;preview.stroke();
     }
     if(document.getElementById('marks-in'))try{
     const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
     const id=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
     const title=label.textContent;
     const base=preview.getImageData(0,0,thumb.width,thumb.height);
     const paint=()=>{
      const q=references.get(id);
      const error=q&&points?cornerError(q.map(p=>({x:p.x*w,y:p.y*h})),points):null;
      preview.putImageData(base,0,0);
      if(q)drawReference(preview,restoreMarks(q,thumb.width,thumb.height));
      label.textContent=markLabel(title,q,error);
     };
     measurements.set(label,paint);paint();
     samples.push({id,file,index:index+1,w,h,points,diagnostic});
     thumb.style.cursor='zoom-in';thumb.onclick=()=>editMarks(file,id);
     }catch(err){
      measurements.delete(label);
      warnings++;
      label.textContent+=' · Marcação indisponível';
      console.warn('BIE: referência indisponível',err.name);
     }
     if(points)proposed++;else if(diagnostic.options)review++;
    }
    canvas.width=0;
   }catch{result='error';if(!repeat){errors++;label.textContent=(index+1)+' · Erro de processamento';thumb.width=0;}}
   if(repeat)changed=result==='error'||records[0]==='error'?'inconclusiva':result===records[0]?'igual':'diferente';
   else records.push(result);
  }
  summary.textContent=proposed+'/'+files.length+' sugestões · '+review+' divergências · '+(files.length-proposed-errors-review)+' incertos · '+errors+' erros'+(warnings?' · '+warnings+' avisos de marcação':'')+' · Repetição da primeira foto: '+changed;
 }finally{input.disabled=false;input.value='';}
}

// Check whether both side boundaries continue above a proposed title cut.
// Expand only when a continuous outer seam joins the extended sides.
// Inspect both ends of a sideways cover without rotating the image buffer.
export function checkLateralEdges(frame,corners,diagnostic={}){
 const {width,height,data}=frame;
 const [a,b,c,d]=corners;
 if(b.x-a.x+c.x-d.x<1.1*(d.y-a.y+c.y-b.y))return corners;
 let result=corners;
 for(const right of [true,false]){
  const log={side:right?'R':'L',stage:'geometry'};
  (diagnostic.ends??=[]).push(log);
  const local=orderCorners(result.map(({x,y})=>({x:y,y:right?width-1-x:x})));
  if(!local)continue;
  const offset=(u,v)=>4*(u*width+(right?width-1-v:v));
  let extended=checkUpperEdge({width:height,height:width,data},local,offset);
  if(!extended||extended===local)extended=traceEnd(local,offset,data,height,width,log);
  if(!extended||extended===local)continue;
  const dx=local[0].y-extended[0].y,dy=local[1].y-extended[1].y;
  const span=local[1].x-local[0].x;
  log.stage="size";log.extension=[dx/span,dy/span];
  if(Math.max(dx,dy)>span*.30||Math.max(dx,dy)<span*.035)continue;
  if(Math.min(dx,dy)<span*.035&&Math.min(dx,dy)!==0)continue;
  const updated=orderCorners(extended.map(({x,y})=>({x:right?width-1-y:y,y:x})));
  if(updated){result=updated;log.stage='extended';}
 }
 return result;
}

export function checkUpperEdge({width:w,height:h,data},q,offsetAt=null){
 const [a,b,c,d]=q;
 const height=Math.min(d.y-a.y,c.y-b.y);
 const step=Math.max(1,Math.round(height/300));
 const limit=Math.min(height*(offsetAt ? .24 : .16),a.y-3*step,b.y-3*step);
 if(limit<6*step)return q;
 const extend=(p,r,y)=>({x:p.x+y*(p.x-r.x)/(r.y-p.y),y:p.y-y});
 function edge(x,y,dx,dy){
  const x1=Math.round(x-dx),x2=Math.round(x+dx),y1=Math.round(y-dy),y2=Math.round(y+dy);
  if(x1<0||y1<0||x2>=w||y2>=h)return 0;
  const i=offsetAt?offsetAt(x1,y1):4*(y1*w+x1),j=offsetAt?offsetAt(x2,y2):4*(y2*w+x2);
  return Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]));
 }
 function continuation(p,r){
  let hits=0,last=0;
  for(let k=2*step;k<=limit;k+=step){
   const v=extend(p,r,k);
   let strength=0;
   for(let offset=-2;offset<=2;offset++)strength=Math.max(strength,edge(v.x+offset*step,v.y,2*step,0));
   if(strength>=32){hits++;if(hits>=.7*(k/step-1))last=k;}
  }
  return last;
 }
 const left=continuation(a,d),right=continuation(b,c);
 if(Math.min(left,right)<5*step)return q;
 let best=0,out=null;
 for(let i=4*step;i<=Math.min(limit,left+2*step);i+=step){
  for(let j=4*step;j<=Math.min(limit,right+2*step);j+=step){
   if(Math.abs(i-j)>height*.065)continue;
   const l=extend(a,d,i),r=extend(b,c,j);
   if(l.x<1||r.x>=w-1)continue;
   let hits=0,score=0;
   for(let k=1;k<40;k++){
    const t=k/40;
    const value=edge(l.x+(r.x-l.x)*t,l.y+(r.y-l.y)*t,0,2*step);
    if(value>=24){hits++;score+=Math.min(80,value);}
   }
   if(hits<(offsetAt?28:25))continue;
   score=score/3120+.45*(i+j)/(left+right);
   if(score>best){best=score;out=[l,r,c,d];}
  }
 }
 if(!out)return Math.min(left,right)>height*.04?null:q;
 return orderCorners(out);
}

// Search whole sides together when central scanlines are obscured by artwork.
// Score directional transitions over the actual segment between intersections.
export function outlineProposal({width,height,data},colorOnly=false){
 const step=Math.max(1,Math.ceil(Math.max(width,height)/360));
 const w=Math.floor(width/step),h=Math.floor(height/step);
 if(Math.min(w,h)<64)return null;
 const pixel=new Float32Array(w*h*3);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const k=(y*w+x)*3;
  for(let j=0;j<step;j++)for(let i=0;i<step;i++){
   const pos=((y*step+j)*width+x*step+i)*4;
   for(let c=0;c<3;c++)pixel[k+c]+=data[pos+c]/(step*step);
  }
 }
 if(colorOnly){
  let saturated=0;
  for(let k=0;k<pixel.length;k+=3){
   const range=Math.max(pixel[k],pixel[k+1],pixel[k+2])-Math.min(pixel[k],pixel[k+1],pixel[k+2]);
   if(range>70)saturated++;
   if(colorOnly==='hue'){
    // Preserve hue changes between neighbouring highly saturated covers.
    const avg=(pixel[k]+pixel[k+1]+pixel[k+2])/3;
    for(let c=k;c<k+3;c++)pixel[c]=Math.max(0,Math.min(255,128+2*(pixel[c]-avg)));
   }else pixel[k]=pixel[k+1]=pixel[k+2]=Math.min(255,range*2);
  }
  if(saturated<w*h*.12)return null;
 }
 const candidates=[];
 for(const vertical of [true,false]){
  const size=vertical?w:h,span=vertical?h:w;
  const gradient=new Float32Array(w*h);
  const across=vertical?3:3*w,along=vertical?3*w:3;
  for(let t=1;t<span-1;t++)for(let x=1;x<size-1;x++){
   const p=x*across+t*along;
   let edge=0;
   for(let c=p;c<p+3;c++){
    const diff=Math.abs(pixel[c-across]-pixel[c+across]);
    const noise=Math.abs(pixel[c-along]-pixel[c+along]);
    edge=Math.max(edge,diff-.55*noise);
   }
   gradient[t*size+x]=Math.min(1,Math.max(0,(edge-10)/42));
  }
  const response=(m,b,t)=>{
   const x=Math.round(m*(t-span/2)+b);
   if(x<2||x>=size-2)return 0;
   const i=t*size+x;
   return Math.max(gradient[i],.83*gradient[i-1],.83*gradient[i+1]);
  };
  for(const end of [false,true]){
   const lines=[];
   for(let k=-24;k<=24;k++){
    const m=k/100;
    for(let u=3;u<size*.37;u++){
     const b=end?size-u:u;
     let total=0;
     for(let t=2;t<span-2;t+=2)total+=response(m,b,t);
     if(total>span*.09)lines.push({m,b,offset:b-m*span/2,total,response});
    }
   }
   lines.sort((a,b)=>b.total-a.total);
   const distinct=[];
   for(const line of lines){
    if(distinct.every(l=>Math.abs(l.b-line.b)>size*.025))distinct.push(line);
    if(distinct.length===5)break;
   }
   if(!distinct.length)return null;
   candidates.push(distinct);
  }
 }
 const cross=(v,u)=>{
  const x=(v.offset+v.m*u.offset)/(1-v.m*u.m);
  return {x,y:u.m*x+u.offset};
 };
 function support(line,start,stop){
  let sum=0,first=0,last=0;
  for(let i=0;i<40;i++){
   const r=line.response(line.m,line.b,Math.round(start+(stop-start)*(i+.5)/40));
   sum+=r;if(i<8)first+=r;if(i>=32)last+=r;
  }
  if(first<1.4||last<1.4)return 0;
  return sum/40;
 }
 const options=[];
 for(const l of candidates[0])for(const r of candidates[1])
 for(const t of candidates[2])for(const b of candidates[3]){
  if(Math.abs(l.m-r.m)>.2||Math.abs(t.m-b.m)>.2)continue;
  const a=cross(l,t),d=cross(l,b),e=cross(r,t),f=cross(r,b);
  const q=[a,e,f,d];
  if(q.some(p=>p.x<2||p.y<2||p.x>=w-2||p.y>=h-2))continue;
  const dx=(e.x+f.x-a.x-d.x)/2,dy=(d.y+f.y-a.y-e.y)/2;
  const area=dx*dy/(w*h),ratio=Math.min(dx,dy)/Math.max(dx,dy);
  if(area<.23||area>.93||ratio<.45||ratio>.94)continue;
  const scores=[support(l,a.y,d.y),support(r,e.y,f.y),support(t,a.x,e.x),support(b,d.x,f.x)];
  const weak=Math.min(...scores),avg=scores.reduce((s,x)=>s+x)/4;
  if(weak<.33||avg<.56)continue;
  options.push({q,avg,score:avg+.25*weak+.24*area});
 }
 options.sort((a,b)=>b.score-a.score);
 const top=options[0];
 if(top&&options.some(o=>o.avg>=top.avg*.9&&o.q.every((p,i)=>Math.hypot(p.x-top.q[i].x,p.y-top.q[i].y)>.055*Math.min(w,h))))return null;
 if(!top||options.some(o=>o.score>top.score-.035&&o.q.some((p,i)=>Math.hypot(p.x-top.q[i].x,p.y-top.q[i].y)>.05*Math.min(w,h))))return null;
 return orderCorners(top.q.map(p=>({x:(p.x+.5)*step-.5,y:(p.y+.5)*step-.5})));
}

const references=new Map(),measurements=new Map();
export function cornerError(reference,detected){
 const q=orderCorners(reference),r=orderCorners(detected);
 if(!q||!r)return null;
 const length=Math.min(...q.map((p,i)=>Math.hypot(p.x-q[(i+1)%4].x,p.y-q[(i+1)%4].y)));
 return Math.max(...q.map((p,i)=>Math.hypot(p.x-r[i].x,p.y-r[i].y)))/length;
}
export function validMarks(points){
 return !!orderCorners(points)&&points.every(({x,y})=>x>=0&&y>=0&&x<=1&&y<=1);
}
export function setupMarks(document=globalThis.document){
 const el=id=>document.getElementById(id);
 if(el('diagnose'))el('diagnose').onclick=()=>exportReport(el);
 el('marks-out').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify([...references])],{type:'application/json'}));
  link.download='bie-cantos.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
 };
 el('marks-in').onchange=async e=>{
  const input=e.target;
  if(!input.files.length)return;
  try{
   const rows=JSON.parse(await input.files[0].text());
   if(!Array.isArray(rows)||!rows.every(([id,q])=>/^[0-9a-f]{64}$/.test(id)&&validMarks(q)))throw Error();
   for(const [id,q] of rows)references.set(id,q.map(({x,y})=>({x,y})));
   measurements.forEach(f=>f());el('mark-info').textContent=rows.length+' referências importadas.';
  }catch{el('mark-info').textContent='Arquivo de referências inválido.';}
  input.value='';
 };
}
async function editMarks(file,id){
 const el=id=>document.getElementById(id),dialog=el('editor'),canvas=el('detail');
 const img=await createImageBitmap(file);
 canvas.width=img.width;canvas.height=img.height;
 const ctx=canvas.getContext('2d'),points=restoreMarks(references.get(id),canvas.width,canvas.height);
 let saved=points.length===4;
 function draw(){
  ctx.drawImage(img,0,0);
  el('commit-marks').disabled=true;
  if(points.length===4){
   const q=orderCorners(points);
   if(!q){points.length=0;el('hint').textContent='Marque quatro cantos distintos.';return;}
   ctx.beginPath();for(const p of q)ctx.lineTo(p.x,p.y);
   ctx.closePath();ctx.strokeStyle='#00ffbc';ctx.lineWidth=canvas.width/220;ctx.stroke();
  }
  for(const p of points){
   ctx.beginPath();ctx.arc(p.x,p.y,canvas.width/110,0,2*Math.PI);ctx.fillStyle='#00ffbc';ctx.fill();ctx.strokeStyle='#111';ctx.lineWidth=canvas.width/500;ctx.stroke();
  }
  el('hint').textContent=saved?'Referência salva · Clique na foto para remarcar. Cancelar mantém os pontos anteriores.':points.length===4?'4/4 · Clique em Usar referência para salvar.':points.length+'/4 cantos · Marque os cantos restantes.';
  el('commit-marks').disabled=points.length!==4;
 }
 canvas.onclick=e=>{
  const b=canvas.getBoundingClientRect();
  saved=false;
  if(points.length===4)points.length=0;
  points.push({x:(e.clientX-b.left)*canvas.width/b.width,y:(e.clientY-b.top)*canvas.height/b.height});draw();
 };
 el('commit-marks').onclick=()=>{
  if(points.length!==4)return;
  references.set(id,points.map(p=>({x:p.x/canvas.width,y:p.y/canvas.height})));
  measurements.forEach(f=>f());el('mark-info').textContent=references.size+' referências em memória. Exporte antes de fechar.';
  dialog.close();
 };
 dialog.onclose=()=>{img.close();canvas.width=0;};
 draw();dialog.showModal();
}

export function restoreMarks(q,w,h){
 return q?q.map(({x,y})=>({x:x*w,y:y*h})):[];
}
export function markLabel(title,q,error){
 if(!q)return title;
 return title+' · Manual ✓'+(error==null?' · sem recorte automático':' · desvio '+(error*100).toFixed(1)+'%');
}
function drawReference(ctx,points){
 const q=orderCorners(points);
 if(!q)return;
 ctx.save();
 ctx.beginPath();
 for(const p of q)ctx.lineTo(p.x,p.y);
 ctx.closePath();ctx.strokeStyle='#102439';ctx.lineWidth=6;ctx.stroke();
 ctx.strokeStyle='#50caff';ctx.lineWidth=3;ctx.stroke();
 for(const p of q){
  ctx.beginPath();ctx.arc(p.x,p.y,6,0,2*Math.PI);
  ctx.fillStyle='#50caff';ctx.fill();ctx.strokeStyle='#102439';ctx.lineWidth=2;ctx.stroke();
 }
 ctx.restore();
}

// Secondary check for foiled or low-contrast end strips. Require support
// at both rails, a continuous transverse boundary and a drop beyond it.
function traceEnd(q,index,data,w,h,log){
 const [a,b,c,d]=q,span=b.x-a.x;
 const step=Math.max(1,Math.round(span/160));
 const limit=Math.min(span*.29,a.y-4*step,b.y-4*step);
 log.stage='margin';log.limit=limit/span;
 if(limit<8*step)return null;
 function contrast(x,y,dx,dy){
  const u=Math.round(x),v=Math.round(y);
  if(u<dx||v<dy||u+dx>=w||v+dy>=h)return 0;
  const p=index(u-dx,v-dy),r=index(u+dx,v+dy);
  return Math.max(...[0,1,2].map(i=>Math.abs(data[p+i]-data[r+i])));
 }
 function rail(p,r){
  const list=[];
  const x=k=>p.x+k*(p.x-r.x)/(r.y-p.y);
  const strength=k=>{
   let best=0;
   for(let i=-3;i<=3;i++)best=Math.max(best,contrast(x(k)+i*step,p.y-k,2*step,0));
   return Math.min(1,best/35);
  };
  let sum=0;
  for(let k=step;k<=limit;k+=step){
   sum+=strength(k);
   if(k<span*.055||k<6*step)continue;
   const support=sum*step/k;
   if(support<.66)continue;
   const outside=(strength(k+3*step)+strength(k+5*step)+strength(k+7*step))/3;
   list.push({x:x(k),y:p.y-k,k,support,drop:support-outside});
  }
  return list;
 }
 const left=rail(a,d),right=rail(b,c);
 // On a skewed book the printed band may meet one corner of the true edge.
 // Permit that corner to stay fixed only with strong evidence at the other end.
 log.rails=[left.length,right.length];
 const anchored=(left.length===0)!==(right.length===0);
 log.anchored=anchored;
 if(anchored){
  const p=left.length?b:a;
  (left.length?right:left).push({x:p.x,y:p.y,k:0,support:0,drop:0});
 }
 log.stage='support';log.pairs=0;log.hits=0;log.score=0;
 if(left.length&&right.length)log.stage='outside';
 let best=0,result=null;
 for(const l of left)for(const r of right){
  if(l.x<1||r.x>=w-1||Math.abs(l.k-r.k)>span*(anchored ? .25:.18)||l.drop+r.drop<(anchored ? .5:.35))continue;
  let hits=0,total=0;
  for(let i=1;i<40;i++){
   const t=i/40,x=l.x+t*(r.x-l.x),y=l.y+t*(r.y-l.y);
   const v=contrast(x,y,0,2*step);
   if(v>=19)hits++;
   total+=Math.min(65,v);
  }
  const score=total/2535+.2*(l.drop+r.drop);
  log.pairs++;log.hits=Math.max(log.hits,hits);
  if(hits>=28)log.score=Math.max(log.score,score);
  log.stage=log.hits>=28?'score':'boundary';
  if(hits>=(anchored?33:28)&&score>best&&score>(anchored ? .78:.65)){
   best=score;result=[{x:l.x,y:l.y},{x:r.x,y:r.y},c,d];
  }
 }
 // A missing rail can be low contrast along the full printed strip.
 // Test a straight continuation only if the perpendicular edge stops at
 // the book corners instead of continuing across the background.
 if(!result&&anchored){
  log.stage='partial-rail';
  let choice=null,score=0;
  const project=(p,r,k)=>({x:p.x+k*(p.x-r.x)/(r.y-p.y),y:p.y-k});
  for(const known of (log.rails[0]?left:right)){
   for(let k=step*6;k<=limit;k+=step){
    if(Math.abs(known.k-k)>span*.12)continue;
    const l=log.rails[0]?known:project(a,d,k);
    const r=log.rails[1]?known:project(b,c,k);
    if(l.x<1||r.x>=w-1)continue;
    const sample=(i,delta=0)=>{
     const t=i/40;
     return contrast(l.x+t*(r.x-l.x),l.y+t*(r.y-l.y)+delta,0,2*step);
    };
    let hits=0,total=0,baseline=0;
    for(let i=1;i<40;i++){
     const v=sample(i);
     if(v>=22)hits++;
     total+=Math.min(v,80);
     baseline+=Math.min(sample(i,-4*step),80);
    }
    log.partialHits=Math.max(log.partialHits||0,hits);
    if(hits<33||total<39*34||baseline>total*.55)continue;
    if([-4,-3,-2,42,43,44].filter(i=>sample(i)>=22).length>2)continue;
    const quality=total-baseline*.6;
    if(quality>score){
     score=quality;
     choice=[{x:l.x,y:l.y},{x:r.x,y:r.y},c,d];
    }
   }
  }
  if(choice){result=choice;log.partial=true;}
 }
 return result;
}

const samples=[];
export function reportRow({index,w,h,points,diagnostic},marks){
 const target=restoreMarks(marks,w,h);
 const deviation=q=>q?cornerError(target,q):null;
 return {index,w,h,method:points?diagnostic.method:diagnostic.options?'review':'none',
  error:deviation(points),routes:Object.fromEntries(Object.entries(diagnostic.routes||{}).map(([key,q])=>[key,deviation(q)])),
  ends:diagnostic.ends||[]};
}
export function uniqueMarkedSamples(samples,references){
 const marked=samples.filter(s=>references.has(s.id));
 const list=[...new Map(marked.map(s=>[s.id,s])).values()];
 return {list,duplicateSelections:marked.length-list.length};
}
async function exportReport(el){
 const {list,duplicateSelections}=uniqueMarkedSamples(samples,references);
 const info=el('mark-info');
 if(!list.length){info.textContent='Carregue as fotos e importe os cantos primeiro.';return;}
 const buttons=['diagnose','batch','marks-in'].map(el);
 buttons.forEach(b=>b.disabled=true);
 const rows=[];
 try{
  for(const sample of list){
   info.textContent='Comparando resoluções · '+(rows.length+1)+'/'+list.length;
   const marks=references.get(sample.id);
   const row=reportRow(sample,marks);
   row.scales=[];
   const img=await createImageBitmap(sample.file);
   try{
    for(const side of [960,480]){
     if(Math.max(sample.w,sample.h)<=side)continue;
     await new Promise(done=>setTimeout(done,0));
     const canvas=document.createElement('canvas'),scale=side/Math.max(img.width,img.height);
     const w=canvas.width=Math.round(img.width*scale),h=canvas.height=Math.round(img.height*scale);
     const ctx=canvas.getContext('2d');
     ctx.drawImage(img,0,0,w,h);
     const diagnostic={},points=detectCoverCorners(ctx.getImageData(0,0,w,h),diagnostic);
     row.scales.push(reportRow({w,h,points,diagnostic},marks));
     canvas.width=0;
    }
   }finally{img.close();}
   rows.push(row);
  }
  const data=JSON.stringify({version:2,distinctPhotos:list.length,duplicateSelections,rows},(_,v)=>typeof v==='number'?Number(v.toFixed(4)):v);
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  link.download='bie-diagnostico.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
  info.textContent=rows.length+' fotos comparadas. Diagnóstico gerado.';
 }catch{info.textContent='Falha ao gerar diagnóstico. Confira os arquivos locais.';}
 finally{buttons.forEach(b=>b.disabled=false);}
}

function edgeFits({width:w,height:h,data},q,i){
 const a=q[i],b=q[(i+1)%4],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy),nx=dy/len,ny=-dx/len;
 const step=Math.max(1,Math.round(Math.min(w,h)/400)),max=Math.min(w,h)*.57;
 function contrast(x,y){
  const u=Math.round(x),v=Math.round(y);
  if(u<2*step||v<2*step||u>=w-2*step||v>=h-2*step)return 0;
  const p=(u+v*w)*4,d=4*(Math.round(nx*step)+Math.round(ny*step)*w),t=4*(Math.round(ny*step)-Math.round(nx*step)*w);
  let best=0;
  for(let k=p;k<p+3;k++){
   const delta=Math.max(Math.abs(data[k+d]-data[k-d]),Math.abs(data[k]-data[k+d]),Math.abs(data[k]-data[k-d]));
   best=Math.max(best,delta-.5*Math.abs(data[k+t]-data[k-t]));
  }
  const chroma=j=>data[j]-data[j+2];
 best=Math.max(best,Math.abs(chroma(p+d)-chroma(p-d))-.4*Math.abs(chroma(p+t)-chroma(p-t)));
 return Math.min(1,best/19);
 }
 const fits=[];
 for(let offset=-step*4;offset<max;offset+=step){
  for(let slope=-.12;slope<=.12;slope+=.01){
   let score=0,hits=0;
   for(let j=0;j<48;j++){
    const t=(j+.5)/48,k=offset+(t-.5)*slope*len;
    const val=contrast(a.x+dx*t+nx*k,a.y+dy*t+ny*k);
    score+=val;if(val>.39)hits++;
   }
   if(hits>=24)fits.push({offset,slope:+slope.toFixed(2),score:Math.round(score*100/48),hits});
  }
 }
 const list=[];
 for(const f of fits.sort((a,b)=>b.score-a.score))if(list.every(p=>Math.abs(p.offset-f.offset)>4*step))list.push(f);
 return list.slice(0,6)
}
// Independent proposal for review. No annotation or catalogue input.
export function refineOutline(frame,q){
 if(!q)return null;
 const {width:w,height:h}=frame;
 const unit=Math.max(1,Math.round(Math.min(w,h)/400));
 const sides=q.map((p,i)=>{
  const r=q[(i+1)%4],dx=r.x-p.x,dy=r.y-p.y,len=Math.hypot(dx,dy);
  const fits=edgeFits(frame,q,i);
  const near=fits.find(f=>Math.abs(f.offset)<=4*unit&&Math.abs(f.slope)<=.08);
  const baseline=near?.hits||0;
  const outer=fits.filter(f=>f.offset>unit*5&&f.offset>Math.abs(f.slope)*len/2&&
   (f.offset<=len*.22?f.hits>=28&&f.score>=50&&f.hits>=baseline+4:f.hits>=43&&f.score>=86&&f.hits>=baseline+4&&f.score>=(near?.score||0)+12));
  const fit=outer.sort((a,b)=>b.hits-a.hits)[0]||near;
  if(!fit)return null;
  const shift=(point,k)=>({x:point.x+k*dy/len,y:point.y-k*dx/len});
  return {a:shift(p,fit.offset-fit.slope*len/2),b:shift(r,fit.offset+fit.slope*len/2),hits:fit.hits,moved:fit!==near};
 });
 if(sides.some(s=>!s)||!sides.some(s=>s.moved)||sides.filter(s=>s.moved).length>1)return null;
 if(sides.reduce((total,s)=>total+s.hits,0)<.82*4*48||sides.filter(s=>s.hits>=36).length<3)return null;
 const points=sides.map(({a,b},i)=>{
  const {a:c,b:d}=sides[(i+3)%4];
  const dx=b.x-a.x,dy=b.y-a.y,ex=d.x-c.x,ey=d.y-c.y;
  const t=((c.x-a.x)*ey-(c.y-a.y)*ex)/(dx*ey-dy*ex);
  return {x:a.x+t*dx,y:a.y+t*dy};
 });
 if(points.some(p=>p.x<-.012*w||p.x>1.012*w||p.y<-.012*h||p.y>1.012*h))return null;
 const clipped=points.map(p=>({x:Math.max(0,Math.min(w-1,p.x)),y:Math.max(0,Math.min(h-1,p.y))}));
 const lens=clipped.map((p,i)=>Math.hypot(p.x-clipped[(i+1)%4].x,p.y-clipped[(i+1)%4].y));
 const ratio=(lens[0]+lens[2])/(lens[1]+lens[3]);
 if(Math.min(ratio,1/ratio)<.46||Math.min(ratio,1/ratio)>.86)return null;
 if(lens.some((l,i)=>l>1.3*lens[(i+2)%4]))return null;
 return orderCorners(clipped);
}
export function chooseRefinement(options){
 if(options.length===1)return options[0];
 if(options.length!==2)return null;
 const [a,b]=options;
 const delta=Math.max(cornerError(a,b)??Infinity,cornerError(b,a)??Infinity);
 if(delta>=.08)return null;
 const area=q=>q.reduce((s,p,i)=>s+p.x*q[(i+1)%4].y-p.y*q[(i+1)%4].x,0);
 return area(a)>=area(b)?a:b;
}
