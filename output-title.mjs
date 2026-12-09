export function outputMeta(meta,source){
 const names=source?.outputRecipientLabels;
 return names?.length?{...meta,title:meta.title+'（'+names.join('・')+'）'}:meta;
}
