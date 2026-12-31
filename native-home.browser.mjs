// Isolated native Home fixture. No live account, notification, acknowledgement or route calls.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url)),home=process.env.PRESENT_HOME_ROOT;
if(!home)throw Error('Set PRESENT_HOME_ROOT to the Present Home owner checkout');
const manifest=JSON.parse(await fs.readFile(path.join(root,'plugin.json'),'utf8'));
const {selectRemotePanel}=await import(pathToFileURL(path.join(home,'node-overview.mjs')));
const {validateOperation}=await import(pathToFileURL(path.join(home,'scoped-bridge.mjs')));
const panel=selectRemotePanel(manifest.ui,manifest);
assert.equal(panel?.tag,'tr-operator-alerts-home');
assert.deepEqual(manifest.native_home_reads,[]);
for(const op of ['home-summary','incidents','review-incident','review-all'])assert.throws(()=>validateOperation({id:'operator-alerts',valid:true,manifest},op,[]));
const {chromium}=createRequire(path.join(process.env.PLAYWRIGHT_HOST||home,'package.json'))('playwright');
const summary={ok:true,schemaVersion:1,source:'local-global-operator',coverage:'observed',unreviewed:4,reviewed:10,critical:1,high:2,info:1,unknown:0,displayUnread:4,visible:[{title:'Critical fixture',severity:'critical',createdAt:'2026-12-31T00:00:00Z'},{title:'High fixture',severity:'high',createdAt:'2026-12-31T00:00:00Z'}],snapshot:'a'.repeat(64)};
let current=summary,reads=0,writes=0,version=0,delayed=false,release;
const pageSource=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#e8e2dd;--glass-radius-card:18px;--glass-radius-button:12px}
body.dark{background:#36383d;color:#e8e8ea;--ph-obj-bg:rgba(55,61,69,.85);--ph-obj-ink:#e4e7ed;--ph-obj-border:#65666b;--ph-muted:#bdc4d0;--ph-raised:#4b505a}</style>
<body><script type="module">import {createScopedHost} from '/scoped-host.js';await import('/home.js');
const dark=new URLSearchParams(location.search).has('dark');document.body.classList.toggle('dark',dark);
const host=createScopedHost({pluginId:'operator-alerts',selection:{node:'fixture',workspace:'global'},surface:{getTheme:()=>({darkMode:dark})},
request:async(url,init)=>{const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(init.body)});const data=await response.json();if(!response.ok)throw Object.assign(Error(data.message),data);return data;}});
// Fixture-only typed adaptation until shared Host implements these fixed routes.
const typed=Object.create(host);
const call=async(path,body)=>{const before=host.scope;const v=before.view;if(before.status!=='ready'||!v.node.local||v.account!=='operator'||v.workspace.id!=='global'||v.profile)throw Error('Scope denied');const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),result=await r.json();if(!r.ok||host.scope.key!==before.key)throw Error('Scope changed');return result;};
typed.alertsSummary=()=>call('/api/operator-alerts/home-summary',{});
typed.alertsDismissVisible=snapshot=>call('/api/operator-alerts/home-dismiss-visible',{snapshot});
const node=document.createElement('tr-operator-alerts-home');node.host=new URLSearchParams(location.search).has('noTyped')?host:typed;document.body.append(node);window.host=host;await host.resolve();</script></body>`;
const server=http.createServer(async(req,res)=>{
  const send=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  try{
    if(req.url.startsWith('/?')||req.url==='/'){res.writeHead(200,{'content-type':'text/html'});res.end(pageSource);return;}
    if(req.url==='/home.js'||req.url==='/scoped-host.js'){const file=req.url==='/home.js'?path.join(root,panel.module):path.join(home,'ui','scoped-host.js');res.writeHead(200,{'content-type':'text/javascript'});res.end(await fs.readFile(file));return;}
    if(req.method!=='POST'){send({},404);return;}
    let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);
    if(req.url==='/api/present-home/scope'){
      if(body.scope.node==='offline'){send({code:'node-offline',message:'Offline'},503);return;}
      version++;send({scopeKey:'scope-'+version,scope:{node:{id:body.scope.node,local:body.scope.node==='fixture'},account:body.scope.account||'operator',workspace:{id:body.scope.workspace},...(body.scope.profile?{profile:body.scope.profile}:{})}});return;
    }
    if(req.url==='/api/operator-alerts/home-dismiss-visible'){
      assert.deepEqual(body,{snapshot:summary.snapshot});writes++;
      current={...summary,displayUnread:2,visible:[],snapshot:null};
      send({ok:true,schemaVersion:1,source:'local-global-operator',dismissedCount:2});return;
    }
    assert.equal(req.url,'/api/operator-alerts/home-summary');assert.deepEqual(body,{});
    reads++;const result=current;
    if(delayed){delayed=false;await new Promise(resolve=>{release=resolve;});}
    send(result);
  }catch(error){send({message:'Fixture refused request: '+error.message},error.status||403);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
  for(const [width,height] of [[390,844],[768,1024],[1440,900]])for(const dark of [false,true]){
    current=summary;
    const context=await browser.newContext({viewport:{width,height},isMobile:width===390,hasTouch:width===390});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port+'/?'+(dark?'dark':'light'));
    const ui=page.locator('tr-operator-alerts-home');
    await ui.getByText('Notifications',{exact:true}).waitFor();
    assert.equal(await ui.locator('.count').textContent(),'4');
    await ui.getByText('Breakdown',{exact:true}).click();await ui.getByText('Critical',{exact:true}).waitFor();
    const metrics=await ui.evaluate(e=>({width:e.shadowRoot.querySelector('.native').scrollWidth,client:e.clientWidth,
      button:e.shadowRoot.querySelector('button').getBoundingClientRect().height,radius:getComputedStyle(e.shadowRoot.querySelector('.panel')).borderRadius,
      bg:getComputedStyle(e.shadowRoot.querySelector('.panel')).backgroundColor,theme:e.dataset.theme}));
    assert.ok(metrics.width<=metrics.client+1,JSON.stringify(metrics));assert.ok(metrics.button>=44);
    assert.ok(!metrics.radius.includes('999'));assert.notEqual(metrics.bg,'rgb(0, 0, 0)');assert.equal(metrics.theme,dark?'dark':'light');
    assert.equal(await ui.getByRole('button',{name:/acknowledge|clear|review all|send/i}).count(),0);
    const writesBefore=writes;
    assert.equal(await ui.locator('.notice-row').count(),2);
    // Desktop/keyboard-accessible explicit dismissal; one real mobile touch swipe on the bounded list.
    if(width===390){
      const box=await ui.locator('.visible-alerts').boundingBox(),session=await context.newCDPSession(page);
      const y=box.y+box.height-18,x=box.x+box.width-30;
      await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-140,y}]});
      await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else await ui.getByRole('button',{name:'Dismiss shown notifications'}).click();
    await ui.getByText('Shown notifications dismissed.',{exact:true}).waitFor();
    await ui.getByText('Notifications',{exact:true}).waitFor();
    assert.equal(writes,writesBefore+1);assert.equal(await ui.locator('.count').textContent(),'2');
    if(process.env.NATIVE_HOME_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NATIVE_HOME_SCREENSHOT_DIR,'alerts-'+width+'-'+(dark?'dark':'light')+'.png')});
    current={...summary,coverage:'unobserved',unreviewed:0,critical:0,high:0,info:0,reviewed:0,displayUnread:0,visible:[],snapshot:null};
    await ui.getByRole('button',{name:'Refresh alerts'}).click();
    await ui.getByText('No recorded incidents',{exact:true}).waitFor();
    assert.equal(await ui.locator('.count').textContent(),'—');
    const countBefore=reads;
    await page.evaluate(()=>window.host.select({workspace:'project'}));await ui.getByText('Operator inbox unavailable in this selection.',{exact:true}).waitFor();
    assert.equal(await ui.locator('.count').count(),0);
    await page.evaluate(()=>window.host.select({workspace:'global',account:'acct-other'}));
    await ui.getByText('Operator inbox unavailable in this selection.',{exact:true}).waitFor();
    await page.evaluate(()=>window.host.select({account:'operator',profile:'other-profile'}));
    await ui.getByText('Operator inbox unavailable in this selection.',{exact:true}).waitFor();
    await page.evaluate(()=>window.host.select({profile:null,node:'peer'}));
    await ui.getByText('Operator inbox unavailable in this selection.',{exact:true}).waitFor();
    assert.equal(reads,countBefore);
    current=summary;await page.evaluate(()=>window.host.select({node:'fixture'}));
    await ui.getByText('Notifications',{exact:true}).waitFor();
    delayed=true;await ui.getByRole('button',{name:'Refresh alerts'}).click();
    while(!release)await new Promise(r=>setTimeout(r,5));
    await page.evaluate(()=>window.host.select({node:'offline'}));release();release=null;
    await ui.getByText('Operator inbox unavailable in this selection.',{exact:true}).waitFor();
    assert.equal(await ui.locator('.count').count(),0);assert.deepEqual(errors,[]);
    await context.close();console.log(width+'x'+height+' '+(dark?'dark':'light')+' PASS');
  }
  const fallback=await browser.newPage();
  await fallback.goto('http://127.0.0.1:'+server.address().port+'/?noTyped');
  const fallbackUi=fallback.locator('tr-operator-alerts-home');
  await fallbackUi.getByText('Could not read alert summary.',{exact:true}).waitFor();
  assert.equal(await fallbackUi.getByRole('button',{name:'Dismiss shown notifications'}).count(),0);
  await fallback.close();
  assert.equal(reads,30);assert.equal(writes,6);
  console.log('Native typed callback fixture, local/global-only display, project/account/profile/peer refusal, stale response, 44px controls, explicit bounded dismiss via swipe/button across six browser cases.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
