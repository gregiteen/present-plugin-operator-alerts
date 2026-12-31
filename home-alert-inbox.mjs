/** Bounded, server-held snapshots. No browser-supplied incident IDs or selectors. */
import { randomBytes } from 'node:crypto';
import { projectHomeAlertSummary } from './notify-core.mjs';
import { safeAlertText } from './source-context.mjs';
const VALID_ID=/^[a-f0-9]{64}$/;
const TOKEN=/^[a-f0-9]{64}$/;
const TTL_MS=120_000, MAX_SNAPSHOTS=256, MAX_VISIBLE=6;
const isDate=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const isVisible=v=>v&&VALID_ID.test(v.id)&&isDate(v.createdAt)&&!isDate(v.reviewedAt)&&!isDate(v.homeDismissedAt);
const severity=v=>['critical','high','info'].includes(v.severity)?v.severity:'info';
const priority=v=>({critical:0,high:1,info:2})[severity(v)];
export function createHomeAlertInbox({readRecords,dismissIncident,now=Date.now}={}){
  if(typeof readRecords!=='function'||typeof dismissIncident!=='function')throw Error('Owner ledger binding required');
  const snapshots=new Map();
  function expire(){
    for(const [key,s] of snapshots)if(s.expires<=now()&&!s.pending)snapshots.delete(key);
    while(snapshots.size>=MAX_SNAPSHOTS){const old=[...snapshots].find(([,s])=>!s.pending);if(!old)throw Error('Snapshot capacity unavailable');snapshots.delete(old[0]);}
  }
  function summary(){
    expire();
    const records=readRecords();
    const aggregate=projectHomeAlertSummary(records);
    const visible=records.map(r=>r?.value).filter(isVisible).sort((a,b)=>priority(a)-priority(b)||b.createdAt.localeCompare(a.createdAt)||b.id.localeCompare(a.id));
    const selected=visible.slice(0,MAX_VISIBLE);
    let snapshot=null;
    if(selected.length){
      snapshot=randomBytes(32).toString('hex');
      snapshots.set(snapshot,{expires:now()+TTL_MS,ids:selected.map(v=>({id:v.id,createdAt:v.createdAt})),pending:null,result:null});
    }
    return {...aggregate,schemaVersion:1,source:'local-global-operator',displayUnread:visible.length,
      visible:selected.map(v=>({title:safeAlertText(v.title,120)||'Operator alert',severity:severity(v),createdAt:new Date(v.createdAt).toISOString()})),snapshot};
  }
  async function dismissVisible(snapshot){
    if(typeof snapshot!=='string'||!TOKEN.test(snapshot))throw Object.assign(Error('Invalid snapshot'),{code:'snapshot-invalid'});
    const stored=snapshots.get(snapshot);
    if(!stored||stored.expires<=now())throw Object.assign(Error('Snapshot expired'),{code:'snapshot-expired'});
    if(stored.result)return stored.result;
    if(stored.pending)return stored.pending;
    const operation=(async()=>{
      for(const {id,createdAt} of stored.ids)await dismissIncident(id,createdAt);
      stored.result={ok:true,schemaVersion:1,source:'local-global-operator',dismissedCount:stored.ids.length};
      return stored.result;
    })();
    stored.pending=operation;
    try{return await operation;}finally{stored.pending=null;}
  }
  return Object.freeze({summary,dismissVisible});
}
