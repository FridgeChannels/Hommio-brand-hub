// Fixed routes only. Never proxy ordinary session cookies or the Supabase gateway key.
export async function forwardSimulation({origin,visit,req,res,area,input,send=fetch}) {
  const sn=visit.p_sn;
  const intent=area==='quikr/intent';
  if(!['me','connect','disconnect','earn-actions','quikr/intent'].includes(area) ||
     (intent && req.headers['x-quikr-intent']!=='1')) throw Object.assign(Error('Unsupported request'),{status:403});
  const headers=new Headers({'x-sim-visit':visit.p_token,'content-type':'application/json',origin});
  if(intent){
    headers.set('referer',origin+'/sim/app/p/'+sn+'/quikr');
    headers.set('x-quikr-intent','1');
  }else{
    const cookies=(req.headers.cookie||'').split(';').map(s=>s.trim())
      .filter(c=>/^hommio_sim_[0-9a-f]{64}=[a-zA-Z0-9_-]{1,64}$/.test(c));
    if(cookies.length)headers.set('cookie',cookies.join('; '));
    headers.set('x-sim-elapsed',req.headers['x-sim-elapsed']||'0');
  }
  const path=intent?'/api/consumer/quikr/intent':'/api/consumer/cards/'+sn+'/simulation/'+area;
  const post=intent||area==='disconnect';
  const upstream=await send(origin+path,{method:post?'POST':'GET',headers,
    body:post?JSON.stringify(intent?input:{}):undefined,redirect:'error',signal:AbortSignal.timeout(intent?7500:12000)});
  if(!upstream.ok)throw Object.assign(Error('Simulation feature unavailable'),{status:upstream.status});
  if(area==='connect'||area==='disconnect'){
    const cookies=upstream.headers.getSetCookie().filter(c=>/^hommio_(?:oauth_sim_[a-zA-Z0-9_-]{43}|sim_[0-9a-f]{64})=/.test(c));
    if(cookies.length)res.setHeader('Set-Cookie',cookies);
  }
  return upstream.json();
}
