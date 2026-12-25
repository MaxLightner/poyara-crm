import { useCallback, useEffect, useRef, useState } from 'react';
import type { CallAnalyticsSummary, CallLog, Contact, FollowUp, InteractionLog, Notebook, Project, ReceiptItem, TeamMember } from '../types/crm';

export type ScopeRole = 'viewer'|'editor'|'admin';
export interface AccessMap { notebookRoles: Record<string, ScopeRole|null>; projectRoles: Record<string,ScopeRole|null> }
export interface LocalUserProfile { email:string; name:string; role:'owner'|'member' }
export interface CrmAppState {
  notebooks:Notebook[]; projects:Project[]; contacts:Contact[]; interactions:InteractionLog[];
  callLogs:CallLog[]; followUps:FollowUp[]; receipts:ReceiptItem[]; members:TeamMember[];
  access:AccessMap;
}
const emptyState=():CrmAppState=>({notebooks:[],projects:[],contacts:[],interactions:[],callLogs:[],followUps:[],receipts:[],members:[],access:{notebookRoles:{},projectRoles:{}}});
export const canWrite=(role?:ScopeRole|null)=>role==='editor'||role==='admin';

export function useCrmSync() {
  const [profile,setProfile]=useState<LocalUserProfile|null>(null);
  const [state,setState]=useState<CrmAppState>(emptyState);
  const [loading,setLoading]=useState(true);
  const [authLoading,setAuthLoading]=useState(true);
  const [authError,setAuthError]=useState('');
  const [analytics,setAnalytics]=useState<CallAnalyticsSummary|null>(null);
  const [connected,setConnected]=useState(false);
  const generation=useRef(0);
  const requestSequence=useRef(0);
  const clear=useCallback(()=>{
    generation.current++;setProfile(null);setState(emptyState());setAnalytics(null);setConnected(false);setLoading(false);
  },[]);
  const refreshState=useCallback(async()=>{
    const stamp=generation.current, sequence=++requestSequence.current;
    const current=()=>stamp===generation.current && sequence===requestSequence.current;
    try {
      const res=await fetch('/api/state',{cache:'no-store'});
      if(stamp!==generation.current)return;
      if(res.status===401){clear();return;}
      if(!res.ok)throw new Error('ارتباط برقرار نشد');
      const next=await res.json() as CrmAppState;
      if(current()){setState(next);setConnected(true);}
      const stats=await fetch('/api/analytics/calls',{cache:'no-store'});
      if(stats.status===401 && stamp===generation.current){clear();return;}
      if(stats.ok && current()){
        const result=await stats.json() as CallAnalyticsSummary;
        if(current())setAnalytics(result);
      }
    } catch {
      // Fail closed: stale protected records are not rendered or cached while disconnected.
      if(current()){setState(emptyState());setAnalytics(null);setConnected(false);}
    } finally{if(current())setLoading(false);}
  },[clear]);

  useEffect(()=>{
    // Remove old preview's unencrypted, unscoped cache once and never write protected state to localStorage.
    try { localStorage.removeItem('poyara_crm_state_cache_v2');localStorage.removeItem('poyara_user_profile_v2'); } catch {}
    let live=true;
    fetch('/api/auth/session',{cache:'no-store'}).then(async r=>{
      if(live&&r.ok){const data=await r.json();if(live)setProfile(data.user);}
    }).catch(()=>{}).finally(()=>{if(live)setAuthLoading(false);});
    return ()=>{live=false;};
  },[]);

  useEffect(()=>{
    if(!profile)return;
    setLoading(true);
    refreshState();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')refreshState();},12000);
    const resume=()=>{if(document.visibilityState==='visible')refreshState();};
    document.addEventListener('visibilitychange',resume);
    return ()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',resume);};
  },[profile?.email,refreshState]);

  const login=async(email:string,password:string)=>{
    generation.current++;setAuthError('');setState(emptyState());setAnalytics(null);setAuthLoading(true);
    try{
      const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
      const data=await r.json();
      if(!r.ok)throw new Error(data.error||'ورود انجام نشد');
      setProfile(data.user);
    }catch(e){setAuthError(e instanceof Error?e.message:'ورود انجام نشد');clear();}
    finally{setAuthLoading(false);}
  };
  const logout=async()=>{
    // Hide private state immediately; if the server logout fails, report that the session may still exist.
    clear();
    setAuthError('');
    try{
      const r=await fetch('/api/auth/logout',{method:'POST'});
      if(!r.ok)throw new Error('خروج از سرور انجام نشد');
    }catch{setAuthError('اطلاعات از صفحه پاک شد؛ خروج سرور را پس از اتصال دوباره انجام دهید.');}
  };
  return {state,loading,analytics,profile,authLoading,authError,connected,login,logout,refreshState};
}
