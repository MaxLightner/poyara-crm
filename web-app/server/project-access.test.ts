import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';

test('authenticated shared projects, selected import, receipts and private scope are isolated',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'poyara-access-'));
  const port=await new Promise<number>((resolve,reject)=>{const server=net.createServer();server.on('error',reject);server.listen(0,'127.0.0.1',()=>{const a=server.address();const p=typeof a==='object'&&a?a.port:0;server.close(()=>resolve(p));});});
  const env={...process.env,POYARA_DATA_DIR:dir,POYARA_PUBLIC_ORIGIN:'',PORT:String(port),NODE_ENV:'production',POYARA_OWNER_EMAIL:'owner@example.test',POYARA_OWNER_NAME:'Fixture owner',POYARA_OWNER_PASSWORD:'fixture-password-xyz'};
  const boot=spawnSync(process.execPath,['--import','tsx','scripts/bootstrap-owner.ts'],{env,encoding:'utf8'});
  assert.equal(boot.status,0,boot.stderr);
  const server=spawn(process.execPath,['--import','tsx','server.ts'],{env,stdio:'ignore'});
  const base='http://127.0.0.1:'+port;
  async function request(path:string,method='GET',cookie='',body?:object,want=200){
    const r=await fetch(base+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await r.json();
    assert.equal(r.status,want,method+' '+path+' '+JSON.stringify(data));
    return {data,cookie:r.headers.get('set-cookie')?.match(/poyara_session=[a-f0-9]{64}/)?.[0]||''};
  }
  try{
    for(let i=0;i<60;i++){try{await request('/api/health');break;}catch(e){if(i===59)throw e;await new Promise(r=>setTimeout(r,100));}}
    await request('/api/state','GET','',undefined,401);
    const login=async(email:string)=>(await request('/api/auth/login','POST','',{email,password:'fixture-password-xyz'})).cookie;
    const owner=await login(env.POYARA_OWNER_EMAIL);assert.ok(owner);
    for(const email of ['member@example.test','viewer@example.test'])await request('/api/admin/accounts','POST',owner,{email,name:email,password:'fixture-password-xyz'},201);
    const m=await login('member@example.test'),v=await login('viewer@example.test');
    const nb=(await request('/api/notebooks','POST',owner,{name:'Fixture shared'},201)).data.notebook.id;
    const project=async(name:string)=>(await request('/api/projects','POST',owner,{notebookId:nb,name},201)).data.project.id;
    const a=await project('CHIDO fixture'),b=await project('KitchyAR fixture');
    const grant=(email:string,scopeId:string,role:string)=>request('/api/admin/grants','PATCH',owner,{email,scopeType:'project',scopeId,role});
    await grant('member@example.test',a,'editor');await grant('viewer@example.test',a,'viewer');
    const contacts=[{name:'Fixture contact',phone:'09120000001'}];
    const result=(await request('/api/contacts/import-selected','POST',m,{notebookId:nb,projectId:a,contacts})).data;
    assert.equal(result.created,1);
    assert.equal((await request('/api/contacts/import-selected','POST',m,{notebookId:nb,projectId:a,contacts})).data.skipped,1);
    await request('/api/contacts/import-selected','POST',m,{notebookId:nb,projectId:b,contacts},403);
    await request('/api/contacts/import-selected','POST',v,{notebookId:nb,projectId:a,contacts},403);
    assert.equal((await request('/api/contacts/import-selected','POST',owner,{notebookId:nb,projectId:b,contacts})).data.created,1);
    const mine=(await request('/api/state','GET',m)).data;
    assert.equal(mine.contacts.length,1);assert.equal(mine.contacts[0].projectId,a);
    assert.deepEqual(mine.projects.map((p:any)=>p.id),[a]);
    const all=(await request('/api/state','GET',owner)).data;
    const hidden=all.contacts.find((c:any)=>c.projectId===b);
    await request('/api/contacts/'+hidden.id,'DELETE',m,undefined,403);
    const r=(await request('/api/receipts','POST',m,{notebookId:nb,projectId:a,kind:'document',title:'Fixture A'},201)).data.receipt;
    await request('/api/receipts','POST',m,{notebookId:nb,projectId:b,kind:'document'},403);
    await request('/api/receipts','POST',owner,{notebookId:nb,projectId:b,kind:'document',title:'Fixture B'},201);
    await request('/api/receipts/'+r.id+'/assign','PATCH',owner,{contactId:hidden.id},403);
    const scoped=(await request('/api/state','GET',m)).data;
    assert.equal(scoped.receipts.length,1);assert.equal(scoped.receipts[0].id,r.id);
    const privateNb=(await request('/api/notebooks','POST',m,{name:'Fixture private',isPrivate:true},201)).data.notebook.id;
    assert.ok(!(await request('/api/state','GET',owner)).data.notebooks.some((n:any)=>n.id===privateNb));
    await grant('member@example.test',a,'none');
    assert.equal((await request('/api/state','GET',m)).data.contacts.length,0);
    await request('/api/auth/logout','POST',m,{});
    await request('/api/state','GET',m,undefined,401);
  }finally{server.kill();await new Promise(r=>server.once('exit',r));rmSync(dir,{recursive:true,force:true});}
});
