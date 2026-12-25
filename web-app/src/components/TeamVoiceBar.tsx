import { useEffect,useState } from 'react';
import { Settings,LogOut,ShieldCheck,Download,Users } from 'lucide-react';
import type { Notebook, Project } from '../types/crm';
import type { LocalUserProfile } from '../hooks/useCrmSync';

type ScopeType='notebook'|'project';
interface Grant { email:string;scopeType:ScopeType;scopeId:string;role:string }
interface Props {profile:LocalUserProfile;notebooks:Notebook[];projects:Project[];connected:boolean;onLogout:()=>Promise<void>;onRefresh:()=>Promise<void>}
const field='w-full rounded-xl border border-[#D7E0DF] bg-white px-3 py-2.5 text-sm';
const button='rounded-xl bg-[#08685F] px-4 py-2.5 text-sm font-bold text-white';
async function request(path:string,method:string,body?:unknown) {
  const r=await fetch(path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const data=await r.json();
  if(!r.ok)throw new Error(data.error||'عملیات انجام نشد');
  return data;
}

export function TeamVoiceBar({profile,notebooks,projects,connected,onLogout,onRefresh}:Props) {
  const [open,setOpen]=useState(false);
  const [accounts,setAccounts]=useState<LocalUserProfile[]>([]);
  const [grants,setGrants]=useState<Grant[]>([]);
  const [email,setEmail]=useState('');
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [member,setMember]=useState('');
  const [scopeType,setScopeType]=useState<ScopeType>('project');
  const [scopeId,setScopeId]=useState('');
  const [role,setRole]=useState('editor');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [exportType,setExportType]=useState<'all'|ScopeType>('all');
  const [exportId,setExportId]=useState('');
  const sharedNotebooks=notebooks.filter(n=>!n.isPrivate);
  const sharedProjects=projects.filter(p=>sharedNotebooks.some(n=>n.id===p.notebookId));
  const scopes=scopeType==='project'?sharedProjects:sharedNotebooks;
  const exportOptions=exportType==='notebook'?notebooks:projects;
  async function loadAccounts(){
    if(profile.role!=='owner')return;
    const data=await request('/api/admin/accounts','GET');
    setAccounts(data.accounts);setGrants(data.grants);
  }
  useEffect(()=>{
    if(open)loadAccounts().catch(e=>setMessage(e.message));
  },[open]);
  useEffect(()=>{
    if(!scopes.some(s=>s.id===scopeId))setScopeId(scopes[0]?.id||'');
  },[scopeType,notebooks,projects,scopeId]);
  useEffect(()=>{
    if(!accounts.some(a=>a.email===member&&a.role==='member'))setMember(accounts.find(a=>a.role==='member')?.email||'');
  },[accounts,member]);
  const act=async(fn:()=>Promise<void>)=>{
    setBusy(true);setMessage('');
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'عملیات انجام نشد');}finally{setBusy(false);}
  };
  const create=(e:React.FormEvent)=>{
    e.preventDefault();act(async()=>{
      await request('/api/admin/accounts','POST',{email,name,password});
      setPassword('');setEmail('');setName('');
      await loadAccounts();setMessage('عضو ایجاد شد. برای دیدن داده، دسترسی پروژه را تعیین کنید.');
    });
  };
  const grant=(e:React.FormEvent)=>{
    e.preventDefault();act(async()=>{
      await request('/api/admin/grants','PATCH',{email:member,scopeType,scopeId,role});
      await loadAccounts();await onRefresh();setMessage('سطح دسترسی ذخیره شد.');
    });
  };
  const exportBundle=()=>act(async()=>{
    if(!window.confirm('فایل خروجی شامل اطلاعات کاری مجاز شماست. دانلود شود؟'))return;
    const {bundle}=await request('/api/bundle/export','POST',{scopeType:exportType,scopeId:exportType==='all'?undefined:exportId});
    const url=URL.createObjectURL(new Blob([JSON.stringify(bundle,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='poyara-project.json';a.click();URL.revokeObjectURL(url);
    setMessage('فایل محدوده مجاز آماده شد.');
  });
  return <>
    <header className="border-b border-[#D7E0DF] bg-white">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-[#08685F] text-lg font-bold text-white">پ</div>
          <div><div className="text-base font-bold">پویارا CRM</div><div className="text-xs text-[#4F6573]">{profile.name} · {connected?'متصل':'قطع ارتباط'}</div></div>
        </div>
        <button type="button" aria-label="تنظیمات تیم" onClick={()=>{setOpen(true);setMessage('');}} className="rounded-xl border border-[#D7E0DF] p-3 text-[#08685F]"><Settings size={19}/></button>
      </div>
    </header>
    {open&&<div role="dialog" aria-modal="true" aria-label="تنظیمات تیم" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3">
      <div className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-auto rounded-3xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-lg font-bold"><ShieldCheck size={21}/> تنظیمات تیم</h2><button type="button" onClick={()=>setOpen(false)} className="rounded-lg bg-[#F4F7F8] px-3 py-2">بستن</button></div>
        <div className="rounded-2xl bg-[#F4F7F8] p-3 text-sm">
          <strong>{profile.name}</strong> · {profile.role==='owner'?'مالک تیم':'عضو تیم'}
          <div dir="ltr" className="mt-1 text-xs text-[#4F6573]">{profile.email}</div>
        </div>
        {profile.role==='owner'&&<section className="space-y-3">
          <h3 className="flex items-center gap-2 font-bold"><Users size={18}/> اعضا و مجوز پروژه‌ها</h3>
          <form onSubmit={create} className="space-y-2 rounded-2xl border p-3">
            <div className="text-sm font-bold">عضو جدید</div>
            <input required className={field} value={name} onChange={e=>setName(e.target.value)} placeholder="نام عضو" />
            <input required type="email" dir="ltr" className={field} value={email} onChange={e=>setEmail(e.target.value)} placeholder="ایمیل ورود"/>
            <input required type="password" minLength={12} maxLength={128} className={field} value={password} onChange={e=>setPassword(e.target.value)} placeholder="رمز اولیه (حداقل ۱۲ نویسه)" autoComplete="new-password"/>
            <button disabled={busy} className={button}>ساخت حساب عضو</button>
          </form>
          <form onSubmit={grant} className="space-y-2 rounded-2xl border p-3">
            <div className="text-sm font-bold">دسترسی به دفترچه یا پروژه</div>
            <select className={field} value={member} onChange={e=>setMember(e.target.value)} required><option value="">عضو را انتخاب کنید</option>{accounts.filter(a=>a.role==='member').map(a=><option key={a.email} value={a.email}>{a.name} — {a.email}</option>)}</select>
            <select className={field} value={scopeType} onChange={e=>setScopeType(e.target.value as ScopeType)}><option value="project">فقط پروژه مشخص</option><option value="notebook">دفترچه و تمام پروژه‌های داخل آن</option></select>
            <select className={field} value={scopeId} onChange={e=>setScopeId(e.target.value)} required><option value="">محدوده را انتخاب کنید</option>{scopes.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <select className={field} value={role} onChange={e=>setRole(e.target.value)}><option value="viewer">فقط مشاهده</option><option value="editor">مشاهده و ویرایش</option><option value="admin">مدیریت محدوده</option><option value="none">لغو دسترسی مستقیم</option></select>
            <button disabled={busy||!member||!scopeId} className={button}>ثبت دسترسی</button>
            <p className="text-xs text-[#4F6573]">لغو مجوز پروژه، مجوز ارث‌برده از دفترچه را حذف نمی‌کند. دفترچه شخصی قابل اشتراک نیست.</p>
          </form>
          <ul className="space-y-1 text-xs">{grants.map(g=><li key={g.email+g.scopeType+g.scopeId} className="rounded-xl bg-[#F4F7F8] px-3 py-2">{accounts.find(a=>a.email===g.email)?.name||g.email} · {([ ...notebooks,...projects ]).find(s=>s.id===g.scopeId)?.name||g.scopeId} · {({viewer:'مشاهده',editor:'ویرایش',admin:'مدیریت'} as Record<string,string>)[g.role]}</li>)}</ul>
        </section>}
        <section className="space-y-2 rounded-2xl border p-3">
          <h3 className="text-sm font-bold">خروجی اطلاعات مجاز برای انتقال دستی</h3>
          <select value={exportType} onChange={e=>{const t=e.target.value as 'all'|ScopeType;setExportType(t);setExportId((t==='notebook'?notebooks:projects)[0]?.id||'');}} className={field}><option value="all">همه محدوده مجاز من</option><option value="notebook">یک دفترچه</option><option value="project">یک پروژه</option></select>
          {exportType!=='all'&&<select className={field} value={exportId} onChange={e=>setExportId(e.target.value)}>{exportOptions.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <button type="button" onClick={exportBundle} disabled={busy} className="flex gap-2 rounded-xl border px-4 py-3 text-sm"><Download size={19}/> دانلود خروجی</button>
          <p className="text-xs text-[#4F6573]">ورود فایل کامل و جلسه صوتی تیم در این مرحله غیرفعال‌اند.</p>
        </section>
        {message&&<p role="status" className="rounded-xl bg-[#F4F7F8] p-2 text-sm">{message}</p>}
        <button onClick={onLogout} type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#CC3039] py-3 font-semibold text-[#CC3039]"><LogOut size={18}/> خروج از حساب</button>
      </div>
    </div>}
  </>;
}
