const linked=(drawing,photoId)=>(drawing.annotations||[]).some(a=>['number','photo-callout'].includes(a.type)&&a.photoId===photoId);
export function drawingFilterSource(state,value=''){
 if(!value)return state;
 const drawings=value==='__unlinked__'?[]:state.drawings.filter(d=>d.name===value);
 const photos=state.photos.filter(p=>!p.blank&&(value==='__unlinked__'?!state.drawings.some(d=>linked(d,p.id)):drawings.some(d=>linked(d,p.id))));
 const ids=new Set(photos.map(p=>p.id));
 return {...state,photos,photoPageLayouts:[],drawings:drawings.map(d=>({...d,annotations:d.annotations.filter(a=>!['number','photo-callout'].includes(a.type)||ids.has(a.photoId))}))};
}
export function setupDrawingFilter({container,getState,onChange}){
 const bar=document.createElement('div');bar.className='drawing-filter-bar';
 const label=document.createElement('label');label.textContent='配置先の図面';const select=document.createElement('select');select.id='filter-drawing';select.setAttribute('aria-label','配置先の図面');label.append(select);
 const reset=document.createElement('button');reset.type='button';reset.textContent='絞り込みを解除';const count=document.createElement('span');count.setAttribute('role','status');
 const note=document.createElement('small');note.textContent='写真台帳・指示一覧と印刷・PDF・Excelに適用します。';bar.append(label,reset,count,note);container.after(bar);
 function update(){const state=getState(),previous=select.value,names=[...new Set(state.drawings.map(d=>d.name))].sort((a,b)=>a.localeCompare(b,'ja'));select.replaceChildren(new Option('すべて',''),new Option('図面配置なし','__unlinked__'),...names.map(name=>new Option(name,name)));select.value=previous==='__unlinked__'||names.includes(previous)?previous:'';const source=drawingFilterSource(state,select.value);count.textContent=select.value?'写真 '+source.photos.length+'枚 / 全'+state.photos.filter(p=>!p.blank).length+'枚':'';reset.disabled=!select.value;}
 select.onchange=()=>{update();onChange();};reset.onclick=()=>{select.value='';update();onChange();};update();
 return {update,active:()=>!!select.value,reset(){select.value='';update();},source(state=getState()){return drawingFilterSource(state,select.value);}};
}
