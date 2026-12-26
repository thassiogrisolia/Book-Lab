import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseRefinement,refineOutline,detectPreview,reportRow,checkLateralEdges,runBatch,uniqueMarkedSamples,setupMarks,restoreMarks,markLabel,cornerError,validMarks,compareOutlines,outlineProposal,checkUpperEdge,contrastCorners,detectCoverCorners,rectifyPixels,reviewPair} from '../cover-lab.js';
const data=Uint8ClampedArray.from({length:64*64*4},(_,i)=>i%4===0?(i/4)%64:i%4===1?Math.floor(i/256):255);
const source={data,width:64,height:64};
const q=[{x:10,y:5},{x:52,y:8},{x:58,y:60},{x:3,y:58}];
test('perspective correction maps four corners independent of click order',()=>{
 const {pixels,width,height}=rectifyPixels(source,[q[2],q[1],q[3],q[0]]);
 [0,width-1,width*height-1,width*(height-1)].forEach((n,i)=>assert.deepEqual([...pixels.slice(4*n,4*n+2)],[q[i].x,q[i].y]));
});
test('reject invalid and external points',()=>{
 for(const p of [[],[...q.slice(1),q[2]],[...q.slice(1),{x:-1,y:0}]])assert.throws(()=>rectifyPixels(source,p));
});
const pair={bookId:'test',referenceId:'one',original:'raw',crop:'crop',art:'new',checked:{quality:true,text:true,art:true}};
test('no export of private sources',()=>{for(const art of ['raw','crop'])assert.throws(()=>reviewPair({...pair,art}));});
test('each independent review is required',()=>{
 for(const key of Object.keys(pair.checked))assert.equal(reviewPair({...pair,checked:{...pair.checked,[key]:false}}).patch,null);
 assert.equal(reviewPair(pair).patch.origin,'reconstructed');
});
function scene(inside){
 const width=300,height=400,data=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const p=(y*width+x)*4;
  data[p]=inside(x,y)?190:42;data[p+3]=255;
 }
 return {data,width,height};
}
test('local detector recovers skewed cover and does not change pixels',()=>{
 const src=scene((x,y)=>x>=25+.05*y&&x<=260+.05*y&&y>=45-.1*x&&y<=370-.05*x);
 const original=src.data.slice();
 const corners=detectCoverCorners(src);
 assert.equal(corners?.length,4);
 corners.forEach(({x,y},i)=>{
  assert.ok(Math.abs(x-.05*y-([0,3].includes(i)?25:260))<4);
  assert.ok(Math.abs(y+(i<2 ? .1 : .05)*x-(i<2?45:370))<4);
 });
 assert.deepEqual(src.data,original);
});
test('flat, clipped and competing contours require manual corners',()=>{
 for(const f of [()=>true,(x,y)=>x<260&&y>35&&y<360,
  (x,y)=>x>25&&x<275&&y>30&&y<370&&!(x>55&&x<245&&y>60&&y<340)])
  assert.equal(detectCoverCorners(scene(f)),null);
});
test('partly occluded edge retains enough support',()=>{
 const corners=detectCoverCorners(scene((x,y)=>x>30&&x<270&&y>40&&y<360&&!(x<50&&y>175&&y<220)));
 assert.equal(corners?.length,4);
});

function stripedBackground(top,light=132){
 const src=scene(()=>false);
 for(let y=0;y<400;y++)for(let x=0;x<300;x++){
  const i=(y*300+x)*4;
  const base=y<20?5:light;
  const cover=x>=25&&x<=265&&y>=top(x)&&y<=365;
  src.data.set(cover?[180,145,48,255]:[base,base,base,255],i);
 }
 return src;
}
test('oblique top wins over a strong horizontal background seam',()=>{
 const corners=detectCoverCorners(stripedBackground(x=>40-.075*x));
 assert.ok(corners);
 assert.ok(Math.abs(corners[0].y-38)<4);
 assert.ok(Math.abs(corners[1].y-20)<4);
});
test('ambiguous bright seam can defer to manual review',()=>{
 const q=detectCoverCorners(stripedBackground(x=>40-.075*x,195));
 assert.ok(!q||Math.abs(q[0].y-38)<4);
});

