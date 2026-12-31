const channels = {
  os: 'Desktop',
  email: 'Email',
  sms: 'SMS',
  webhook: 'Webhook',
  telegram: 'Direct message',
  slack: 'Team chat',
  discord: 'Community chat',
  github: 'Issue tracker',
  webpush: 'Browser notifications',
};
const states = {
  accepted: 'Accepted',
  failed: 'Failed',
  pending: 'Pending',
  duplicate: 'Duplicate',
  suppressed: 'Suppressed',
  'dry-run': 'Dry run passed',
};
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const needsAttention = row => row.outcome === 'unknown' || row.status === 'failed' || row.status === 'pending';
const fromHost = response => typeof response === 'string' ? JSON.parse(response) : response;
const channelName = channel => Object.hasOwn(channels, channel) ? channels[channel] : 'Unknown route';
const stateName = state => Object.hasOwn(states, state) ? states[state] : 'Unavailable';
const incidentIdPattern = /^[a-f0-9]{64}$/;

function timestamp(value) {
  const date = new Date(value);
  const time = document.createElement('time');
  time.dateTime = date.toISOString();
  time.textContent = timeFormat.format(date);
  return time;
}

const NATIVE_STYLE=`
:host{display:block;container-type:inline-size;overscroll-behavior:contain;background:transparent;color:var(--ph-obj-ink,#473f3b);font:15px/1.45 system-ui,sans-serif}
:host([data-theme="dark"]){color:var(--ph-obj-ink,#e8e2de)}
.native {--oa-card:var(--ph-obj-bg,rgba(249,246,242,.86));--oa-line:var(--ph-obj-border,rgba(130,113,105,.23));--oa-muted:var(--ph-muted,var(--ph-obj-muted,#695d56));--oa-accent:#b85b23;--oa-raised:var(--ph-raised,rgba(234,222,209,.58));display:grid;gap:12px;padding:clamp(10px,2.5vw,22px)}
:host([data-theme="dark"]) .native{--oa-card:var(--ph-obj-bg,rgba(58,56,56,.86));--oa-line:var(--ph-obj-border,rgba(192,181,172,.25));--oa-muted:var(--ph-muted,var(--ph-obj-muted,#c6bcb6));--oa-accent:#f4a66f;--oa-raised:var(--ph-raised,rgba(98,78,68,.4))}
.native * {box-sizing:border-box;min-width:0}
.native header{display:flex;align-items:center;justify-content:space-between;gap:10px}
.native h1{font:650 clamp(22px,4vw,30px)/1.15 Georgia,serif;margin:0}
.native h2{font-size:15px;font-weight:650;margin:0}
.native p{margin:0;color:var(--oa-muted);overflow-wrap:anywhere}
.native button{border:1px solid var(--oa-line);border-radius:var(--glass-radius-button,12px);height:44px;width:44px;display:grid;place-items:center;padding:0;font:22px/1 system-ui,sans-serif;color:var(--oa-accent);background:var(--oa-card);cursor:pointer;touch-action:manipulation}
.native button:disabled{opacity:.5;cursor:not-allowed}
.native button:focus-visible,.native summary:focus-visible{outline:2px solid var(--oa-accent);outline-offset:2px}
.native .panel{display:grid;gap:11px;padding:15px;border:1px solid var(--oa-line);border-radius:var(--glass-radius-card,18px);background:var(--oa-card);backdrop-filter:blur(14px);box-shadow:0 5px 18px rgba(98,75,62,.07)}
.native .alert-summary{grid-template-columns:auto 1fr;align-items:center;gap:15px}
.native .count{color:var(--oa-accent);font-size:clamp(40px,7vw,60px);font-weight:650;font-variant-numeric:tabular-nums;line-height:1;letter-spacing:-.06em}
.native .critical{color:var(--oa-accent);font-weight:650}
.native .summary-body{display:grid;gap:4px}
.native details summary{min-height:44px;cursor:pointer;padding:9px 0}
.native .metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.native .metric{display:grid;gap:3px;padding:11px;border-radius:var(--glass-radius-button,12px);background:var(--oa-raised)}
.native .metric output{font-size:24px;font-weight:650;font-variant-numeric:tabular-nums}
.native .metric small{color:var(--oa-muted)}
.native .visible-alerts{touch-action:pan-y}
.native .visible-header{display:flex;align-items:center;justify-content:space-between}
.native .notice-row{display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--oa-line);overflow-wrap:anywhere}
.native .severity{font-size:11px;color:var(--oa-muted);text-transform:capitalize}
.native .severity.critical{color:var(--oa-accent);font-weight:700}
@media(prefers-reduced-motion:no-preference){.native button{transition:transform .16s,background-color .16s}.native button:active{transform:scale(.96)}}
`;
function nativeEl(tag,props={},...children){
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props)){
    if(key==='text')node.textContent=String(value);
    else if(key.startsWith('aria-')||key==='role')node.setAttribute(key,String(value));
    else node[key]=value;
  }
  for(const child of children)if(child!=null)node.append(child);
  return node;
}

