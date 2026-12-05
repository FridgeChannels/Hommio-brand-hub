import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { resolveTokiSecret } from '../../src/integrations/toki-credentials.js';

const mocks = vi.hoisted(() => ({ vault: vi.fn(), rpc: vi.fn(), fetcher: vi.fn() }));
vi.mock('../../src/clients/vault.client.js', () => ({ vaultResolveSecret: mocks.vault }));
vi.mock('../../src/clients/supabase.client.js', () => ({ getSupabase: () => ({ rpc: mocks.rpc }) }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', mocks.fetcher);
});
afterEach(() => vi.unstubAllGlobals());

it('looks up only the legacy merchant key of the specified brand', async () => {
  for (const ref of ['HOMMIO_TOKI_KEY_20','HOMMIO_TOKI_OAUTH_20','HOMMIO_TOKI_GRANT_1','HOMMIO_TOKI_PENDING_1','unknown', '']) {
    await expect(resolveTokiSecret(1, ref)).rejects.toThrow();
  }
  expect(mocks.vault).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
  mocks.vault.mockResolvedValue('merchant-key');
  expect(await resolveTokiSecret(1,'HOMMIO_TOKI_KEY_1')).toBe('merchant-key');
});
it.each([[400,'invalid_grant',true],[401,'invalid_client',true],[429,'invalid_grant',false],[503,'server_error',false],[400,'temporarily_unavailable',false]])(
  'persists a reconnect requirement only for a definitive OAuth denial (%i, %s)', async (status, error, rejected) => {
    mocks.rpc.mockResolvedValueOnce({data:{refreshToken:'refresh',clientId:'client',clientSecret:'secret'}}).mockResolvedValue({data:true});
    mocks.fetcher.mockResolvedValue(Response.json({error, error_description:'private provider detail'}, {status}));
    await expect(resolveTokiSecret(1,'HOMMIO_TOKI_OAUTH_1')).rejects.toThrow();
    const owner = mocks.rpc.mock.calls[0][1].p_owner;
    const invalidations = mocks.rpc.mock.calls.filter(([name])=>name==='hommio_toki_reject_refresh');
    expect(invalidations).toEqual(rejected ? [['hommio_toki_reject_refresh',{p_customer:1,p_owner:owner}]] : []);
  }
);
