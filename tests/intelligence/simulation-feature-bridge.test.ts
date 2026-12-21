import {it,expect,vi} from 'vitest'
import {simulationCard} from '../../deploy/simulation/card-flow.mjs'
import {forwardSimulation} from '../../deploy/simulation/feature-bridge.mjs'

const sn='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA', visit={p_sn:sn,p_token:'55ca05d1-df5e-44f8-905e-e63282c6f647'}
const origin='https://tapnext.hommio.ai'
const operations=['me','earn-actions','connect','disconnect','quikr/intent']
it('never inherits live cookies, headers or an arbitrary upstream even on an approved visit',async()=>{
 for(const area of operations){
  const intent=area==='quikr/intent'
  const send=vi.fn(async()=>Response.json({ok:true}))
  const res={setHeader:vi.fn()}
  const req={headers:{cookie:'hommio_session_live=secret; hommio_sim_'+ 'a'.repeat(64)+'=proof','x-quikr-intent':'1','x-sim-elapsed':'20'}}
  const invoke=()=>forwardSimulation({origin,visit,req,res,area,input:intent?{text:'I need a snack'}:{},send})
  const rpc=vi.fn(async()=>true)
  const method=intent||area==='disconnect'?'POST':'GET'
  const session={visit,rpc,read:vi.fn(),features:invoke}
  await expect(simulationCard(session,area,method,new URLSearchParams(),{},{})).resolves.toEqual({ok:true})
  const [url,opts]=send.mock.calls[0] as unknown as [string,RequestInit]
  expect(url).toBe(origin+(intent?'/api/consumer/quikr/intent':'/api/consumer/cards/'+sn+'/simulation/'+area))
  const headers=new Headers(opts.headers)
  expect(headers.get('x-sim-visit')).toBe(visit.p_token)
  expect(headers.get('cookie')||'').not.toContain('secret')
  if(intent){expect(headers.has('cookie')).toBe(false);expect(headers.get('referer')).toBe(origin+'/sim/app/p/'+sn+'/quikr')}
  else expect(headers.get('cookie')).toContain('proof')
  rpc.mockResolvedValue(false)
  await expect(simulationCard(session,area,method,new URLSearchParams(),{},{})).rejects.toMatchObject({status:403})
  expect(send).toHaveBeenCalledTimes(1)
 }
})
