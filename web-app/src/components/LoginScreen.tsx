import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
export function LoginScreen({busy,error,onLogin}:{busy:boolean;error:string;onLogin:(email:string,password:string)=>Promise<void>}) {
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 return <main dir="rtl" className="grid min-h-screen place-items-center bg-[#F4F7F8] p-4">
   <section className="w-full max-w-sm space-y-5 rounded-3xl border border-[#D7E0DF] bg-white p-6 shadow-sm">
     <div className="flex items-center gap-3"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#08685F] text-xl font-bold text-white">پ</div><div><h1 className="text-xl font-bold text-[#1C3038]">پویارا CRM</h1><p className="text-sm text-[#4F6573]">فضای کاری و پروژه‌های شما</p></div></div>
     <form onSubmit={e=>{e.preventDefault();void onLogin(email,password);setPassword('');}} className="space-y-3">
       <label className="block text-sm font-semibold">ایمیل حساب<input dir="ltr" value={email} onChange={e=>setEmail(e.target.value)} required type="email" autoComplete="username" className="mt-1 w-full rounded-xl border border-[#D7E0DF] p-3"/></label>
       <label className="block text-sm font-semibold">رمز عبور<input value={password} onChange={e=>setPassword(e.target.value)} required type="password" autoComplete="current-password" className="mt-1 w-full rounded-xl border border-[#D7E0DF] p-3"/></label>
       <button disabled={busy} className="w-full rounded-xl bg-[#08685F] py-3 font-bold text-white disabled:opacity-50">{busy?'در حال بررسی...':'ورود امن'}</button>
     </form>
     {error&&<p role="alert" className="text-sm text-[#CC3039]">{error}</p>}
     <p className="flex items-center gap-2 text-xs text-[#4F6573]"><ShieldCheck size={18}/> دسترسی هر حساب بر اساس پروژه‌های مجاز تعیین می‌شود.</p>
   </section>
 </main>;
}
