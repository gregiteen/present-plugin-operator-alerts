import {describe,it,expect,vi} from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createAlertHomeRouter,canUseAlertHome,parseAlertHomeBody} from './home-router.mjs';

describe('fixed visible alert snapshot',()=>{
  it('uses actual isolated SSSS incident writes, preserves review and responder state, never dismisses unseen alerts',async()=>{
    const home=await fs.mkdtemp(path.join(os.tmpdir(),'alerts-home-snapshot-'));
    const prior=process.env.TR_NOTIFY_HOME;process.env.TR_NOTIFY_HOME=home;vi.resetModules();
    try{
      const {readGlobalHomeAlertRecords,dismissGlobalHomeIncident,responseIncident,listIncidents}=await import('./notify-core.mjs');
      const {PluginStateStore}=await import('./ssss-store.mjs');
      const {createHomeAlertInbox}=await import('./home-alert-inbox.mjs');
      const put=async(eventId,severity='info')=>{
        const id=createHash('sha256').update(JSON.stringify(['fixture',eventId])).digest('hex'),createdAt='2026-12-31T01:00:00Z';
        await new PluginStateStore(path.join(home,'incidents',id+'.json'),'operator-alerts').writeInProcess({id,eventId,source:'fixture',title:'Fixture '+eventId,message:'private retained evidence',severity,createdAt,reviewedAt:null});
        return id;
      };
      const first=await put('existing-critical','critical');for(let i=0;i<6;i++)await put('other-'+i);
      let clock=1000,writes=0;
      const inbox=createHomeAlertInbox({readRecords:readGlobalHomeAlertRecords,dismissIncident:async(...args)=>{writes++;await dismissGlobalHomeIncident(...args);},now:()=>clock});
      const before=inbox.summary();expect(before.visible).toHaveLength(6);expect(before.displayUnread).toBe(7);expect(before.unreviewed).toBe(7);expect(before.visible[0].severity).toBe('critical');expect(writes).toBe(0);
      expect(JSON.stringify(before)).not.toContain(first);expect(JSON.stringify(before)).not.toContain('private retained evidence');
      const newer=await put('new-critical','critical');
      await expect(inbox.dismissVisible(newer)).rejects.toMatchObject({code:'snapshot-expired'});
      const results=await Promise.all([inbox.dismissVisible(before.snapshot),inbox.dismissVisible(before.snapshot)]);
      expect(results[0]).toEqual(results[1]);expect(results[0].dismissedCount).toBe(6);expect(writes).toBe(6);
      expect(await inbox.dismissVisible(before.snapshot)).toEqual(results[0]);expect(writes).toBe(6);
      const after=inbox.summary();expect(after.displayUnread).toBe(2);expect(after.visible[0].title).toBe('Fixture new-critical');expect(after.unreviewed).toBe(8);
      expect(listIncidents({state:'unreviewed',limit:100}).incidents).toHaveLength(8);
      expect(responseIncident('fixture','existing-critical')).toMatchObject({incidentId:first});expect(responseIncident('fixture','new-critical')).toMatchObject({incidentId:newer});
      expect(readGlobalHomeAlertRecords().find(r=>r.value.id===first).value).toMatchObject({reviewedAt:null,homeDismissedAt:expect.any(String),message:'private retained evidence'});
      expect(readGlobalHomeAlertRecords().find(r=>r.value.id===newer).value.homeDismissedAt).toBeUndefined();
      clock+=120001;
      await expect(inbox.dismissVisible(before.snapshot)).rejects.toMatchObject({code:'snapshot-expired'});
      await expect(dismissGlobalHomeIncident(newer,'2026-01-01T00:00:00Z')).rejects.toThrow('changed');
      expect(writes).toBe(6);
    }finally{if(prior===undefined)delete process.env.TR_NOTIFY_HOME;else process.env.TR_NOTIFY_HOME=prior;await fs.rm(home,{recursive:true,force:true});}
  });
});
const owner={type:'dashboard_session',profile_principal:'local:dashboard',scopes:['*']};
const req={cookies:{session:'fake-fixture'},headers:{origin:'https://fixture.invalid'},protocol:'https',get:()=> 'fixture.invalid',is:()=>true,body:{},query:{}};
it('denies missing proof, open local, peer, nonowner, scope or foreign origin',()=>{
  expect(canUseAlertHome(owner,req)).toBe(true);
  for(const auth of [null,{...owner,local:true},{...owner,method:'mesh'},{...owner,profile_principal:'google:other'},{...owner,scopes:['health:read']}])expect(canUseAlertHome(auth,req)).toBe(false);
  for(const altered of [{...req,cookies:{}},{...req,headers:{...req.headers,authorization:'Bearer fake'}},{...req,headers:{origin:'https://other.invalid'}},{...req,headers:{...req.headers,'sec-fetch-site':'cross-site'}}])expect(canUseAlertHome(owner,altered)).toBe(false);
  for(const body of [{node:'peer'},{workspace:'global'},{profile:'other'},{ids:['a'.repeat(64)]},{snapshot:'a'.repeat(64),ids:['a'.repeat(64)]}]){expect(()=>parseAlertHomeBody({...req,body},true)).toThrow();expect(()=>parseAlertHomeBody({...req,body},false)).toThrow();}
  expect(parseAlertHomeBody({...req,body:{snapshot:'a'.repeat(64)}},true)).toBe('a'.repeat(64));
});
it.skipIf(!process.env.PRESENT_ALERT_AUTH_HOST||!process.env.PRESENT_ALERT_CORE_ROOT)('actual Auth-signed owner route permits fixed summary and token-only dismissal; no live records',async()=>{
  const authRoot=process.env.PRESENT_ALERT_AUTH_HOST,coreRoot=process.env.PRESENT_ALERT_CORE_ROOT;
  if(!authRoot||!coreRoot)throw Error('Set PRESENT_ALERT_AUTH_HOST and PRESENT_ALERT_CORE_ROOT for signed fixture');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'alert-home-http-'));
  const require=createRequire(path.join(coreRoot,'package.json')),express=require('express'),cookieParser=require('cookie-parser');
  const brain=path.join(dir,'auth'),env={TR_SECRETS_PASSWORD:randomBytes(32).toString('hex'),TR_SECRETS_NO_KEYCHAIN:'1',TR_ENV_FILE:path.join(brain,'nonexistent')};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);let server;
  try{
    await fs.mkdir(brain,{mode:0o700});
    const load=n=>import(pathToFileURL(path.join(authRoot,'src',n+'.mjs')).href);
    const {createSessionCredentials}=await load('session-credentials'),{createServerAuth}=await load('server-auth');
    await createSessionCredentials({brainDir:brain}).setDashboardPassword(randomBytes(24).toString('hex'));
    const native=createServerAuth({brainDir:brain,authBrainDir:brain,nodeEnv:'test',watchdog:{isIpBlocked:()=>false,recordAuthFailure(){}},findValidKeyByToken:()=>null,keyHasAnyScope:()=>false,recordKeyUsage:()=>false,logger:{error(){},warn(){},info(){}}});
    const signed=native.signSessionToken({user:'admin',auth_type:'gateway'},{ttlSeconds:300}),other=native.signSessionToken({user:'other@example.invalid',auth_type:'google_oauth2',google_sub:'other-fixture'},{ttlSeconds:300});
    let reads=0,writes=0;const snapshot='a'.repeat(64);
    const inbox={summary:()=>{reads++;return {ok:true,schemaVersion:1,source:'local-global-operator',snapshot}},dismissVisible:s=>{writes++;if(s!==snapshot)throw Object.assign(Error('expired'),{code:'snapshot-expired'});return {ok:true,schemaVersion:1,source:'local-global-operator',dismissedCount:1}}};
    const app=express().use(express.json()).use(cookieParser()).use(createAlertHomeRouter({Router:express.Router,requireAuth:native.requireAuth,inbox}));
    server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.once('error',reject)});
    const origin='http://127.0.0.1:'+server.address().port;
    const post=(route,token,body={},headers={},query='')=>fetch(origin+'/api/operator-alerts/'+route+query,{method:'POST',headers:{'content-type':'application/json',origin,...(token?{cookie:'session='+token}:{}),...headers},body:JSON.stringify(body)});
    for(const route of ['home-summary','home-dismiss-visible']){
      const body=route==='home-summary'?{}:{snapshot};
      expect((await post(route,null,body)).status).toBe(401);expect((await post(route,'forged',body)).status).toBe(401);expect((await post(route,other,body)).status).toBe(403);
      expect((await post(route,signed,body,{origin:'https://foreign.invalid'})).status).toBe(403);
      expect((await post(route,signed,body,{'sec-fetch-site':'cross-site'})).status).toBe(403);
      expect((await post(route,signed,{...body,node:'peer'})).status).toBe(400);
      expect((await post(route,signed,{...body,ids:['b'.repeat(64)]})).status).toBe(400);
      expect((await post(route,signed,body,{},'?workspace=other')).status).toBe(400);
    }
    expect(reads).toBe(0);expect(writes).toBe(0);
    const sum=await post('home-summary',signed);expect(sum.status).toBe(200);expect(sum.headers.get('cache-control')).toMatch(/no-store/);expect((await sum.json()).snapshot).toBe(snapshot);
    expect((await post('home-dismiss-visible',signed,{snapshot})).status).toBe(200);
    expect((await post('home-dismiss-visible',signed,{snapshot:'b'.repeat(64)})).status).toBe(409);
    expect(reads).toBe(1);expect(writes).toBe(2);
  }finally{if(server)await new Promise(r=>server.close(r));for(const [k,v]of Object.entries(previous))if(v===undefined)delete process.env[k];else process.env[k]=v;await fs.rm(dir,{recursive:true,force:true});}
},20000);
