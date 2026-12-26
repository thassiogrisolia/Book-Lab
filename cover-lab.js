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
   status('Clique nos quatro cantos da capa na foto.');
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
