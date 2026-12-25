interface PoyaraNativeApi {
  postMessage: (message:string)=>void;
  onmessage?: ((event:{data:string})=>void)|null;
}
declare global { interface Window { PoyaraNative?:PoyaraNativeApi; } }
export function isRunningInAndroidShell() {return typeof window!=='undefined'&&!!window.PoyaraNative;}
export function sendNative(action:string,payload:Record<string,unknown>={}) {
  if(!window.PoyaraNative)return false;
  window.PoyaraNative.postMessage(JSON.stringify({action,...payload}));return true;
}
export function dialContact(phone:string) {
  if(!sendNative('dialNumber',{phone}))window.location.href='tel:'+phone;
}
