import { useEffect,useMemo,useState } from 'react';
import { ContactRound,Plus,Trash2 } from 'lucide-react';
import type { Notebook,Project } from '../types/crm';
import { canWrite,type AccessMap } from '../hooks/useCrmSync';
import { sendNative } from '../hooks/useAndroidBridge';
type Candidate={name:string;phone:string};
interface Props { notebooks:Notebook[];projects:Project[];access:AccessMap;activeNotebookId:string;activeProjectId:string;onClose:()=>void;onRefresh:()=>Promise<void> }
const field='w-full rounded-xl border border-[#D7E0DF] px-3 py-3 text-base';
export function SelectedContactImport({notebooks,projects,access,activeNotebookId,activeProjectId,onClose,onRefresh}:Props){
  const scopes=useMemo(()=>[
    ...notebooks.filter(n=>canWrite(access.notebookRoles[n.id])).map(n=>({id:'n:'+n.id,notebookId:n.id,projectId:null as string|null,label:n.name+' / بدون پروژه'})),
    ...projects.filter(p=>canWrite(access.projectRoles[p.id])).map(p=>({id:'p:'+p.id,notebookId:p.notebookId,projectId:p.id,label:(notebooks.find(n=>n.id===p.notebookId)?.name||'دفترچه')+' / '+p.name})),
  ],[notebooks,projects,access]);
  const preferred=activeProjectId!=='all'?'p:'+activeProjectId:activeNotebookId!=='all'?'n:'+activeNotebookId:'';
  const [destination,setDestination]=useState(scopes.some(s=>s.id===preferred)?preferred:'');
  const [selected,setSelected]=useState<Candidate[]>([]);
  const [manualName,setManualName]=useState('');
  const [manualPhone,setManualPhone]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const append=(rows:Candidate[])=>setSelected(old=>[...old,...rows.filter(r=>r.name&&r.phone)].slice(0,200));
  useEffect(()=>{
    const bridge=window.PoyaraNative;
    if(!bridge)return;
    const handler=(event:{data:string})=>{
      try{
        const msg=JSON.parse(event.data);
        if(msg.type==='pickedContact'&&msg.name&&msg.phone)append([{name:String(msg.name),phone:String(msg.phone)}]);
        else if(msg.type==='pickError')setMessage('انتخاب مخاطب انجام نشد. می‌توانید دوباره تلاش کنید.');
      }catch{}
    };
    bridge.onmessage=handler;
    return()=>{if(bridge.onmessage===handler)bridge.onmessage=null;};
  },[]);
  useEffect(()=>{if(destination&&!scopes.some(s=>s.id===destination))setDestination('');},[scopes,destination]);
  const pick=async()=>{
    setMessage('');
    if(sendNative('pickContact'))return;
    const api=(navigator as unknown as {contacts?:{select:(fields:string[],options:{multiple:boolean})=>Promise<Array<{name?:string[];tel?:string[]}>>}}).contacts;
    if(!api){setMessage('مرورگر از انتخاب دفترچه تلفن پشتیبانی نمی‌کند؛ نام و شماره را دستی وارد کنید یا از پوسته اندروید استفاده کنید.');return;}
    try{const rows=await api.select(['name','tel'],{multiple:true});append(rows.flatMap(r=>(r.tel||[]).map(phone=>({name:r.name?.[0]||'',phone}))));}
    catch{setMessage('انتخاب مخاطبان پایان یافت.');}
  };
  const save=async()=>{
    const scope=scopes.find(s=>s.id===destination);
    if(!scope||!selected.length)return;
    setBusy(true);setMessage('');
    try{
      const r=await fetch('/api/contacts/import-selected',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({notebookId:scope.notebookId,projectId:scope.projectId,contacts:selected})});
      const d=await r.json();
      if(!r.ok)throw new Error(d.error||'ثبت انجام نشد');
      setMessage(d.created+' ثبت شد · '+d.skipped+' تکراری نادیده گرفته شد · '+d.invalid+' نامعتبر');
      setSelected([]);await onRefresh();
    }catch(e){setMessage(e instanceof Error?e.message:'ثبت انجام نشد');}finally{setBusy(false);}
  };
  return <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3">
    <section className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-auto rounded-3xl bg-white p-5 shadow-xl">
      <div className="flex justify-between"><h2 className="text-lg font-bold">وارد کردن مخاطبان انتخابی</h2><button onClick={onClose} className="rounded-xl bg-[#F4F7F8] px-3 py-2 text-base">بستن</button></div>
      <p className="text-sm text-[#4F6573]">فقط شماره‌هایی که انتخاب می‌کنید به پروژه مقصد اضافه می‌شوند. شماره تکراری در همان مقصد نادیده گرفته می‌شود و دفترچه تلفن همگام‌سازی نمی‌شود.</p>
      <label className="block font-semibold">مقصد<select required value={destination} onChange={e=>setDestination(e.target.value)} className={field}><option value="">دفترچه یا پروژه را انتخاب کنید</option>{scopes.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
      {!scopes.length&&<p className="text-sm text-[#CC3039]">برای وارد کردن مخاطب باید اجازه ویرایش پروژه داشته باشید.</p>}
      <button type="button" onClick={pick} className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#08685F] py-3 font-semibold text-[#08685F]"><ContactRound size={20}/> انتخاب از دفترچه تلفن</button>
      <form onSubmit={e=>{e.preventDefault();append([{name:manualName.trim(),phone:manualPhone.trim()}]);setManualName('');setManualPhone('');}} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input className={field} value={manualName} onChange={e=>setManualName(e.target.value)} placeholder="نام مخاطب" required/>
        <input className={field} value={manualPhone} onChange={e=>setManualPhone(e.target.value)} type="tel" dir="ltr" placeholder="شماره تلفن" required/>
        <button className="grid place-items-center rounded-xl border p-3" aria-label="اضافه به انتخاب"><Plus size={20}/></button>
      </form>
      <ul className="divide-y rounded-2xl border">{selected.map((s,i)=><li key={i} className="flex justify-between p-3"><div>{s.name}<small dir="ltr" className="block text-[#4F6573]">{s.phone}</small></div><button type="button" aria-label="حذف انتخاب" onClick={()=>setSelected(old=>old.filter((_,idx)=>idx!==i))}><Trash2 size={19}/></button></li>)}</ul>
      <button type="button" disabled={!destination||!selected.length||busy} onClick={save} className="w-full rounded-xl bg-[#08685F] p-3 font-bold text-white disabled:opacity-40">{busy?'در حال ثبت...':'ثبت '+selected.length+' مخاطب در مقصد'}</button>
      {message&&<p role="status" className="rounded-xl bg-[#F4F7F8] p-3 text-sm">{message}</p>}
    </section>
  </div>;
}
