// OpenCV.js adapter. Caller supplies initialized cv and a decoded image/canvas.
export function rectifyCover(cv,source,{maxSide=1600,minAreaRatio=.25}={}){
 if(!cv?.Mat||!source||!Number.isFinite(maxSide)||maxSide<32||maxSide>4096||!(minAreaRatio>0&&minAreaRatio<=1))throw Error('Invalid image processing input');
 const owned=[];const own=x=>(owned.push(x),x);
 try{
  const src=own(cv.imread(source));
  if(!src.rows||!src.cols)throw Error('Empty image');
  const gray=own(new cv.Mat()),edges=own(new cv.Mat()),contours=own(new cv.MatVector()),hierarchy=own(new cv.Mat());
  cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
  cv.GaussianBlur(gray,gray,new cv.Size(5,5),0);
  cv.Canny(gray,edges,50,150);
  cv.findContours(edges,contours,hierarchy,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE);
  let best=null;
  for(let i=0;i<contours.size();i++){
   const c=contours.get(i),p=new cv.Mat();
   try{
    cv.approxPolyDP(c,p,.02*cv.arcLength(c,true),true);
    if(p.rows!==4||!cv.isContourConvex(p))continue;
    const area=Math.abs(cv.contourArea(p));
    if(area<src.rows*src.cols*minAreaRatio||area>src.rows*src.cols*.98)continue;
    const points=Array.from({length:4},(_,j)=>({x:p.data32S[j*2],y:p.data32S[j*2+1]}));
    if(points.some(q=>q.x<2||q.y<2||q.x>=src.cols-2||q.y>=src.rows-2))continue;
    if(!best||area>best.area)best={area,points};
   }finally{p.delete();c.delete();}
  }
  if(!best)return {state:'no-reliable-contour',canvas:null,fidelityVerified:false};
  const corners=orderCorners(best.points);
  if(!corners)return {state:'ambiguous-contour',canvas:null,fidelityVerified:false};
  const [tl,tr,br,bl]=corners;
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  let w=Math.max(distance(tl,tr),distance(bl,br)),h=Math.max(distance(tl,bl),distance(tr,br));
  const scale=Math.min(1,maxSide/Math.max(w,h));w=Math.round(w*scale);h=Math.round(h*scale);
  if(w<32||h<32)return {state:'insufficient-resolution',canvas:null,fidelityVerified:false};
  const from=own(cv.matFromArray(4,1,cv.CV_32FC2,corners.flatMap(p=>[p.x,p.y])));
  const to=own(cv.matFromArray(4,1,cv.CV_32FC2,[0,0,w-1,0,w-1,h-1,0,h-1]));
  const transform=own(cv.getPerspectiveTransform(from,to)),out=own(new cv.Mat());
  cv.warpPerspective(src,out,transform,new cv.Size(w,h),cv.INTER_LINEAR,cv.BORDER_REPLICATE);
  const canvas=document.createElement('canvas');cv.imshow(canvas,out);
  return {state:'rectified-candidate',canvas,corners,width:w,height:h,areaRatio:best.area/(src.rows*src.cols),fidelityVerified:false};
 }finally{for(const x of owned.reverse())x.delete();}
}
export function orderCorners(points){
 if(!Array.isArray(points)||points.length!==4||points.some(p=>!Number.isFinite(p?.x)||!Number.isFinite(p?.y)))return null;
 const by=(f)=>[...points].sort((a,b)=>f(a)-f(b));
 const sums=by(p=>p.x+p.y),diffs=by(p=>p.x-p.y);
 const ordered=[sums[0],diffs[3],sums[3],diffs[0]];
 if(new Set(ordered).size!==4)return null;
 const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
 if(ordered.some((p,i)=>cross(p,ordered[(i+1)%4],ordered[(i+2)%4])<=0))return null;
 return ordered;
}
