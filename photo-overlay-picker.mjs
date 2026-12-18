export function openPhotoOverlayPicker({add,toast}){
 const dialog=document.createElement('dialog');
 dialog.className='photo-overlay-picker';
 dialog.setAttribute('aria-label','画像を追加');
 const title=document.createElement('h2');
 title.textContent='画像を追加';
 const panel=document.createElement('div');
 panel.tabIndex=0;
 let pending=false;
 const button=(label,click)=>{const element=document.createElement('button');element.type='button';element.textContent=label;element.onclick=click;return element;};
 async function insert(blob){
  if(pending||!dialog.open)return;
  pending=true;
  try{
   const url=URL.createObjectURL(await blob());
   try{
    const image=new Image();
    image.src=url;
    await image.decode();
    if(!dialog.open)return;
    const scale=Math.min(1,900/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    add(canvas.toDataURL('image/png'),canvas.width,canvas.height);
    dialog.close();
   }finally{URL.revokeObjectURL(url);}
  }catch{toast('画像を読み込めませんでした。');}
  finally{pending=false;}
 }
 function screenshots(){
  const label=document.createElement('label');
  label.textContent='画像ファイルを選択';
  const file=document.createElement('input');
  file.type='file';
  file.accept='image/*';
  file.onchange=()=>{if(file.files[0])insert(()=>file.files[0]);};
  label.append(file);
  panel.replaceChildren('画像をここに貼り付け（Ctrl＋V）',label);
  panel.focus();
 }
 dialog.append(title,panel,button('閉じる',()=>dialog.close()));
 dialog.addEventListener('paste',event=>{
  const file=[...(event.clipboardData?.files||[])].find(file=>file.type.startsWith('image/'));
  if(file){event.preventDefault();event.stopPropagation();insert(()=>file);}
 });
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 dialog.showModal();
 screenshots();
}
