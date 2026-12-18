import {openPhotoOverlayPicker} from './photo-overlay-picker.mjs';
import {drawPhotoResizeHandles,resizeAnnotationObject} from './photo-resize-handle.mjs?v=20261116-fixed-shape';
import {duplicateAnnotation,annotationPasteOffset} from './annotation-clipboard.mjs?v=20261116-copy-size';
import {drawPhotoRotationHandle} from './photo-rotation-handle.mjs?v=20261111-rotation-handle';
import {rotateAnnotationObject,annotationMatrix} from './annotation-transform.mjs?v=20261111-object-rotation';
import {setupPhotoLinePicker} from './photo-line-picker.js?v=20261110-line-icons';
import {setupShapeFill} from './shape-fill.mjs?v=20261109-paths';
import {moveRectangleCorner} from './rectangle-corners.mjs?v=20261016-fill';
import {setupColorPalette} from './color-palette.js';
// Keep editable vectors separate from the original photo and cache only the output.
export function setupPhotoEditor({getPhoto,render,svgAnnotation,rotateAnnotation,uid,toast}) {
  const dialog=document.createElement('dialog');dialog.className='photo-editor';
  dialog.innerHTML=`<div class="photo-editor-head"><strong id="photo-editor-title">写真を編集</strong><button id="photo-cancel">キャンセル</button><button id="photo-save" class="primary">完成・反映</button></div><div class="photo-editor-tools"><label>色 <input id="photo-color" type="color" value="#e44838"></label><label>線幅 <select id="photo-stroke"><option value="3">細</option><option value="6" selected>中</option><option value="12">太</option></select></label>${[['select','選択・移動'],['line','線'],['polyline','折れ線'],['circle','丸'],['rect','四角'],['polygon','多角形'],['marker','マーカー'],['pen','フリーハンド'],['text','文字'],['number','番号'],['image','画像を追加']].map(([t,l])=>`<button data-photo-tool="${t}">${l}</button>`).join('')}<label><input id="photo-repeat" type="checkbox" checked> 連続配置</label><button id="photo-rotate-left" title="写真を左に90度回転">↶ 左90°</button><button id="photo-rotate-right" title="写真を右に90度回転">↷ 右90°</button><button id="photo-undo">戻す</button><button id="photo-redo">やり直す</button><button id="photo-copy" title="Ctrl+C">コピー</button><button id="photo-paste" title="Ctrl+V">貼り付け</button><button id="photo-delete">選択を削除</button></div><div class="photo-editor-options"><span id="photo-shape-fill-options" class="shape-fill-options" hidden><label><input id="photo-shape-fill" type="checkbox"> 塗りつぶし（線と同じ色）</label><label>不透明度 <input id="photo-shape-fill-opacity" type="range" min="0" max="100" value="35" step="1"><output id="photo-shape-fill-opacity-value">35%</output></label></span><label id="photo-line-label">線の種類 <select id="photo-line-style"><option value="plain">実線</option><option value="arrow" selected>矢印</option><option value="double-arrow">両矢印</option><option value="dots">両端●</option><option value="dashed">点線</option><option value="dashed-arrow">点線矢印</option></select></label><label id="photo-text-label" hidden>文字サイズ <input id="photo-font-size" type="number" min="8" max="600" step="1" value="32" aria-label="写真の文字サイズ"></label><label id="photo-image-border-label" hidden><input id="photo-image-border" type="checkbox"> 画像に枠線</label><label id="photo-keep-shape-label" hidden><input id="photo-keep-shape" type="checkbox" checked> 形を固定してサイズ変更</label><button id="photo-object-reset" type="button" title="選択した書き込みの回転を戻す">回転を戻す</button><button id="photo-edit-text" hidden>文字を編集</button><label id="photo-number-label" hidden>番号 <input id="photo-number" type="number" min="1" max="9999" value="1"></label><button id="photo-path-finish" hidden>描画を確定</button><button id="photo-path-cancel" hidden>描画を取消</button><span id="photo-hint">写真上をドラッグして矢印を描きます。</span></div><div class="photo-editor-zoom"><button type="button" id="photo-zoom-out" aria-label="写真を縮小">−</button><output id="photo-zoom-value" aria-live="polite">100%</output><button type="button" id="photo-zoom-in" aria-label="写真を拡大">＋</button><button type="button" id="photo-zoom-fit">全体表示</button><span>Ctrl＋ホイールで拡大・縮小。拡大後はスクロールして移動できます。</span></div><div class="photo-editor-viewport"><div class="photo-editor-stage"><img alt="編集する元写真"><svg xmlns="http://www.w3.org/2000/svg" aria-label="写真編集エリア"></svg></div></div><p class="photo-editor-note">画面の外をクリックすると編集内容を反映して紙面に戻ります。キャンセルすると変更を取り消します。元写真はそのまま残ります。</p>`;
  dialog.setAttribute('aria-labelledby','photo-editor-title');document.body.append(dialog);
  const $=s=>dialog.querySelector(s),svg=$('svg'),stage=$('.photo-editor-stage');
  setupColorPalette($('#photo-color'));
  let photo,targetPhoto,baseImage,baseW,baseH,rotation=0,items=[],history=[],hi=0,selected=null,tool='line',pointer=null,preview=null,saving=false,textEditor=null,pathDraft=null,pathHover=null,rotationHandle=null,clipboard=null,pasteCount=0;
  const linePicker=setupPhotoLinePicker({root:dialog,select:$('#photo-line-style'),onPick:t=>{finishPath();finishGesture();choose(t);}});
  svg.tabIndex=0;
  const textSize=a=>Number.isFinite(a?.fontSize)?a.fontSize:Math.max(photo.w,photo.h)*.024*(a?.fontScale||1);
  const photoFill=setupShapeFill({root:dialog,prefix:'photo-shape-',getSelected:()=>items.find(a=>a.id===selected),render:paint,record});
  const hints={polygon:'クリックで頂点を追加。描画を確定／Enter／ダブルクリックで閉じます（3点以上）。Escで取消。',polyline:'Shiftで45度刻みに角度を固定。クリックで折れ点を追加。描画を確定／Enter／ダブルクリックで終了（2点以上）。Escで取消。',select:'書き込みを選んでドラッグすると移動できます。四角は四隅の青いつまみで変形できます。上の丸いハンドルをドラッグすると回転できます。文字サイズ・色・線幅の変更や削除もできます。Ctrl+Cでコピー、Ctrl+Vで貼り付けできます。',line:'写真上をドラッグして描きます。Shiftを押すと水平・垂直・45度刻みに角度を固定できます。',circle:'写真上をドラッグして丸で囲みます。連続配置をオンにすると続けて描けます。',rect:'ドラッグで四角を配置。四隅の青いつまみをドラッグすると台形や斜めの形にできます。',marker:'写真上をドラッグして色を付けます。',pen:'写真上をドラッグして自由に線を描きます。',text:'写真上をクリックして直接入力。Enterで確定、Escで取消。選択・移動で位置やサイズを変更できます。',number:'番号を入力して写真上をクリックします。'};
  function paint(){rotationHandle=null;const rotationItem=items.find(a=>a.id===selected);$('#photo-object-reset').disabled=!rotationItem||!!textEditor;linePicker.sync(tool);const chosen=items.find(a=>a.id===selected);$('#photo-image-border-label').hidden=chosen?.type!=='image';$('#photo-image-border').checked=chosen?.imageBorder===true;$('#photo-keep-shape-label').hidden=chosen?.type!=='rect';$('#photo-text-label').hidden=tool!=='text'&&chosen?.type!=='text';$('#photo-edit-text').hidden=chosen?.type!=='text';$('#photo-path-finish').hidden=$('#photo-path-cancel').hidden=!pathDraft;$('#photo-path-finish').disabled=!pathDraft||pathDraft.points.length<(pathDraft.type==='polygon'?3:2);photoFill.sync(tool);const draft=pathDraft?{...pathDraft,points:pathDraft.points.concat(pathHover?[pathHover]:[])}:null;svg.innerHTML=items.concat(preview?[preview]:[],draft?[draft]:[]).map(a=>svgAnnotation(a,photo,a.id===selected)).join('');$('#photo-undo').disabled=hi===0;$('#photo-redo').disabled=hi===history.length-1;$('#photo-copy').disabled=!selected||!!textEditor;$('#photo-paste').disabled=!clipboard||!!textEditor;$('#photo-delete').disabled=!selected;if(chosen?.type==='text')$('#photo-font-size').value=Math.round(textSize(chosen));if(rotationItem&&!textEditor){rotationHandle=drawPhotoRotationHandle({svg,photo,annotation:rotationItem,rotateBy:delta=>rotateSelected((rotationItem.rotationAngle||0)+delta)});if(rotationHandle&&(rotationItem.type==='image'||(rotationItem.type==='rect'&&$('#photo-keep-shape').checked))){svg.querySelectorAll('[data-rect-corner]').forEach(el=>el.remove());drawPhotoResizeHandles({svg,photo,annotation:rotationItem,bounds:rotationHandle.bounds});svg.querySelectorAll('[data-resize-handle]').forEach(el=>{if(['n','e','s','w'].includes(el.dataset.resizeHandle))el.remove();else el.querySelector('title').textContent='形を保って拡大・縮小';});}}}
  function record(){history=history.slice(0,hi+1);history.push({items:structuredClone(items),rotation});if(history.length>100)history.shift();hi=history.length-1;paint()}
  function linePoint(e,origin){const p=point(e);if(!e.shiftKey||!origin)return p;const dx=p.x-origin.x,dy=p.y-origin.y,angle=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4,c=Math.cos(angle),s=Math.sin(angle);let length=Math.hypot(dx,dy);if(c>1e-9)length=Math.min(length,(photo.w-origin.x)/c);else if(c< -1e-9)length=Math.min(length,-origin.x/c);if(s>1e-9)length=Math.min(length,(photo.h-origin.y)/s);else if(s< -1e-9)length=Math.min(length,-origin.y/s);return {x:origin.x+c*length,y:origin.y+s*length};}
  function choose(t){finishPath(true);finishText();tool=t;selected=null;dialog.querySelectorAll('[data-photo-tool]').forEach(b=>b.classList.toggle('active',b.dataset.photoTool===t));$('#photo-line-label').hidden=true;$('#photo-text-label').hidden=t!=='text';$('#photo-number-label').hidden=t!=='number';$('#photo-hint').textContent=hints[t];paint()}
  function finishGesture(cancel=false){if(!pointer&&!preview)return;let created=null;if(cancel&&pointer?.original){items[items.findIndex(a=>a.id===pointer.original.id)]=pointer.original}else if(!cancel){if(preview&&(preview.points?.length>1||Math.hypot(preview.x2-preview.x,preview.y2-preview.y)>3)){created=preview;items.push(created)}if(created||pointer?.changed)record()}pointer=null;preview=null;if(created){if(!$('#photo-repeat').checked){choose('select');selected=created.id}else selected=null}paint()}
  function undo(dir){if(pathDraft){if(pathDraft.points.length>1){pathDraft.points.pop();pathHover=null;paint()}else finishPath(true);return}finishText();finishGesture();if(hi+dir<0||hi+dir>=history.length)return;hi+=dir;items=structuredClone(history[hi].items);rotation=history[hi].rotation;selected=null;refreshPhoto();paint()}
  const viewport=$('.photo-editor-viewport');let zoom=1;
  function zoomLayout(){
    if(!photo||!dialog.open)return;
    const css=getComputedStyle(viewport),available=viewport.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
    stage.style.width=Math.max(1,Math.min(available,innerHeight*.65*photo.w/photo.h)*zoom)+'px';
    stage.style.minWidth='0';layoutTextEditor();paint();
    $('#photo-zoom-value').textContent=Math.round(zoom*100)+'%';$('#photo-zoom-out').disabled=zoom<=.25;$('#photo-zoom-in').disabled=zoom>=4;
  }
  function setZoom(value,anchor){
    if(pointer||preview)return;
    const rect=stage.getBoundingClientRect(),box=viewport.getBoundingClientRect();
    const x=anchor?.x??box.left+viewport.clientWidth/2,y=anchor?.y??box.top+viewport.clientHeight/2;
    const px=(x-rect.left)/rect.width,py=(y-rect.top)/rect.height;
    zoom=Math.max(.25,Math.min(4,value));zoomLayout();
    const next=stage.getBoundingClientRect();viewport.scrollLeft+=next.left+px*next.width-x;viewport.scrollTop+=next.top+py*next.height-y;
  }
  $('#photo-zoom-in').onclick=()=>setZoom(zoom*1.25);
  $('#photo-zoom-out').onclick=()=>setZoom(zoom/1.25);
  $('#photo-zoom-fit').onclick=()=>{zoom=1;zoomLayout();viewport.scrollLeft=viewport.scrollTop=0;};
  viewport.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();if(e.deltaY)setZoom(zoom*Math.exp(-Math.max(-100,Math.min(100,e.deltaY))*.0025),{x:e.clientX,y:e.clientY});},{passive:false});
  window.addEventListener('resize',zoomLayout);
  function refreshPhoto(){const c=document.createElement('canvas'),turn=rotation%2;c.width=turn?baseH:baseW;c.height=turn?baseW:baseH;const g=c.getContext('2d');g.translate(c.width/2,c.height/2);g.rotate(rotation*Math.PI/2);g.drawImage(baseImage,-baseW/2,-baseH/2);photo.w=c.width;photo.h=c.height;photo.img=c;$('img').src=rotation?c.toDataURL('image/jpeg',.94):targetPhoto.src;stage.style.aspectRatio=photo.w+'/'+photo.h;zoomLayout();svg.setAttribute('viewBox',`0 0 ${photo.w} ${photo.h}`)}
  function rotate(clockwise){if(saving)return;finishPath();finishText();finishGesture();items=items.map(a=>rotateAnnotation(a,photo.w,photo.h,clockwise));rotation=(rotation+(clockwise?1:3))%4;selected=null;refreshPhoto();record()}
  $('#photo-rotate-left').onclick=()=>rotate(false);$('#photo-rotate-right').onclick=()=>rotate(true);
  function point(e){const r=svg.getBoundingClientRect();return{x:Math.max(0,Math.min(photo.w,(e.clientX-r.left)*photo.w/r.width)),y:Math.max(0,Math.min(photo.h,(e.clientY-r.top)*photo.h/r.height))}}
  svg.onpointerdown=e=>{if(e.button!==0||saving||pointer)return;finishText();e.preventDefault();svg.focus();const p=point(e),resize=e.target.closest('[data-resize-handle]'),handle=e.target.closest('[data-rotate-handle]');if(resize&&rotationHandle){svg.setPointerCapture(e.pointerId);const a=items.find(a=>a.id===selected);pointer={kind:'resize',original:structuredClone(a),bounds:rotationHandle.bounds,handle:resize.dataset.resizeHandle,start:p,changed:false};return;}if(handle&&rotationHandle){svg.setPointerCapture(e.pointerId);const a=items.find(a=>a.id===selected);pointer={kind:'rotation',original:structuredClone(a),bounds:rotationHandle.bounds,center:rotationHandle.center,startAngle:Math.atan2(p.y-rotationHandle.center.y,p.x-rotationHandle.center.x),changed:false};return;}if(['polygon','polyline'].includes(tool)){if(tool==='polyline'&&pathDraft?.points.length){const last=pathDraft.points.at(-1);Object.assign(p,linePoint(e,{x:last[0],y:last[1]}));}if(!pathDraft)pathDraft={id:uid(),type:tool,...p,color:$('#photo-color').value,stroke:Number($('#photo-stroke').value),...photoFill.values(),points:[]};const last=pathDraft.points.at(-1);if(!last||Math.hypot(last[0]-p.x,last[1]-p.y)>1)pathDraft.points.push([p.x,p.y]);pathHover=null;paint();return}if(tool==='text'){const existing=items.find(a=>a.id===e.target.closest('[data-id]')?.dataset.id&&a.type==='text');startText(existing||{id:uid(),type:'text',...p,color:$('#photo-color').value,stroke:Number($('#photo-stroke').value),fontSize:Math.max(8,Math.min(600,Number($('#photo-font-size').value)||32)),text:''});return}svg.setPointerCapture(e.pointerId);if(tool==='select'||e.target.closest('[data-rect-corner]')){selected=e.target.closest('[data-id]')?.dataset.id||null;const a=items.find(a=>a.id===selected);const cornerTarget=e.target.closest('[data-rect-corner]'),corner=a?.type==='rect'&&cornerTarget?Number(cornerTarget.dataset.rectCorner):null;pointer=a?{start:p,original:structuredClone(a),corner,changed:false}:null;if(a){$('#photo-color').value=a.color;$('#photo-stroke').value=a.stroke;if(a.type==='text')$('#photo-font-size').value=Math.round(textSize(a))}paint();return}const a={id:uid(),type:tool,...p,color:$('#photo-color').value,stroke:Number($('#photo-stroke').value),lineStyle:$('#photo-line-style').value};if(['rect','circle'].includes(tool))Object.assign(a,photoFill.values());if(tool==='number'){a.number=Math.floor(Number($('#photo-number').value));if(!Number.isFinite(a.number)||a.number<1||a.number>9999){toast('番号は1〜9999で入力してください。');return}}if(tool==='text'||tool==='number'){items.push(a);record();return}a.x2=p.x;a.y2=p.y;if(tool==='marker'||tool==='pen')a.points=[[p.x,p.y]];preview=a;pointer={start:p};paint()};
  svg.onpointermove=e=>{if(pointer?.kind==='resize'){const box=svg.getBoundingClientRect(),p={x:(e.clientX-box.left)*photo.w/box.width,y:(e.clientY-box.top)*photo.h/box.height},a=structuredClone(pointer.original);pointer.changed=resizeAnnotationObject(a,pointer.original,pointer.bounds,pointer.handle,pointer.start,p,true,textSize(pointer.original));items[items.findIndex(item=>item.id===a.id)]=a;paint();return;}if(pointer?.kind==='rotation'){const box=svg.getBoundingClientRect(),p={x:(e.clientX-box.left)*photo.w/box.width,y:(e.clientY-box.top)*photo.h/box.height},delta=(Math.atan2(p.y-pointer.center.y,p.x-pointer.center.x)-pointer.startAngle)*180/Math.PI;let angle=(pointer.original.rotationAngle||0)+delta;if(e.shiftKey)angle=Math.round(angle/15)*15;const a=items.find(a=>a.id===pointer.original.id);Object.assign(a,structuredClone(pointer.original));rotateAnnotationObject(a,pointer.bounds,angle);pointer.changed=Math.abs(delta)>.1;paint();return;}if(pathDraft){const last=pathDraft.points.at(-1),p=pathDraft.type==='polyline'&&last?linePoint(e,{x:last[0],y:last[1]}):point(e);pathHover=[p.x,p.y];paint();return}if(!pointer)return;const p=point(e);if(pointer.original&&pointer.corner!==null&&pointer.corner!==undefined){const a=items.find(a=>a.id===pointer.original.id);const m=annotationMatrix(a),det=m[0]*m[3]-m[1]*m[2],px=p.x-m[4],py=p.y-m[5],local={x:(m[3]*px-m[2]*py)/det,y:(-m[1]*px+m[0]*py)/det};pointer.changed=moveRectangleCorner(a,pointer.corner,local)||pointer.changed}else if(pointer.original){const o=pointer.original,dx=p.x-pointer.start.x,dy=p.y-pointer.start.y,a=items.find(a=>a.id===o.id);if(o.transformMatrix){a.transformMatrix=[...annotationMatrix(o)];a.transformMatrix[4]+=dx;a.transformMatrix[5]+=dy;}else{a.x=o.x+dx;a.y=o.y+dy;if(o.x2!==undefined){a.x2=o.x2+dx;a.y2=o.y2+dy}if(o.points)a.points=o.points.map(([x,y])=>[x+dx,y+dy]);}pointer.changed=dx!==0||dy!==0}else if(preview){if(preview.type==='line')Object.assign(p,linePoint(e,pointer.start));preview.x2=p.x;preview.y2=p.y;if(preview.points)preview.points.push([p.x,p.y])}paint()};
  svg.onpointerup=e=>{if(preview?.type==='line')svg.onpointermove(e);finishGesture()};svg.onpointercancel=()=>finishGesture(true);svg.onpointerleave=()=>{pathHover=null;if(pathDraft)paint()};
  dialog.querySelectorAll('[data-photo-tool]').forEach(button=>button.onclick=()=>{
    finishGesture();
    if(button.dataset.photoTool!=='image'){choose(button.dataset.photoTool);return;}
    finishPath();
    finishText();
    const target=targetPhoto;
    openPhotoOverlayPicker({toast,add:(src,w,h)=>{
      if(!dialog.open||saving||targetPhoto!==target)return;
      const scale=Math.min(photo.w*.42/w,photo.h*.42/h,1);
      const width=w*scale,height=h*scale;
      choose('select');
      const image={id:uid(),type:'image',src,x:(photo.w-width)/2,y:(photo.h-height)/2,width,height,color:'#ffffff',stroke:6,imageBorder:false,transformMatrix:[1,0,0,1,0,0]};
      items.push(image);
      selected=image.id;
      $('#photo-color').value=image.color;
      $('#photo-stroke').value=String(image.stroke);
      record();
    }});
  });
  $('#photo-image-border').onchange=event=>{
    const image=items.find(item=>item.id===selected&&item.type==='image');
    if(!image)return;
    image.imageBorder=event.target.checked;
    record();
  };
  $('#photo-undo').onclick=()=>undo(-1);$('#photo-redo').onclick=()=>undo(1);
  $('#photo-delete').onclick=()=>{items=items.filter(a=>a.id!==selected);selected=null;record()};
  ['color','stroke'].forEach(key=>$('#photo-'+key).onchange=e=>{const a=items.find(a=>a.id===selected);if(a){a[key]=key==='stroke'?Number(e.target.value):e.target.value;record()}});

  function rotateSelected(angle){if(saving||!Number.isFinite(angle))return;finishGesture();const a=items.find(a=>a.id===selected),element=[...svg.querySelectorAll('[data-id]')].find(el=>el.dataset.id===selected&&el.classList.contains('annotation'));if(!a||!element)return;rotateAnnotationObject(a,element.getBBox(),angle);record();}
  $('#photo-object-reset').onclick=()=>rotateSelected(0);
  function finishPath(cancel=false){
    if(!pathDraft)return;
    const a=pathDraft;pathDraft=null;pathHover=null;
    if(!cancel&&a.points.length>=(a.type==='polygon'?3:2)){items.push(a);if(!$('#photo-repeat').checked){choose('select');selected=a.id}else selected=null;record()}else paint();
  }
  $('#photo-path-finish').onclick=()=>finishPath();
  $('#photo-path-cancel').onclick=()=>finishPath(true);
  function finishText(cancel=false){
    if(!textEditor)return;
    const {input,annotation,isNew}=textEditor;textEditor=null;
    const value=input.value.trim();input.remove();
    if(!cancel&&value){
      if(isNew){annotation.text=value;items.push(annotation);selected=annotation.id;record()}
      else if(annotation.text!==value){annotation.text=value;record()}
      else paint();
    }else paint();
  }
  function layoutTextEditor(){if(!textEditor)return;const {input,annotation}=textEditor;
    const scale=svg.getBoundingClientRect().width/photo.w,size=textSize(annotation)*scale;
    input.style.left=(annotation.x/photo.w*100)+'%';input.style.top=(annotation.y/photo.h*100)+'%';input.style.fontSize=size+'px';input.style.color=annotation.color;
    if(annotation.transformMatrix){const m=annotationMatrix(annotation),x=annotation.x*scale,y=annotation.y*scale-size*.85;input.style.transformOrigin='0 0';input.style.transform='matrix('+[m[0],m[1],m[2],m[3],m[4]*scale+(m[0]-1)*x+m[2]*y,m[5]*scale+m[1]*x+(m[3]-1)*y-size*.85].join(',')+')';}
    input.style.maxWidth=Math.max(80,stage.clientWidth-annotation.x*scale)+'px';
  }
  function startText(annotation){
    finishGesture();finishText();selected=annotation.id;
    const input=document.createElement('input');input.className='photo-inline-text';input.type='text';input.maxLength=200;input.setAttribute('aria-label','写真上の文字');input.placeholder='文字を入力';input.value=annotation.text;
    textEditor={input,annotation,isNew:!items.includes(annotation)};stage.append(input);layoutTextEditor();paint();
    const displayed=Array.from(svg.querySelectorAll('[data-id]')).find(el=>el.dataset.id===annotation.id);if(displayed)displayed.style.visibility='hidden';
    input.onkeydown=e=>{if(e.isComposing||e.keyCode===229)return;if(e.key==='Enter'){e.preventDefault();finishText();choose('select');selected=annotation.id;paint()}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finishText(true)}};
    input.onblur=()=>finishText();input.focus();input.select();
  }
  svg.ondblclick=e=>{if(e.target.closest('[data-rotate-handle],[data-resize-handle]')){e.preventDefault();return}if(pathDraft){e.preventDefault();finishPath();return}const a=items.find(a=>a.id===e.target.closest('[data-id]')?.dataset.id);if(tool==='select'&&a?.type==='text'){e.preventDefault();startText(a)}};
  $('#photo-edit-text').onclick=()=>{const a=items.find(a=>a.id===selected);if(a?.type==='text')startText(a)};
  $('#photo-font-size').onchange=e=>{const value=Number(e.target.value);const a=items.find(a=>a.id===selected);if(!Number.isFinite(value)||value<8||value>600){e.target.value=Math.round(textSize(a));return}if(a?.type==='text'){a.fontSize=value;record()}};
  function copySelected(){
    if(saving||pointer||pathDraft)return;const a=items.find(a=>a.id===selected),element=[...svg.querySelectorAll('.annotation[data-id]')].find(el=>el.dataset.id===selected);if(!a||!element)return;
    const b=element.getBBox(),m=annotationMatrix(a),corners=[[b.x,b.y],[b.x+b.width,b.y],[b.x+b.width,b.y+b.height],[b.x,b.y+b.height]].map(([x,y])=>({x:m[0]*x+m[2]*y+m[4],y:m[1]*x+m[3]*y+m[5]})),x=Math.min(...corners.map(p=>p.x)),y=Math.min(...corners.map(p=>p.y));
    clipboard={annotation:structuredClone(a),bounds:{x,y,width:Math.max(...corners.map(p=>p.x))-x,height:Math.max(...corners.map(p=>p.y))-y}};pasteCount=0;$('#photo-hint').textContent='コピーしました。Ctrl+Vで貼り付けできます。別の写真にも貼り付けできます。';
  }
  function pasteSelected(){
    if(saving||pointer||pathDraft||!clipboard)return;if(items.length>=10000){toast('書き込みの上限に達しました。不要な書き込みを削除してください。');return;}
    const offset=annotationPasteOffset(clipboard.bounds,photo.w,photo.h,Math.max(photo.w,photo.h)*.025*(++pasteCount)),copy=duplicateAnnotation(clipboard.annotation,uid(),offset.x,offset.y);items.push(copy);choose('select');selected=copy.id;record();svg.focus();
  }
  $('#photo-copy').onclick=()=>{copySelected();paint()};$('#photo-paste').onclick=pasteSelected;
  $('#photo-keep-shape').onchange=()=>{finishGesture();paint()};
  function close(){if(saving)return;finishPath(true);finishText(true);finishGesture(true);dialog.close()}
  $('#photo-cancel').onclick=close;dialog.oncancel=e=>{e.preventDefault();if(pathDraft)finishPath(true);else close()};
  dialog.addEventListener('keydown',e=>{e.stopPropagation();if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&['c','v'].includes(e.key.toLowerCase())){if(e.key.toLowerCase()==='c'&&selected){e.preventDefault();copySelected();paint()}else if(e.key.toLowerCase()==='v'&&clipboard){e.preventDefault();pasteSelected()}return;}if(pathDraft&&e.key==='Enter'){e.preventDefault();finishPath();return}if(pathDraft&&e.key==='Escape'){e.preventDefault();finishPath(true);return}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey?1:-1)}if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();if(selected)$('#photo-delete').click()}});
  async function applyAndClose(){if(saving)return;finishPath();finishText();finishGesture();if(rotation===(targetPhoto.rotation||0)&&JSON.stringify(items)===JSON.stringify(targetPhoto.annotations||[])){dialog.close();return}saving=true;$('#photo-save').disabled=true;try{const c=document.createElement('canvas');c.width=photo.w;c.height=photo.h;const g=c.getContext('2d');g.drawImage(photo.img,0,0);if(items.length){const xml=`<svg xmlns="http://www.w3.org/2000/svg" width="${photo.w}" height="${photo.h}" viewBox="0 0 ${photo.w} ${photo.h}">${items.map(a=>svgAnnotation(a,photo)).join('')}</svg>`,url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));try{const im=new Image();im.src=url;await im.decode();g.drawImage(im,0,0)}finally{URL.revokeObjectURL(url)}}targetPhoto.originalImage=baseImage;targetPhoto.originalWidth=baseW;targetPhoto.originalHeight=baseH;targetPhoto.rotation=rotation;targetPhoto.w=photo.w;targetPhoto.h=photo.h;targetPhoto.annotations=structuredClone(items);targetPhoto.editedCanvas=items.length||rotation?c:null;targetPhoto.editedSrc=items.length||rotation?c.toDataURL('image/jpeg',.94):null;dialog.close();render();toast('写真の書き込みを反映しました。印刷・PDF・Excelにも反映されます。')}catch(e){console.error(e);toast('反映できませんでした。もう一度お試しください。')}finally{saving=false;$('#photo-save').disabled=false}}
  $('#photo-save').onclick=applyAndClose;
  let outsidePress=false;
  const outside=e=>{const r=dialog.getBoundingClientRect();return e.target===dialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)};
  dialog.addEventListener('pointerdown',e=>{outsidePress=outside(e)});
  dialog.addEventListener('click',e=>{if(outsidePress&&outside(e))applyAndClose();outsidePress=false});
  return id=>{targetPhoto=getPhoto(id);if(!targetPhoto||targetPhoto.blank)return;photo={...targetPhoto};baseImage=targetPhoto.originalImage||targetPhoto.img;baseW=targetPhoto.originalWidth||targetPhoto.w;baseH=targetPhoto.originalHeight||targetPhoto.h;rotation=targetPhoto.rotation||0;items=structuredClone(targetPhoto.annotations||[]);history=[{items:structuredClone(items),rotation}];hi=0;pointer=null;preview=null;selected=null;$('#photo-editor-title').textContent='写真を編集 · '+photo.name;refreshPhoto();choose('line');zoom=1;dialog.showModal();zoomLayout();viewport.scrollLeft=viewport.scrollTop=0};
}
