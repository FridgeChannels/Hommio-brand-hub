import { ServerResponse, type IncomingMessage } from 'node:http';
import { it, expect, vi } from 'vitest';
import { getCurrentCustomer } from '../../src/lib/auth/getCurrentCustomer.js';
import { serveStatic } from '../../src/api/serve-static.js';

vi.mock('../../src/lib/auth/getCurrentCustomer.js', () => ({ getCurrentCustomer: vi.fn() }));

it.each([
  [null,'dtc',401],
  ['asin_plus','dtc',403],
  ['both','amazon',403],
  ['both','dtc',200],
  ['both','',200],
] as const)('limits the guide to a DTC session (%s, %s)',async (product_line, channel, status)=>{
  vi.mocked(getCurrentCustomer).mockResolvedValue(product_line ?
    { customer: { product_line } } as Awaited<ReturnType<typeof getCurrentCustomer>> : null);
  const request={headers:{cookie:'hommio_channel='+channel},method:'GET'} as IncomingMessage;
  const res=new ServerResponse(request);
  const end=vi.spyOn(res,'end');
  expect(await serveStatic('/brand-ui-assets/help-guide.js',res,new URLSearchParams(),request)).toBe(true);
  expect(res.statusCode).toBe(status);
  expect(res.getHeader('Cache-Control')).toBe('private, no-store');
  expect(String(end.mock.calls[0]?.[0]).includes('Hommio Merchant Guide')).toBe(status===200);
});