// Geometry approximated from the reported preview. No private pixels stored.
function lightBook(scale=1){
 const width=307*scale,height=413*scale,data=new Uint8ClampedArray(width*height*4);
 for(let i=0;i<width*height;i++){
  const x=i%width/scale,y=Math.floor(i/width)/scale;
  const book=x>=78-.02*(y-111)&&x<=247+.066*(y-90)&&y>=111-.123*(x-78)&&y<=366+.05*(x-72);
  const ink=y>118&&y<204&&x>92&&x<230&&x%12<5&&y%28<21;
  const v=book?(ink?36:202):x<21?32:y>388&&y<395&&x%5<2?240:x>240&&x<280?26:72;
  data.set([v,v,v,255],4*i);
 }
 return {width,height,data};
}
test('offset pale cover with dark lettering, shadow and camera stamp',()=>{
 for(const scale of [1,3]){
  const frame=lightBook(scale);
  for(const detect of [contrastCorners,detectCoverCorners]){
   const q=detect(frame);assert.ok(q);
   [[78,111],[247,90],[266,376],[73,366]].forEach(([x,y],i)=>{
    assert.ok(Math.hypot(q[i].x/scale-x,q[i].y/scale-y)<5);
   });
  }
 }
});
test('contrast fallback refuses clipped or competing light areas',()=>{
 for(const f of [(x,y)=>x<220&&y>60&&y<350,(x,y)=>y>50&&y<350&&((x>10&&x<130)||(x>165&&x<285))]){
  const frame=scene(f);
  for(let i=0;i<frame.data.length;i+=4)frame.data[i+1]=frame.data[i+2]=frame.data[i];
  assert.equal(contrastCorners(frame),null);
 }
});

function faintCover(){
 const frame=scene((x,y)=>x>38&&x<260&&y>61&&y<354);
 for(let i=0;i<frame.data.length;i+=4){
  const v=frame.data[i]===190?148:170;
  frame.data.set([v,v,v,255],i);
 }
 return frame;
}
test('second pass finds low contrast dark cover',()=>{
 const q=detectCoverCorners(faintCover());
 assert.ok(q);
 assert.ok(Math.abs(q[0].x-39)<5&&Math.abs(q[2].y-353)<5);
});
test('consecutive uncertain photos do not disable the detector',()=>{
 const first=detectCoverCorners(lightBook());
 assert.ok(first);
 for(let i=0;i<4;i++)assert.equal(detectCoverCorners(scene(()=>false)),null);
 assert.equal(JSON.stringify(detectCoverCorners(lightBook())),JSON.stringify(first));
});

test('recover a header above an internal horizontal line',()=>{
 const src=scene((x,y)=>x>=40&&x<=260&&y>=50&&y<=360);
 for(let y=80;y<360;y++)for(let x=40;x<=260;x++)src.data[4*(y*300+x)]=100;
 const q=checkUpperEdge(src,[{x:40,y:80},{x:260,y:80},{x:260,y:360},{x:40,y:360}]);
 assert.ok(q&&Math.abs(q[0].y-50)<=2&&Math.abs(q[1].y-50)<=2);
});
test('do not expand to unrelated horizontal background line',()=>{
 const src=scene((x,y)=>y<50||x>=40&&x<=260&&y>=80&&y<=360);
 const q=[{x:40,y:80},{x:260,y:80},{x:260,y:360},{x:40,y:360}];
 assert.equal(checkUpperEdge(src,q),q);
});

