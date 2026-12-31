/** Explicit owner-only fixed local/global HTTP surface; never use generic plugin-run. */
export function canUseAlertHome(auth,req){
  if(!(auth?.type==='dashboard_session'&&auth.local!==true&&auth.method!=='mesh'&&
    auth.profile_principal==='local:dashboard'&&Array.isArray(auth.scopes)&&auth.scopes.includes('*')&&
    typeof req?.cookies?.session==='string'&&req.cookies.session.length&&
    req.headers?.['sec-fetch-site']!=='cross-site'&&!req.headers?.authorization))return false;
  try{return new URL(req.headers.origin).origin===new URL(req.protocol+'://'+req.get('host')).origin;}
  catch{return false;}
}
export function parseAlertHomeBody(req,dismiss){
  const b=req.body;
  if(!req.is('application/json')||!b||typeof b!=='object'||Array.isArray(b)||Object.keys(req.query||{}).length)
    throw Error('Fixed local operation requires JSON');
  if(!dismiss){if(Object.keys(b).length)throw Error('Fixed local summary only');return null;}
  if(Object.keys(b).length!==1||typeof b.snapshot!=='string'||!/^[a-f0-9]{64}$/.test(b.snapshot))
    throw Error('Only a visible snapshot token is accepted');
  return b.snapshot;
}
export function createAlertHomeRouter({Router,requireAuth,inbox}={}){
  if(typeof Router!=='function'||typeof requireAuth!=='function'||typeof inbox?.summary!=='function'||typeof inbox?.dismissVisible!=='function')throw Error('Native alert owner binding required');
  const router=Router();
  for(const [route,dismiss] of [['/api/operator-alerts/home-summary',false],['/api/operator-alerts/home-dismiss-visible',true]]){
    router.post(route,(_req,res,next)=>{res.set('Cache-Control','private, no-store');res.set('X-Content-Type-Options','nosniff');next();},requireAuth,async(req,res)=>{
      if(!canUseAlertHome(req.auth,req))return res.status(403).json({ok:false,code:'owner-session-required'});
      let input;try{input=parseAlertHomeBody(req,dismiss);}catch{return res.status(400).json({ok:false,code:'fixed-local-scope-only'});}
      try{
        const result=dismiss?await inbox.dismissVisible(input):await inbox.summary();
        if(result?.ok!==true||result.schemaVersion!==1||result.source!=='local-global-operator')throw Error('Scope mismatch');
        return res.json(result);
      }catch(error){
        if(error?.code==='snapshot-expired'||error?.code==='snapshot-invalid')return res.status(409).json({ok:false,code:'snapshot-unavailable'});
        return res.status(503).json({ok:false,code:'alert-inbox-unavailable'});
      }
    });
  }
  return router;
}
