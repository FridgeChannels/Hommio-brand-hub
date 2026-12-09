import { expect, it } from 'vitest';
import * as fs from 'node:fs';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { vi } from 'vitest';
import { handleAdminCampaignsApi } from '../../src/api/admin-campaigns.js';

const mock = vi.hoisted(() => ({ rpc: vi.fn(), write: vi.fn() }));
vi.mock('../../src/api/tenant-context.js', () => ({ getRequestCustomerId: async () => 824, assertRequestCanWriteConfig: mock.write }));
vi.mock('../../src/clients/supabase.client.js', () => ({ getSupabase: () => ({
  rpc: mock.rpc,
  from: () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      returns: vi.fn().mockResolvedValue({ data: [], error: null }) };
    return query;
  },
}) }));

async function request(path: string, body?: unknown) {
  mock.rpc.mockReset();
  mock.write.mockReset();
  mock.rpc.mockResolvedValue({ data: { groups: [], unique: 3 }, error: null });
  let status = 0;
  const url = new URL('http://localhost/api/admin/campaigns' + path + '?view=live&channel=amazon&customer_id=999');
  const req = Object.assign(Readable.from(body == null ? [] : [Buffer.from(JSON.stringify(body))]), { method: body == null ? 'GET' : 'POST', headers: {} });
  const res = { setHeader() {}, writeHead(code: number) { status = code; }, end() {} };
  await handleAdminCampaignsApi(req as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  return status;
}

const group = { id: '1e513ce1-51bf-4252-bf92-f8a66fbf8576', name: 'Morning households', type: 'custom', filters: [[{ filter: 'active_time', operator: 'is', values: ['Morning'] }]], exclusions: [] };

it('previews a group only in the authenticated brand and selected channel', async () => {
  expect(await request('/audience/preview', { groups: [group], customerId: 999 })).toBe(200);
  expect(mock.rpc).toHaveBeenCalledWith('hommio_audience_preview', { p_customer: 824, p_channel: 'amazon', p_groups: [group] });
  expect(mock.write).not.toHaveBeenCalled();
});

it('uses the audience publishing transaction and checks config permissions', async () => {
  const data = { priority: 3, audienceMode: 'groups', audienceGroups: [group] };
  expect(await request('', { action: 'publish', data })).toBe(200);
  expect(mock.write).toHaveBeenCalledOnce();
  expect(mock.rpc).toHaveBeenCalledWith('hommio_change_group_campaign', { p_customer: 824, p_channel: 'amazon', p_id: null, p_revision: null, p_action: 'publish', p_data: data });
});

it('ships a transactional migration for evidence, rules, frozen assignments and consumer delivery', () => {
  const file = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_hommio_audience_builder.sql'));
  expect(file).toBeDefined();
  const sql = fs.readFileSync('supabase/migrations/' + file, 'utf8');
  for (const name of ['hommio_audience_household', 'hommio_audience_evidence', 'hommio_saved_audience', 'hommio_audience_assignment', 'hommio_home']) expect(sql).toContain(name);
});