test('whole outline supports sideways covers with a busy interior',()=>{
 const src=scene((x,y)=>x>26&&x<270&&y>106&&y<277);
 for(let y=111;y<271;y++)for(let x=32;x<264;x++){
  const p=4*(y*300+x);
  src.data[p+1]=(x*13+y*7)%230;
 }
 const q=outlineProposal(src);
 assert.ok(q&&Math.abs(q[0].x-26)<5&&Math.abs(q[2].y-277)<5);
});
test('whole outline rejects missing side and nested frames',()=>{
 assert.equal(outlineProposal(scene((x,y)=>x<240&&y>45&&y<365)),null);
 assert.equal(outlineProposal(scene((x,y)=>x>25&&x<275&&y>30&&y<370&&!(x>55&&x<245&&y>60&&y<340))),null);
});
test('whole outline supports dark covers against light background',()=>{
 const q=outlineProposal(scene((x,y)=>x<35||x>250||y<70||y>360));
 assert.ok(q&&Math.abs(q[1].x-250)<5&&Math.abs(q[0].y-70)<5);
});

const box=(x,y,r,b)=>[{x,y},{x:r,y},{x:r,y:b},{x,y:b}];
test('recover title strip in portrait and landscape',()=>{
 const full=box(15,25,225,340);
 assert.equal(compareOutlines(box(15,55,225,340),full),full);
 const sideways=box(10,20,330,220);
 assert.equal(compareOutlines(box(40,20,330,220),sideways),sideways);
});
test('disagreeing outlines and excessive extensions require manual review',()=>{
 const first=box(40,50,220,310);
 assert.equal(compareOutlines(first,box(5,10,230,350)),null);
 assert.equal(compareOutlines(first,box(40,5,220,310)),null);
 assert.equal(compareOutlines(first,box(41,52,221,311)),first);
});
test('colour pass detects vivid surfaces and skips neutral backgrounds',()=>{
 const src=scene((x,y)=>x>40&&x<265&&y>50&&y<360);
 for(let i=0;i<src.data.length;i+=4){
  src.data[i+1]=src.data[i+2]=42;
 }
 assert.ok(outlineProposal(src,true));
 assert.equal(outlineProposal(faintCover(),true),null);
});

test('worst corner distance uses the shortest side regardless of click order',()=>{
 const q=box(10,10,110,210);
 assert.equal(cornerError(q,[...q].reverse()),0);
 assert.equal(cornerError(q,box(10,20,110,210)),.1);
 assert.equal(cornerError(q,null),null);
});
test('reference coordinates stay inside the image',()=>{
 assert.ok(validMarks(box(0,0,1,1)));
 assert.equal(validMarks(box(-1,0,1,1)),false);
 assert.equal(validMarks(box(0,0,0,1)),false);
});
test('chromatic boundary distinguishes two equally saturated surfaces',()=>{
 const frame=scene((x,y)=>x>40&&x<255&&y>35&&y<360);
 for(let i=0;i<frame.data.length;i+=4)frame.data.set(frame.data[i]===190?[220,60,160,255]:[160,220,60,255],i);
 assert.ok(outlineProposal(frame,'hue'));
});

test('reopen a reference at preview and source sizes without changing saved coordinates',()=>{
 const q=box(.1,.2,.8,.9);
 const copy=restoreMarks(q,100,200);
 assert.deepEqual(copy,box(10,40,80,180));
 copy[0].x=0;
 assert.deepEqual(restoreMarks(q,1000,2000),box(100,400,800,1800));
 assert.equal(q[0].x,.1);
 assert.equal(restoreMarks(undefined,100,100).length,0);
});
test('manual reference is visible even if automatic detection abstains',()=>{
 assert.ok(markLabel('7',q,null).includes('Manual ✓'));
 assert.ok(markLabel('7',q,0).includes('0.0%'));
 assert.equal(markLabel('7',null,null),'7');
});