export class OperatorAlertsHome extends HTMLElement {
  filter = 'all';
  loading = false;
  incidentState = 'unreviewed';
  incidentCursors = { unreviewed: null, archived: null };
  incidentHistory = { unreviewed: [null], archived: [null] };
  incidentPages = { unreviewed: null, archived: null };
  selectedIncident = null;
  _host = null;
  _unsubTheme = null;
  _unsubScope = null;
  _nativeEpoch = 0;
  _native = null;

  get nativeMode() { return typeof this._host?.onScopeChange === 'function' && !!this._host.scope; }

  _applyTheme(theme) {
    this.setAttribute('data-theme', theme === 'dark' || theme?.darkMode === true ? 'dark' : 'light');
  }

  get host() {
    return this._host;
  }

  set host(value) {
    this._nativeEpoch++;
    this.loading=false;
    this.snapshot=null;
    this._native=null;
    if (this._unsubScope) { this._unsubScope(); this._unsubScope=null; }
    this._host = value;
    this.toggleAttribute('data-native',this.nativeMode);
    if (typeof this._unsubTheme === 'function') {
      try { this._unsubTheme(); } catch {}
      this._unsubTheme = null;
    }
    const initial = value?.surface?.theme?.();
    if (initial) this._applyTheme(initial);
    if (typeof value?.surface?.onThemeChange === 'function') {
      this._unsubTheme = value.surface.onThemeChange(next => this._applyTheme(next));
    }
    if(this.nativeMode){
      clearInterval(this.timer);
      this._unsubScope=value.onScopeChange(next=>this._nativeScopeChanged(next));
      this._nativeScopeChanged(value.scope);
    }
  }

