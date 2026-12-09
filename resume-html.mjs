const RELEASE='20261209-recipient-title';
const json=value=>JSON.stringify(value).replace(/</g,'\\u003c');
let pendingBundle;
async function getBundle(){
 if(globalThis.__snapshotBundle)return globalThis.__snapshotBundle;
 if(!pendingBundle)pendingBundle=(async()=>{
  const manifest=await fetch('./resume-resources.json?v='+RELEASE).then(r=>{if(!r.ok)throw Error('編集機能を取得できませんでした。接続を確認してもう一度保存してください。');return r.json();});
  const files={};let next=0;
  await Promise.all(Array.from({length:6},async()=>{while(next<manifest.length){const path=manifest[next++],response=await fetch('./'+path+'?resume='+RELEASE);if(!response.ok)throw Error('保存に必要なファイルを取得できませんでした：'+path);if(/\.(js|mjs|css|html|svg)$/.test(path)||/LICENSE/.test(path))files[path]=await response.text();else {const bytes=new Uint8Array(await response.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));files[path]={base64:btoa(binary)};}}}));
  return {version:1,files};
 })().catch(e=>{pendingBundle=null;throw e;});
 return pendingBundle;
}
// This function is embedded into each downloaded HTML file.
async function startOffline(){
 const bundle=JSON.parse(document.querySelector('#snapshot-editor-bundle').textContent),files=bundle.files;
 globalThis.__snapshotBundle=bundle;
 globalThis.__snapshotWorkData=JSON.parse(document.querySelector('#snapshot-work-data').textContent);
 const urls=new Map(),building=new Set();
 function resolve(path,parent){return new URL(path,'https://snapshot.local/'+parent).pathname.slice(1);}
 function moduleUrl(path){
  if(urls.has(path))return urls.get(path);if(building.has(path))throw Error('編集機能の読み込みに失敗しました。');building.add(path);
  let code=files[path];if(typeof code!=='string')throw Error('編集機能が見つかりません：'+path);
  code=code.replace(/\bfrom\s*(['"])(\.[^'"]+)\1/g,(_,quote,dep)=>'from '+quote+moduleUrl(resolve(dep,path))+quote)
   .replace(/\bimport\s*(['"])(\.[^'"]+)\1/g,(_,quote,dep)=>'import '+quote+moduleUrl(resolve(dep,path))+quote);
  const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));urls.set(path,url);building.delete(path);return url;
 }
 globalThis.__snapshotWorkerUrl=URL.createObjectURL(new Blob([files['vendor/pdf.worker.min.mjs']],{type:'text/javascript'}));
 for(const path of ['vendor/jszip.min.js','vendor/pdf-lib.min.js']){const script=document.createElement('script');script.textContent=files[path];document.head.append(script);}
 await import(moduleUrl('app.js'));
}
export async function createResumeHtml(data){
 const bundle=await getBundle(),files=bundle.files;
 let html=files['index.html'].replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
 html=html.replace(/<link\b[^>]*rel="stylesheet"[^>]*>/gi,tag=>{const path=tag.match(/href="([^"?]+)/)?.[1];return '<style>'+String(files[path]||'').replace(/<\/style/gi,'<\\/style')+'</style>';});
 html=html.replace(/(src|href)="(assets\/[^"?]+)(?:\?[^\"]*)?"/g,(all,attribute,path)=>{const item=files[path];if(!item)return all;const mime=path.endsWith('.svg')?'image/svg+xml':path.endsWith('.png')?'image/png':'image/jpeg';const value=typeof item==='string'?'data:'+mime+';charset=utf-8,'+encodeURIComponent(item):'data:'+mime+';base64,'+item.base64;return attribute+'="'+value+'"';});
 html=html.replace(/href="((?:index|paid|privacy|operator)\.html)"/g,(_,path)=>'href="https://snapshot.daitoku-inc.com/'+path+'"');
 const boot='<script id="snapshot-work-data" type="application/json">'+json(data)+'</script><script id="snapshot-editor-bundle" type="application/json">'+json(bundle)+'</script><script>('+startOffline.toString()+')().catch(function(error){console.error(error);document.body.insertAdjacentHTML("afterbegin","<p role=alert>編集画面を開けませんでした。Liteサイトの作業データ読込からこのHTMLを選んで再開してください。</p>")})</script>';
 return new Blob([html.replace('</body>',()=>boot+'</body>')],{type:'text/html;charset=utf-8'});
}
export async function readWorkFile(file){
 const source=await file.text();
 if(/^\s*[{[]/.test(source))return JSON.parse(source);
 const doc=new DOMParser().parseFromString(source,'text/html'),node=doc.querySelector('#snapshot-work-data[type="application/json"]');
 if(!node)throw Error('Liteで保存した編集再開HTML、または従来の作業データJSONを選んでください。');
 return JSON.parse(node.textContent);
}
export function offlinePdfOptions(){
 const files=globalThis.__snapshotBundle?.files;if(!files)return {};
 const bytes=path=>{const value=files[path];if(!value?.base64)throw Error('PDF用データがありません：'+path);return Uint8Array.from(atob(value.base64),c=>c.charCodeAt(0));};
 return {useWorkerFetch:false,
  CMapReaderFactory:class{async fetch({name}){return {cMapData:bytes('vendor/cmaps/'+name+'.bcmap'),compressionType:1};}},
  StandardFontDataFactory:class{async fetch({filename}){return bytes('vendor/standard_fonts/'+filename);}}};
}