function batchFixture(failOverlay=false){
 const grid={items:[],replaceChildren(){this.items=[];},append(x){this.items.push(x);}};
 const elements={grid,summary:{},'marks-in':{},'marks-out':{},'mark-info':{}};
 let dots=0;
 const frame=scene((x,y)=>x>=30&&x<260&&y>=60&&y<360);
 const ctx={drawImage(){},beginPath(){},lineTo(){},closePath(){},stroke(){},fill(){},save(){},restore(){},arc(){dots++;},
  getImageData(){return frame;},putImageData(){if(failOverlay)throw Error('overlay');}};
 const document={getElementById:id=>elements[id],createElement:()=>({style:{},getContext:()=>ctx,append(...args){this.children=args;}})};
 const env={document,crypto:{subtle:{digest:async()=>new Uint8Array(32)}},createImageBitmap:async()=>({width:300,height:400,close(){}})};
 const file={arrayBuffer:async()=>new ArrayBuffer(1)};
 return {env,elements,file,dots:()=>dots};
}
test('batch keeps thumbnail and repaints four manual corners after import',async()=>{
 const {env,elements,file,dots}=batchFixture();
 setupMarks(env.document);
 await runBatch({files:[file]},env);
 const [label,canvas]=elements.grid.items[0].children;
 assert.equal(canvas.width,360);
 assert.ok(elements.summary.textContent.includes('1/1 sugestões · 0 divergências · 0 incertos · 0 erros'));
 const before=dots();
 await elements['marks-in'].onchange({target:{files:[{text:async()=>JSON.stringify([['0'.repeat(64),box(.1,.15,.86,.9)]])}]}});
 assert.ok(label.textContent.includes('Manual ✓'));
 assert.equal(dots()-before,4);
});
test('overlay failure cannot double-count or erase a detected photo',async()=>{
 const {env,elements,file}=batchFixture(true);
 await runBatch({files:[file]},env);
 assert.equal(elements.grid.items[0].children[1].width,360);
 assert.ok(elements.summary.textContent.includes('1/1 sugestões · 0 divergências · 0 incertos · 0 erros · 1 avisos'));
});

test('restore missing lateral strips on either end without reference marks',()=>{
 const src=scene((x,y)=>x>=25&&x<=275&&y>=120&&y<=280);
 for(const q of [box(25,120,242,280),box(55,120,275,280)]){
  const fixed=checkLateralEdges(src,q);
  assert.ok(Math.abs(fixed[0].x-25)<=2&&Math.abs(fixed[1].x-275)<=2);
 }
});
test('unrelated line outside a sideways cover does not expand it',()=>{
 const src=scene((x,y)=>x>270||x>=25&&x<=235&&y>=120&&y<=280);
 const q=box(25,120,235,280);
 assert.equal(checkLateralEdges(src,q),q);
});

test('recover sloped end when printed band is vertical and outer rail contrast is weak',()=>{
 const src=scene(()=>false);
 for(let y=115;y<=285;y++)for(let x=25;x<=246+(y-115)*.09;x++){
  const i=4*(y*300+x);
  src.data[i]=x<230?190:68;
  if(x>=230&&y>120&&y<280)src.data[i+1]=150;
 }
 const q=checkLateralEdges(src,box(25,115,229,285));
 assert.ok(Math.abs(q[1].x-246)<5&&Math.abs(q[2].x-261)<5);
});
test('preserve a portrait cover without scanning for sideways strips',()=>{
 const src=scene((x,y)=>x>60&&x<240&&y>50&&y<350);
 const q=box(60,50,240,350);
 assert.equal(checkLateralEdges(src,q),q);
});

test('report separates missed selections from candidate error and omits file identifiers',()=>{
 const q=box(.1,.1,.9,.9);
 const sample={index:7,id:'private',file:'private',w:100,h:100,points:null,diagnostic:{routes:{global:box(10,10,90,90)},options:[]}};
 const r=reportRow(sample,q);
 assert.equal(r.error,null);assert.equal(r.routes.global,0);assert.equal(r.method,'review');
 assert.ok(!JSON.stringify(r).includes('private'));
});
test('trace reports each end without requiring marks',()=>{
 const src=scene((x,y)=>x>25&&x<275&&y>120&&y<280),diagnostic={};
 checkLateralEdges(src,box(25,120,275,280),diagnostic);
 assert.equal(diagnostic.ends.length,2);
 assert.ok(diagnostic.ends.every(e=>e.stage));
});