  connectedCallback() {
    if(this.nativeMode){
      if(!this.shadowRoot)this.attachShadow({mode:'open'});
      if(!this._unsubScope)this.host=this._host;
      else this._nativeScopeChanged(this._host.scope);
      return;
    }
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `
        <style>
          :host {
            --oa-bg: var(--ph-bg, var(--color-background, #ffffff));
            --oa-surface: var(--ph-surface, var(--color-surface, #f7f3ef));
            --oa-text: var(--ph-ink, var(--color-text, #1c1714));
            --oa-muted: var(--ph-muted, var(--color-muted, #5c4b40));
            --oa-border: var(--ph-border, var(--color-border, #d8c8bc));
            --oa-primary: var(--ph-accent, var(--color-primary, #c25e00));
            display: block;
            container-type: inline-size;
            overscroll-behavior: contain;
            background: var(--oa-bg);
            color: var(--oa-text);
            font: var(--typography-body-font-size, 15px)/1.5 var(--typography-body-font-family, system-ui, sans-serif);
          }
          :host([data-theme="dark"]) {
            --oa-bg: var(--ph-bg, var(--color-background, #1c1714));
            --oa-surface: var(--ph-surface, var(--color-surface, #2a211c));
            --oa-text: var(--ph-ink, var(--color-text, #fff5e8));
            --oa-muted: var(--ph-muted, var(--color-muted, #dac0aa));
            --oa-border: var(--ph-border, var(--color-border, #6d5546));
            --oa-primary: var(--ph-accent, var(--color-primary, #ffb069));
          }
          *, *::before, *::after { box-sizing: border-box; }
          main { max-width: 78rem; margin-inline: auto; padding: clamp(12px, 3cqi, 36px); overflow-wrap: anywhere; }
          header {
            display: flex;
            align-items: end;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 12px 24px;
            border-block-start: 4px solid var(--color-primary, #ffb069);
            border-block-end: 1px solid var(--color-border, #6d5546);
            padding-block: 18px 16px;
          }
          h2 { margin: .15em 0; font: 700 clamp(2rem, 6cqi, 3.6rem)/1.03 var(--typography-title-font-family, Georgia, serif); }
          h3 { margin: 0; font-size: 1.25rem; }
          p { margin: .35em 0; color: var(--color-muted, #dac0aa); }
          .marker, time {
            font: .82rem var(--typography-label-font-family, ui-monospace, monospace);
            color: var(--color-muted, #dac0aa);
          }
          .marker { color: var(--color-primary, #ffb069); font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
          #status { margin-block: 12px 0; min-block-size: 1.5em; }
          .split {
            display: grid;
            align-items: start;
            gap: var(--spacing-lg, 24px);
            grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
            margin-block: var(--spacing-lg, 24px);
          }
          aside { background: var(--color-surface, #2a211c); padding: var(--spacing-md, 16px); border-radius: var(--radius-sm, 4px); }
          ul, ol { list-style: none; margin: 12px 0; padding: 0; }
          .receipts { display: grid; gap: var(--spacing-sm, 8px); }
          .receipts li {
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            align-items: center;
            gap: 8px 12px;
            padding: 12px;
            border-inline-start: 2px solid var(--color-border, #6d5546);
            border-radius: var(--radius-sm, 4px);
            background: var(--color-surface, #2a211c);
          }
          .receipt-heading, .filters, .routes { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; }
          .receipt-heading + time { display: block; margin-block-start: 5px; }
          .receipts .notice { border-inline-start-color: var(--color-notice, #ffcc9d); }
          .notice .state, .checks .notice { color: var(--color-notice, #ffcc9d); }
          .badge {
            border: 1px solid var(--color-border, #6d5546);
            border-radius: var(--radius-sm, 4px);
            padding: 2px 7px;
            color: var(--color-muted, #dac0aa);
            font-size: .875rem;
          }
          .checks li {
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            gap: 4px 8px;
            padding-block: 8px;
            border-block-start: 1px solid var(--color-border, #6d5546);
          }
          .filters { margin-block-start: 12px; }
          .incident-inbox { margin-block: var(--spacing-lg, 24px); padding: var(--spacing-md, 16px); background: var(--color-surface, #2a211c); border-radius: var(--radius-sm, 4px); }
          .incident-heading, .incident-pager { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
          .incident-heading { justify-content: space-between; }
          .incident-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--spacing-lg, 24px); }
          .incidents { display: grid; gap: var(--spacing-sm, 8px); }
          .incidents li { padding: 10px; border-inline-start: 2px solid var(--color-border, #6d5546); background: var(--color-background, #1c1714); }
          .incidents button { min-height: 44px; width: 100%; text-align: start; }
          .incident-meta { display: flex; gap: 8px; flex-wrap: wrap; color: var(--color-muted, #dac0aa); }
          .incident-detail { min-width: 0; padding: 12px; border: 1px solid var(--color-border, #6d5546); border-radius: var(--radius-sm, 4px); }
          .incident-detail h4 { margin: 0 0 8px; overflow-wrap: anywhere; }
          .incident-detail p { overflow-wrap: anywhere; }
          button, summary { font: inherit; min-height: var(--spacing-touch, 44px); cursor: pointer; }
          button {
            border: 1px solid var(--color-border, #6d5546);
            border-radius: var(--radius-sm, 4px);
            background: transparent;
            color: inherit;
            padding: .45em .8em;
          }
          .check { background: var(--color-primary, #ffb069); color: var(--color-on-primary, #2c1708); font-weight: 700; width: 100%; }
          .header-actions { display: flex; gap: 8px; flex-wrap: wrap; }
          #route-shortcut { display: none; }
          .filters button[aria-pressed="true"] { border-color: var(--color-primary, #ffb069); color: var(--color-primary, #ffb069); }
          button:disabled { opacity: .6; cursor: wait; }
          button:focus-visible, summary:focus-visible, .reviewed:focus-visible {
            outline: 2px solid var(--color-primary, #ffb069);
            outline-offset: 3px;
          }
          details { border-block-start: 1px solid var(--color-border, #6d5546); }
          summary { display: list-item; line-height: var(--spacing-touch, 44px); }
          @container (max-width: 650px) {
            .split { grid-template-columns: minmax(0, 1fr); }
            .incident-layout { grid-template-columns: minmax(0, 1fr); }
            #route-shortcut { display: inline-block; }
          }
          @container (max-width: 360px) {
            .receipts li { grid-template-columns: minmax(0, 1fr); }
            .receipts button { justify-self: start; }
          }
        </style>
        <main>
          <header>
            <div>
              <p class="marker">Operator Alerts</p>
              <h2>Dispatch Watch</h2>
            </div>
            <div class="header-actions">
              <button type="button" id="refresh">Refresh receipts</button>
              <button type="button" id="route-shortcut">Check routes</button>
            </div>
          </header>
          <p id="status" role="status">Reading alert status…</p>
          <section class="incident-inbox" aria-labelledby="incident-title">
            <div class="incident-heading">
              <div><h3 id="incident-title">Incident inbox</h3><p>Review incidents independently from delivery receipts.</p></div>
              <div class="filters" role="group" aria-label="Incident review state">
                <button type="button" id="unreviewed-incidents" aria-pressed="true">Unreviewed</button>
                <button type="button" id="archived-incidents" aria-pressed="false">Archived</button>
              </div>
            </div>
            <p id="incident-status" role="status">Reading incidents…</p>
            <div class="incident-layout">
              <div>
                <ol class="incidents" id="incidents" aria-label="Incidents"></ol>
                <nav class="incident-pager" aria-label="Incident pages">
                  <button type="button" id="incident-previous" disabled>Previous</button>
                  <button type="button" id="incident-next" disabled>Next</button>
                </nav>
              </div>
              <section class="incident-detail" aria-labelledby="incident-detail-title" aria-live="polite">
                <h4 id="incident-detail-title">Incident details</h4>
                <div id="incident-detail"><p>Select an incident to see its safe details.</p></div>
              </section>
            </div>
          </section>
          <div class="split">
            <section aria-labelledby="ledger-title">
              <h3 id="ledger-title">Recent receipts</h3>
              <p>Accepted means the channel accepted the submission. Recipient delivery is separate.</p>
              <div class="filters" role="group" aria-label="Filter alert receipts">
                <button type="button" id="all-receipts" aria-pressed="true">All receipts</button>
                <button type="button" id="needs-attention" aria-pressed="false">Needs attention</button>
              </div>
              <ol class="receipts" id="receipts" aria-label="Recent recorded receipts"></ol>
              <p id="ack-status" role="status" hidden></p>
            </section>
            <aside aria-labelledby="routes-title" tabindex="-1">
              <h3 id="routes-title">Configured routes</h3>
              <ul class="routes" id="routes" aria-label="Configured routes"></ul>
              <button class="check" type="button" id="check">Run dry check</button>
              <p id="check-status" role="status">A dry check reviews local settings without sending a notification.</p>
              <ul class="checks" id="checks" aria-label="Dry-run results" hidden></ul>
            </aside>
          </div>
          <details>
            <summary>Terminal operations</summary>
            <p>Use <code>total-recall alerts config</code> for routing settings and <code>total-recall alerts log</code> for private receipts.</p>
          </details>
        </main>`;
      this.element('refresh').addEventListener('click', () => this.refresh());
      this.element('check').addEventListener('click', () => this.refresh(true));
      this.element('route-shortcut').addEventListener('click', () => this.element('check').closest('aside').focus());
      this.element('all-receipts').addEventListener('click', () => this.selectFilter('all'));
      this.element('needs-attention').addEventListener('click', () => this.selectFilter('attention'));
      this.element('unreviewed-incidents').addEventListener('click', () => this.selectIncidentState('unreviewed'));
      this.element('archived-incidents').addEventListener('click', () => this.selectIncidentState('archived'));
      this.element('incident-previous').addEventListener('click', () => this.pageIncidents(-1));
      this.element('incident-next').addEventListener('click', () => this.pageIncidents(1));
    }
    if (!this.hasAttribute('data-theme')) {
      const dark = typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-color-scheme: dark)').matches;
      this._applyTheme(this._host?.surface?.theme?.() || (dark ? 'dark' : 'light'));
    }
    void this.initialize();
    this.timer = setInterval(() => {
      if (!this.ownerDocument.hidden && !this.shadowRoot.activeElement) void this.refresh(false, true);
    }, 60_000);
  }

  disconnectedCallback() {
    this._nativeEpoch++;
    if(this._unsubScope){this._unsubScope();this._unsubScope=null;}
    if (typeof this._unsubTheme === 'function') {
      try { this._unsubTheme(); } catch {}
      this._unsubTheme = null;
    }
    clearInterval(this.timer);
  }

  _nativeReady(scope=this._native?.scope) {
    // The alert store is intentionally global and not partitioned by accounts.
    // This client guard complements, but cannot replace, server-side admission.
    const view=scope?.view;
    return scope?.status==='ready'&&view?.node?.local===true&&view.account==='operator'&&view.workspace?.id==='global'&&!view.profile;
  }

  _nativeScopeChanged(scope) {
    this._nativeEpoch++;
    this._native={scope,summary:null,loading:false,dismissing:false,error:false,message:''};
    if(!this.shadowRoot)return;
    this._renderNative();
    if(this._nativeReady(scope))void this._readNative();
  }

  async _readNative(){
    const state=this._native,epoch=this._nativeEpoch;
    if(!this._nativeReady()||state.loading||state.dismissing)return;
    if(typeof this.host.alertsSummary!=='function'){state.error=true;this._renderNative();return;}
    state.loading=true;state.error=false;this._renderNative();
    try{
      const summary=await this.host.alertsSummary();
      if(epoch!==this._nativeEpoch)return;
      if(summary?.ok!==true||summary.schemaVersion!==1||summary.source!=='local-global-operator'||
        !['observed','partial','unobserved'].includes(summary.coverage)||
        ['unreviewed','reviewed','critical','high','info','unknown','displayUnread'].some(k=>!Number.isSafeInteger(summary[k])||summary[k]<0)||
        !Array.isArray(summary.visible)||summary.visible.length>6||summary.visible.length>summary.displayUnread||
        summary.visible.some(v=>typeof v.title!=='string'||v.title.length>120||!['critical','high','info'].includes(v.severity))||
        (summary.visible.length>0?!/^[a-f0-9]{64}$/.test(summary.snapshot||''):summary.snapshot!==null))throw Error('Invalid summary');
      state.summary=summary;
    }catch{
      if(epoch===this._nativeEpoch){state.summary=null;state.error=true;}
    }finally{
      if(epoch===this._nativeEpoch){state.loading=false;this._renderNative();}
    }
  }

  async _dismissNative(snapshot){
    const state=this._native,epoch=this._nativeEpoch;
    if(!this._nativeReady()||state.loading||state.dismissing||!snapshot||state.summary?.snapshot!==snapshot||typeof this.host.alertsDismissVisible!=='function')return;
    state.dismissing=true;state.message='';this._renderNative();
    try{
      const result=await this.host.alertsDismissVisible(snapshot);
      if(epoch!==this._nativeEpoch)return;
      if(result?.ok!==true||result.schemaVersion!==1||result.source!=='local-global-operator'||result.dismissedCount!==state.summary.visible.length)throw Error('Dismissal not confirmed');
      state.summary=null;state.message='Shown notifications dismissed.';
    }catch{
      if(epoch===this._nativeEpoch)state.message='Dismissal not confirmed. Refresh to try again.';
    }finally{
      if(epoch===this._nativeEpoch){state.dismissing=false;this._renderNative();if(!state.summary)void this._readNative();}
    }
  }

  _renderNative(){
    const state=this._native||{},ready=this._nativeReady(state.scope),s=ready?state.summary:null;
    const glyph=nativeEl('button',{type:'button',text:'↻',title:'Refresh alerts','aria-label':'Refresh alerts',disabled:!ready||state.loading||state.dismissing,onclick:()=>void this._readNative()});
    const header=nativeEl('header',{},nativeEl('h1',{text:'Alerts'}),glyph);
    const metric=(label,value)=>nativeEl('div',{className:'metric'},nativeEl('output',{text:value}),nativeEl('small',{text:label}));
    let content;
    if(!ready){
      content=nativeEl('section',{className:'panel'},nativeEl('p',{role:'status',text:state.scope?.status==='resolving'?'Connecting…':'Operator inbox unavailable in this selection.'}));
    }else if(!s){
      content=nativeEl('section',{className:'panel'},nativeEl('p',{role:state.error?'alert':'status',text:state.error?'Could not read alert summary.':state.loading?'Reading…':'No summary data.'}));
    }else{
      content=nativeEl('section',{className:'panel alert-summary'},
        nativeEl('div',{className:'count',text:s.coverage==='unobserved'?'—':s.displayUnread}),
        nativeEl('div',{className:'summary-body'},nativeEl('h2',{text:s.coverage==='unobserved'?'No recorded incidents':'Notifications'}),
          s.critical?nativeEl('p',{className:'critical',text:s.critical+' unreviewed critical'}):null,
          s.coverage==='partial'?nativeEl('p',{text:'Some records could not be counted.'}):null,
          state.loading?nativeEl('p',{role:'status',text:'Refreshing…'}):null
        ));
    }
    const details=s&&s.coverage!=='unobserved'?nativeEl('details',{className:'panel'},nativeEl('summary',{text:'Breakdown'}),
      nativeEl('div',{className:'metrics'},metric('Critical',s.critical),metric('High',s.high),metric('Info',s.info),metric('Reviewed',s.reviewed),s.unknown?metric('Unknown',s.unknown):null)):null;
    const canDismiss=ready&&s?.snapshot&&typeof this.host.alertsDismissVisible==='function'&&!state.loading&&!state.dismissing;
    const snapshot=s?.snapshot;
    const visible=s?.visible?.length?nativeEl('section',{className:'panel visible-alerts'},
      nativeEl('div',{className:'visible-header'},nativeEl('h2',{text:'Latest'}),nativeEl('button',{type:'button',text:'✓',title:'Dismiss shown notifications','aria-label':'Dismiss shown notifications',disabled:!canDismiss,onclick:()=>void this._dismissNative(snapshot)})),
      ...s.visible.map(v=>nativeEl('div',{className:'notice-row'},nativeEl('span',{className:'severity '+v.severity,text:v.severity}),nativeEl('span',{text:v.title}))),
      s.displayUnread>s.visible.length?nativeEl('p',{text:(s.displayUnread-s.visible.length)+' more unseen'}):null):null;
    // Swipe is explicit, bounded to this exact rendered snapshot; vertical scrolling remains natural.
    if(visible&&canDismiss){
      let gesture=null;
      visible.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&!e.target.closest('button'))gesture={id:e.pointerId,x:e.clientX,y:e.clientY};});
      visible.addEventListener('pointercancel',()=>{gesture=null;});
      visible.addEventListener('pointerup',e=>{const g=gesture;gesture=null;if(g?.id===e.pointerId&&e.clientX-g.x<-90&&Math.abs(e.clientY-g.y)<40){e.preventDefault();void this._dismissNative(snapshot);}});
    }
    this.shadowRoot.replaceChildren(nativeEl('style',{text:NATIVE_STYLE}),nativeEl('div',{className:'native'},header,content,visible,details,state.message?nativeEl('p',{role:'status',text:state.message}):null));
  }

  element(id) {
    return this.shadowRoot.getElementById(id);
  }

  async initialize() {
    const id = this.incidentId;
    if (typeof id === 'string') {
      const detail = this.element('incident-detail').closest('.incident-detail');
      detail.parentElement.prepend(detail);
      await this.openIncident(id, true);
    }
    await this.refresh();
  }

  setBusy(loading) {
    this.loading = loading;
    this.element('refresh').disabled = loading;
    this.element('check').disabled = loading;
    for (const button of this.element('receipts').querySelectorAll('button')) button.disabled = loading;
    for (const button of this.element('incidents').querySelectorAll('button')) button.disabled = loading;
    this.element('unreviewed-incidents').disabled = loading;
    this.element('archived-incidents').disabled = loading;
    this.element('incident-previous').disabled = loading || this.incidentHistory[this.incidentState].length < 2;
    this.element('incident-next').disabled = loading || !this.incidentPages[this.incidentState]?.nextCursor;
    const review = this.element('incident-detail').querySelector('button');
    if (review) review.disabled = loading;
  }

  async refresh(check = false, automatic = false) {
    if (this.loading) return;
    this.setBusy(true);
    const status = this.element('status');
    const checkStatus = this.element('check-status');
    if (check) checkStatus.textContent = 'Checking local route settings…';
    else if (!automatic) status.textContent = 'Reading alert status…';

    try {
      const args = check ? ['--check', '--watch', '--json'] : ['--watch', '--json'];
      const data = fromHost(await this.host.run('status', args));
      if (data?.ok !== true || !Array.isArray(data.configuredChannels) || !Array.isArray(data.recentReceipts) ||
          (check && !Array.isArray(data.channelChecks))) throw new Error('Invalid alerts status');
      this.showStatus(data);
      status.replaceChildren('Receipts refreshed ', timestamp(Date.now()), '.');
      if (check) this.showChecks(data.channelChecks);
    } catch {
      if (check) {
        checkStatus.textContent = 'Could not complete the dry check.';
        this.element('checks').hidden = true;
      } else status.textContent = this.snapshot ? 'Could not refresh. Showing the previous snapshot.' : 'Could not read alert status.';
    } finally {
      await this.loadIncidentPage(this.incidentState, this.incidentCursors[this.incidentState], true);
      this.setBusy(false);
    }
  }

  async loadIncidentPage(state, cursor = null, quiet = false) {
    const status = this.element('incident-status');
    if (!quiet) status.textContent = 'Reading incidents…';
    try {
      const args = ['--state', state, '--limit', '20', '--json'];
      if (cursor) args.push('--cursor', cursor);
      const data = fromHost(await this.host.run('incidents', args));
      if (data?.ok !== true || data.state !== state || !Array.isArray(data.incidents) ||
          !(data.nextCursor === null || typeof data.nextCursor === 'string')) throw new Error('Invalid incident list');
      this.incidentCursors[state] = cursor;
      this.incidentPages[state] = data;
      this.showIncidents(data, state);
      if (data.incidents.length) status.replaceChildren('Incidents refreshed ', timestamp(Date.now()), '.');
      else status.textContent = state === 'unreviewed' ? 'No unreviewed incidents.' : 'No archived incidents.';
      return true;
    } catch {
      if (!quiet || !this.incidentPages[state]) status.textContent = this.incidentPages[state]
        ? 'Could not refresh incidents. Showing the previous page.' : 'Could not read incidents.';
      if (this.incidentPages[state]) this.showIncidents(this.incidentPages[state], state);
      return false;
    }
  }

  showIncidents(data, state) {
    if (state !== this.incidentState) return;
    const list = this.element('incidents');
    const focused = this.shadowRoot.activeElement?.dataset.incident;
    // Group repeated incidents with the same source and title so noisy conditions stay compact.
    const groups = [];
    const seen = new Map();
    for (const row of data.incidents) {
      const key = `${row.source || 'Operator alert'}::${String(row.title || '').trim().toLowerCase()}`;
      const existing = seen.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        const entry = { row, count: 1 };
        seen.set(key, entry);
        groups.push(entry);
      }
    }
    const items = groups.map(({ row, count }) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.incident = row.id;
      button.textContent = count > 1 ? `${row.title} (×${count})` : row.title;
      button.disabled = this.loading;
      button.addEventListener('click', () => this.openIncident(row.id));
      const meta = document.createElement('div');
      meta.className = 'incident-meta';
      meta.append(timestamp(row.createdAt));
      const source = document.createElement('span');
      source.textContent = row.source || 'Operator alert';
      meta.append(source);
      if (count > 1) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = `${count} repeats`;
        meta.append(badge);
      }
      item.append(button, meta);
      return item;
    });
    if (!items.length) {
      const empty = document.createElement('li');
      empty.textContent = state === 'unreviewed' ? 'No unreviewed incidents' : 'No archived incidents';
      items.push(empty);
    }
    list.replaceChildren(...items);
    this.element('unreviewed-incidents').setAttribute('aria-pressed', String(state === 'unreviewed'));
    this.element('archived-incidents').setAttribute('aria-pressed', String(state === 'archived'));
    this.element('incident-previous').disabled = this.incidentHistory[state].length < 2 || this.loading;
    this.element('incident-next').disabled = !data.nextCursor || this.loading;
    if (focused) {
      const successor = Array.from(list.querySelectorAll('[data-incident]')).find(element => element.dataset.incident === focused);
      (successor || this.element('incident-next')).focus();
    }
  }

  async selectIncidentState(state) {
    if (this.loading || !['unreviewed', 'archived'].includes(state)) return;
    this.incidentState = state;
    this.element('unreviewed-incidents').setAttribute('aria-pressed', String(state === 'unreviewed'));
    this.element('archived-incidents').setAttribute('aria-pressed', String(state === 'archived'));
    this.setBusy(true);
    try { await this.loadIncidentPage(state, this.incidentCursors[state]); }
    finally { this.setBusy(false); }
  }

  async pageIncidents(direction) {
    if (this.loading) return;
    const state = this.incidentState;
    let cursor = this.incidentCursors[state];
    let nextHistory = this.incidentHistory[state].slice();
    if (direction > 0) {
      const next = this.incidentPages[state]?.nextCursor;
      if (!next) return;
      nextHistory.push(next);
      cursor = next;
    } else {
      if (nextHistory.length < 2) return;
      nextHistory.pop();
      cursor = nextHistory.at(-1);
    }
    this.setBusy(true);
    try {
      if (await this.loadIncidentPage(state, cursor)) this.incidentHistory[state] = nextHistory;
    }
    finally { this.setBusy(false); }
  }

  async openIncident(id, fromLink = false) {
    if (this.loading) return;
    const detail = this.element('incident-detail');
    this.selectedIncident = null;
    if (!incidentIdPattern.test(id)) {
      detail.textContent = 'This incident is unavailable.';
      return;
    }
    this.setBusy(true);
    detail.replaceChildren(document.createTextNode('Reading incident details…'));
    try {
      const data = fromHost(await this.host.run('incident', ['--id', id, '--json']));
      const row = data?.incident;
      if (data?.ok !== true || row?.id !== id || typeof row.title !== 'string' ||
          typeof row.createdAt !== 'string' || Object.hasOwn(row, 'message')) throw new Error('Invalid incident details');
      this.selectedIncident = row;
      if (fromLink) {
        this.incidentState = row.reviewedAt ? 'archived' : 'unreviewed';
        this.element('archived-incidents').setAttribute('aria-pressed', String(this.incidentState === 'archived'));
        this.element('unreviewed-incidents').setAttribute('aria-pressed', String(this.incidentState === 'unreviewed'));
      }
      this.showIncidentDetail();
    } catch {
      detail.textContent = 'This incident is unavailable.';
    } finally {
      this.setBusy(false);
    }
  }

  showIncidentDetail() {
    const row = this.selectedIncident;
    const detail = this.element('incident-detail');
    if (!row) { detail.replaceChildren(document.createTextNode('Select an incident to see its safe details.')); return; }
    const title = document.createElement('p');
    title.textContent = row.title;
    const meta = document.createElement('p');
    meta.textContent = [row.source || 'Operator alert', row.severity, timeFormat.format(new Date(row.createdAt))].join(' · ');
    const children = [title, meta];
    if (row.sourceUrl) {
      const link = document.createElement('a');
      link.href = row.sourceUrl;
      link.rel = 'noreferrer noopener';
      link.textContent = 'Open incident source';
      children.push(link);
    }
    if (row.reviewedAt) {
      const reviewed = document.createElement('p');
      reviewed.textContent = `Reviewed ${timeFormat.format(new Date(row.reviewedAt))}`;
      children.push(reviewed);
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Mark reviewed';
      button.addEventListener('click', () => this.reviewSelectedIncident());
      children.push(button);
    }
    detail.replaceChildren(...children);
  }

  async reviewSelectedIncident() {
    const row = this.selectedIncident;
    if (this.loading || !row || row.reviewedAt) return;
    this.setBusy(true);
    try {
      const data = fromHost(await this.host.run('review-incident', ['--id', row.id, '--json']));
      if (data?.ok !== true || data.incident?.id !== row.id || !Number.isFinite(Date.parse(data.incident.reviewedAt))) {
        throw new Error('Invalid incident review');
      }
      this.selectedIncident = data.incident;
      this.showIncidentDetail();
      await this.loadIncidentPage('unreviewed', this.incidentCursors.unreviewed, true);
      await this.loadIncidentPage('archived', this.incidentCursors.archived, true);
      this.element('incident-status').textContent = 'Incident marked reviewed.';
    } catch {
      this.element('incident-status').textContent = 'Could not mark the incident reviewed.';
    } finally {
      this.setBusy(false);
    }
  }

  showStatus(data) {
    if (JSON.stringify(data.configuredChannels) !== JSON.stringify(this.snapshot?.configuredChannels)) {
      const routes = data.configuredChannels.map(channel => {
        const item = document.createElement('li');
        item.className = 'badge';
        item.textContent = channelName(channel);
        return item;
      });
      if (!routes.length) {
        const item = document.createElement('li');
        item.textContent = 'No configured routes';
        routes.push(item);
      }
      this.element('routes').replaceChildren(...routes);
      this.element('checks').hidden = true;
      this.element('check-status').textContent = 'A dry check reviews local settings without sending a notification.';
    }
    const receiptsChanged = JSON.stringify(data.recentReceipts) !== JSON.stringify(this.snapshot?.recentReceipts);
    this.snapshot = data;
    if (receiptsChanged) this.showReceipts();
  }

  showChecks(checks) {
    const list = this.element('checks');
    list.replaceChildren(...checks.map(row => {
      const item = document.createElement('li');
      const channel = document.createElement('strong');
      channel.textContent = channelName(row.channel);
      const result = document.createElement('span');
      result.textContent = stateName(row.status);
      if (row.status !== 'dry-run') item.className = 'notice';
      item.append(channel, result);
      return item;
    }));
    list.hidden = !checks.length;
    this.element('check-status').replaceChildren(...(checks.length
      ? ['Checked ', timestamp(Date.now()), '.']
      : ['No configured routes to check.']));
  }

  selectFilter(filter) {
    this.filter = filter;
    this.element('all-receipts').setAttribute('aria-pressed', String(filter === 'all'));
    this.element('needs-attention').setAttribute('aria-pressed', String(filter === 'attention'));
    if (this.snapshot) this.showReceipts();
  }

  showReceipts() {
    const list = this.element('receipts');
    const focused = this.shadowRoot.activeElement?.dataset.receipt;
    const rows = this.snapshot.recentReceipts;
    const attention = rows.filter(row => needsAttention(row) && !row.acknowledgedAt);
    this.element('needs-attention').textContent = `Needs attention (${attention.length})`;
    const items = (this.filter === 'all' ? rows : attention).map(row => this.receiptItem(row));
    if (!items.length) {
      const empty = document.createElement('li');
      empty.textContent = this.filter === 'all' ? 'No recorded delivery receipts' : 'No recent receipts need attention';
      items.push(empty);
    }
    list.replaceChildren(...items);
    if (focused) {
      const successor = Array.from(list.querySelectorAll('[data-receipt]')).find(element => element.dataset.receipt === focused);
      (successor || this.element(this.filter === 'attention' ? 'needs-attention' : 'all-receipts')).focus();
    }
  }

  receiptItem(row) {
    const item = document.createElement('li');
    if (needsAttention(row) && !row.acknowledgedAt) item.className = 'notice';
    const evidence = document.createElement('div');
    const heading = document.createElement('div');
    heading.className = 'receipt-heading';
    const channel = document.createElement('strong');
    channel.textContent = channelName(row.channel);
    const outcome = document.createElement('span');
    outcome.className = 'badge state';
    outcome.textContent = row.outcome === 'unknown' ? 'Outcome unknown' : stateName(row.status);
    heading.append(channel, outcome);
    evidence.append(heading);
    if (row.at && Number.isFinite(Date.parse(row.at))) evidence.append(timestamp(row.at));
    item.append(evidence);
    if (row.acknowledgedAt) {
      const reviewed = document.createElement('span');
      reviewed.className = 'badge reviewed';
      reviewed.tabIndex = -1;
      reviewed.dataset.receipt = row.receipt;
      reviewed.textContent = 'Acknowledged';
      reviewed.title = `Acknowledged ${timeFormat.format(new Date(row.acknowledgedAt))}`;
      item.append(reviewed);
    } else if (row.receipt) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Acknowledge';
      button.dataset.receipt = row.receipt;
      button.disabled = this.loading;
      button.addEventListener('click', () => this.acknowledge(row));
      item.append(button);
    }
    return item;
  }

  async acknowledge(row) {
    if (this.loading) return;
    const restoreFocus = this.shadowRoot.activeElement?.dataset.receipt === row.receipt;
    this.setBusy(true);
    const status = this.element('ack-status');
    status.hidden = false;
    status.textContent = 'Recording acknowledgement…';
    try {
      const result = fromHost(await this.host.run('acknowledge', ['--receipt', row.receipt, '--json']));
      if (result?.ok !== true || result.receipt !== row.receipt || !Number.isFinite(Date.parse(result.acknowledgedAt))) {
        throw new Error('Invalid acknowledgement');
      }
      row.acknowledgedAt = result.acknowledgedAt;
      this.showReceipts();
      status.textContent = 'Receipt acknowledged.';
    } catch (error) {
      status.textContent = /insufficient token scope/i.test(error?.message)
        ? 'This device needs write access to acknowledge receipts.'
        : 'Could not acknowledge this receipt.';
    } finally {
      this.setBusy(false);
      if (restoreFocus && !this.shadowRoot.activeElement) {
        const successor = Array.from(this.element('receipts').querySelectorAll('[data-receipt]'))
          .find(element => element.dataset.receipt === row.receipt);
        (successor || this.element('needs-attention')).focus();
      }
    }
  }
}

if (!customElements.get('tr-operator-alerts-home')) {
  customElements.define('tr-operator-alerts-home', OperatorAlertsHome);
}
