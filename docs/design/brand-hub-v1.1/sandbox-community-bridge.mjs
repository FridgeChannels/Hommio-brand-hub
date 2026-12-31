// The frame has no cookies, storage or network transport. Its only output is this private port.
let port;
const pending=new Map();
export function bind(channel){
  port=channel;
  channel.onmessage=({data})=>{
    const request=pending.get(data.key);
    if(!request)return;
    pending.delete(data.key);
    clearTimeout(request.timer);
    if(data.ok)request.resolve(request.result);
    else request.reject(Error('Unable to save'));
  };
}
export const isCardPreview=()=>false;
export const createCardUuid=()=>crypto.randomUUID();
export const getTouchId=()=> 'SANDBOX-COMMUNITY';
export const endpoint=()=>'/community';
export const observeCard=()=>{};
export const preloadCardRead=()=>{};
export const catalogProductReadPath=()=>null;
export function recordCardEvent(sn,type,props){
  if(sn==='SANDBOX-COMMUNITY'&&type.startsWith('community_')){
    port.postMessage({type,id:props.post_id,productId:props.product_id});
  }
}
export function cardRequest(path,{postId,saved}){
  return new Promise((resolve,reject)=>{
    const key=createCardUuid();
    const timer=setTimeout(()=>{pending.delete(key);reject(Error('Unable to save'));},3000);
    pending.set(key,{resolve,reject,result:{postId,saved},timer});
    port.postMessage({type:'bookmark',id:postId,saved,key});
  });
}