test('960px second pass maps corners back to original pixels',()=>{
 const q=box(40,50,470,890);
 const ctx={drawImage(){},getImageData(){return {width:720,height:960}}};
 const canvas={ownerDocument:{createElement:()=>({getContext:()=>ctx})}};
 const log={};
 const out=detectPreview(canvas,{width:1440,height:1920},log,f=>f.height===960?q:null);
 assert.equal(out[0].x,80.5);
 assert.equal(log.method,'960 px · conferir');
});
test('secondary resolution cannot override an ambiguity or an existing result',()=>{
 const frame={width:1200,height:1500},q=box(30,40,900,1400);
 assert.equal(detectPreview(null,frame,{},()=>q),q);
 assert.equal(detectPreview(null,frame,{options:[q]},()=>null),null);
});
test('recover a tapered stripe with one common corner',()=>{
 const frame=scene((x,y)=>x>=30&&x<=224+(y-110)*.20&&y>=110&&y<=280);
 const q=checkLateralEdges(frame,box(30,110,224,280));
 assert.ok(Math.abs(q[1].x-224)<4&&Math.abs(q[2].x-258)<5);
});

test('recover a dark sideways strip with one low-contrast rail',()=>{
 const src=scene((x,y)=>x>=35&&x<=260&&y>=120&&y<=280);
 // Suppress the lower rail beyond the internal line.
 for(let y=280;y<400;y++)for(let x=35;x<64;x++)src.data[4*(y*300+x)]=190;
 const q=checkLateralEdges(src,box(64,120,260,280));
 assert.ok(Math.abs(q[0].x-35)<5&&Math.abs(q[3].x-35)<5);
});
test('a seam continuing across the background is not a book edge',()=>{
 const src=scene((x,y)=>x>=35&&x<=260&&(x<64||y>=120&&y<=280));
 const q=box(64,120,260,280);
 assert.equal(checkLateralEdges(src,q),q);
});

test('recover outer edge beyond a weak inner strip without annotations',()=>{
 const frame=scene((x,y)=>x>=42&&x<=255&&y>=45&&y<=360);
 const proposal=refineOutline(frame,box(70,45,255,360));
 assert.ok(proposal);
 assert.ok(cornerError(box(42,45,255,360),proposal)<.03);
});
test('do not infer multiple missing sides or blank contours',()=>{
 assert.equal(refineOutline(scene(()=>false),box(50,40,250,350)),null);
 const frame=scene((x,y)=>x>=42&&x<=255&&y>=45&&y<=360);
 assert.equal(refineOutline(frame,box(70,45,225,360)),null);
});

test('close boundary estimates preserve the larger outline in either order',()=>{
 const full=box(10,10,110,170),trimmed=box(10,15,110,170);
 assert.equal(chooseRefinement([full,trimmed]),full);
 assert.equal(chooseRefinement([trimmed,full]),full);
});
test('competing refinements remain undecided when far apart',()=>{
 assert.equal(chooseRefinement([box(10,10,110,170),box(25,10,110,170)]),null);
 assert.equal(chooseRefinement([]),null);
});

test('validation batch deduplicates exactly repeated marked photos',()=>{
 const rows=[{id:'a',index:1},{id:'a',index:2},{id:'b',index:3},{id:'c',index:4}];
 const r=uniqueMarkedSamples(rows,new Map([['a',[]],['b',[]]]));
 assert.equal(r.list.length,2);assert.equal(r.duplicateSelections,1);
 assert.deepEqual(r.list.map(x=>x.index),[2,3]);
});
