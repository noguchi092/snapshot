const FORMAT='snapshot-trial-work';
const TYPES=new Set(['number','text','symbol','rect','circle','line','arrow','marker','pen','polygon','polyline','photo-callout']);
const NUMBERS=['x','y','x2','y2','width','height','tipX','tipY','stroke','fontSize','fontScale','number','rotationAngle','startOffset','fillOpacity'];
const ENUMS={lineStyle:['plain','arrow','double-arrow','dots','dashed','dashed-arrow'],arrowHeadSize:['small','medium','large'],numberSize:['small','medium','large','xlarge'],startSide:['top','right','bottom','left'],endStyle:['dot','arrow','none']};
const fail=()=>{throw Error('対応していない、または破損した作業データです。現在の作業は変更していません。');};
const id=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value)?value:fail();
const text=(value,max=10000)=>typeof value==='string'&&value.length<=max?value:fail();
const number=value=>Number.isFinite(value)&&Math.abs(value)<=1e7?value:fail();
function annotations(value,allowImages=false){
 if(!Array.isArray(value)||value.length>10000)fail();
 const seen=new Set();return value.map(a=>{
  if(!a||(!TYPES.has(a.type)&&!(allowImages&&a.type==='image')))fail();const item={id:id(a.id),type:a.type};if(seen.has(item.id))fail();seen.add(item.id);
  for(const key of NUMBERS)if(a[key]!==undefined)item[key]=number(a[key]);
  if(!Number.isFinite(item.x)||!Number.isFinite(item.y))fail();
  if(typeof a.color!=='string'||!/^#[0-9a-f]{6}$/i.test(a.color))fail();item.color=a.color;
  if(a.type==='image'){if(!(item.width>0&&item.height>0))fail();item.src=raster(a.src);item.imageBorder=a.imageBorder===true;}
  if(a.text!==undefined)item.text=text(a.text);
  if(a.photoId!==undefined)item.photoId=id(a.photoId);
  for(const [key,allowed] of Object.entries(ENUMS))if(a[key]!==undefined){if(!allowed.includes(a[key]))fail();item[key]=a[key];}
  if(a.fill!==undefined)item.fill=a.fill===true;
  if(a.points!==undefined){if(!Array.isArray(a.points)||a.points.length>100000)fail();item.points=a.points.map(p=>{if(!Array.isArray(p)||p.length!==2)fail();return p.map(number);});}
  if(a.transformMatrix!==undefined){if(!Array.isArray(a.transformMatrix)||a.transformMatrix.length!==6)fail();item.transformMatrix=a.transformMatrix.map(number);}
  if(['polygon','polyline','marker','pen'].includes(item.type)&&!item.points?.length)fail();
  if(['line','arrow','rect','circle'].includes(item.type)&&(!Number.isFinite(item.x2)||!Number.isFinite(item.y2)))fail();
  if(item.type==='photo-callout'&&(!(item.width>0)||!(item.height>0)||!Number.isFinite(item.tipX)||!Number.isFinite(item.tipY)))fail();
  return item;
 });
}
function raster(value){if(typeof value!=='string'||value.length>80000000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value))fail();return value;}
async function image(value){const im=new Image();im.src=raster(value);await im.decode();if(!im.naturalWidth||im.naturalWidth>20000||im.naturalHeight>20000||im.naturalWidth*im.naturalHeight>40000000)fail();return im;}
function canvas(im){const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);return c;}
export function packTrial(state,meta){
 return {format:FORMAT,version:1,savedAt:new Date().toISOString(),meta,
  settings:{paperSize:state.paperSize,orientation:state.orientation,photosPerPage:state.photosPerPage,pageCounts:state.pageCounts,photoPageLayouts:state.photoPageLayouts,drawingId:state.drawingId,view:state.view},
  photos:state.photos.map(p=>p.blank?{id:p.id,blank:true}:{id:p.id,name:p.name,src:p.src,comment:p.comment||'',recipient:p.recipient||'',dueDate:p.dueDate||'',rotation:p.rotation||0,annotations:p.annotations||[],editedSrc:p.editedSrc||null}),
  drawings:state.drawings.map(d=>({id:d.id,name:d.name,page:d.page,src:d.canvas.toDataURL('image/png'),annotations:d.annotations}))};
}
export async function unpackTrial(data){
 if(!data||data.format!==FORMAT||data.version!==1||!Array.isArray(data.photos)||!Array.isArray(data.drawings)||data.photos.length>2000||data.drawings.length>300)fail();
 const meta={};for(const key of ['title','project','date'])meta[key]=text(data.meta?.[key],1000);
 const settings=data.settings;if(!settings||!['A4','A3'].includes(settings.paperSize)||!['landscape','portrait'].includes(settings.orientation)||!Number.isInteger(settings.photosPerPage)||settings.photosPerPage<1||settings.photosPerPage>20)fail();
 if(!Array.isArray(settings.photoPageLayouts)||settings.photoPageLayouts.length>10000)fail();
 const pageCounts={};for(const key of ['A4-landscape','A4-portrait','A3-landscape','A3-portrait']){const value=settings.pageCounts?.[key];if(value!==undefined){if(!Number.isInteger(value)||value<1||value>20)fail();pageCounts[key]=value;}}
 const photoPageLayouts=settings.photoPageLayouts.map(r=>{if(!Number.isInteger(r.page)||r.page<0||r.page>10000||!Number.isInteger(r.count)||r.count<1||r.count>20)fail();return {page:r.page,count:r.count};});
 const photos=[],drawings=[],seen=new Set();
 for(const p of data.photos){const key=id(p.id);if(seen.has(key))fail();seen.add(key);if(p.blank===true){photos.push({id:key,blank:true,comment:''});continue;}
  const im=await image(p.src),rotation=p.rotation??0;if(![0,1,2,3].includes(rotation))fail();
  const item={id:key,name:text(p.name,1000),src:p.src,img:im,w:im.naturalWidth,h:im.naturalHeight,comment:text(p.comment),recipient:text(p.recipient,200),dueDate:text(p.dueDate,10),annotations:annotations(p.annotations,true),rotation};
  if(item.dueDate&&!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate))fail();
  if(p.editedSrc){const edited=await image(p.editedSrc);item.originalImage=im;item.originalWidth=im.naturalWidth;item.originalHeight=im.naturalHeight;item.w=edited.naturalWidth;item.h=edited.naturalHeight;item.editedSrc=p.editedSrc;item.editedCanvas=canvas(edited);}
  else if(rotation||item.annotations.length)fail();photos.push(item);
 }
 for(const d of data.drawings){const key=id(d.id);if(seen.has(key))fail();seen.add(key);const im=await image(d.src),items=annotations(d.annotations);drawings.push({id:key,name:text(d.name,1000),page:Number.isInteger(d.page)&&d.page>0?d.page:1,canvas:canvas(im),w:im.naturalWidth,h:im.naturalHeight,annotations:items,history:[structuredClone(items)],hi:0});}
 const photoIds=new Set(photos.filter(p=>!p.blank).map(p=>p.id));for(const d of drawings)for(const a of d.annotations)if(a.photoId&&!photoIds.has(a.photoId))fail();
 return {meta,photos,drawings,settings:{paperSize:settings.paperSize,orientation:settings.orientation,photosPerPage:settings.photosPerPage,pageCounts,photoPageLayouts,drawingId:drawings.some(d=>d.id===settings.drawingId)?settings.drawingId:drawings[0]?.id||null,view:['photos','drawing','placement'].includes(settings.view)?settings.view:'photos'}};
}
