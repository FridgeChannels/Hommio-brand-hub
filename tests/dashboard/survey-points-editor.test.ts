import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import workspaceTime from '../../src/lib/workspace-time.cjs';

const source = readFileSync('docs/design/brand-hub-v1.1/resource-operations.js', 'utf8');

function editor(channel: string, values: Record<string, string> = {}) {
  const document = {
    baseURI: 'https://brandhub.hommio.ai/brand-ui-assets/',
    getElementById: (id: string) => id in values ? { value: values[id] } : null,
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {},
  };
  type Controls = {
    surveyControls: (row: object) => { points: string };
    surveyDraft: () => { points?: number | null; maxPoints?: number | null; status?: string };
    validateSurvey: (row: object) => string;
  };
  const hub = {
    channel: () => channel,
    h: (value: unknown) => String(value ?? ''),
    easternScheduleField: (_label: string, control: string) => control,
    providerText: (value: string) => value,
    mockTag: () => '',
    link: () => '',
    action: () => {},
    afterRender: () => {},
    resourceOps: null as Controls | null,
  };
  runInNewContext(source, { window: { Hub: hub, WorkspaceTime: workspaceTime }, document, URL });
  return hub.resourceOps!;
}

it('shows editable DTC reward inputs and reads the current configured values or no reward', () => {
  const values = { 'ops-survey-points': '10', 'ops-survey-max-points': '10' };
  const form = editor('dtc', values);
  expect(form.surveyControls({ points: 10, maxPoints: 10 }).points)
    .toMatch(/10 points per submission.*10 points max per magnet/);
  expect(form.surveyControls({ points: 10, maxPoints: 10 }).points).toContain('id="ops-survey-points" type="number" value="10"');
  expect(form.surveyControls({ points: 0 }).points).toContain('No reward');
  expect(form.surveyDraft()).toMatchObject({points:10,maxPoints:10});
  expect(editor('dtc', {'ops-survey-points':'','ops-survey-max-points':''}).surveyDraft()).toMatchObject({points:null,maxPoints:null});
  expect(form.surveyControls({points:0}).points).toContain('id="ops-survey-points" type="number" value=""');
});

it('excludes rewards on Amazon', () => {
  const amazon = editor('amazon', { 'ops-survey-points': '10', 'ops-survey-max-points': '10' });
  expect(amazon.surveyControls({ points: 10, maxPoints: 10 }).points).not.toContain('ops-survey-points');
  expect(amazon.surveyDraft()).toMatchObject({ points: null, maxPoints: null });
});

it('round trips combined and coupon-only rewards without retaining hidden points',()=>{
  const values={'ops-survey-points':'10','ops-survey-max-points':'30','ops-survey-reward':'both','ops-survey-coupon':'coupon-1'};
  const form=editor('dtc',values);
  expect(form.surveyControls({points:10,rewardCouponId:'coupon-1'}).points).toContain('Points + Coupon');
  expect(form.surveyDraft()).toMatchObject({rewardCouponId:'coupon-1',points:10,maxPoints:30});
  values['ops-survey-reward']='coupon';
  expect(form.surveyDraft()).toMatchObject({rewardCouponId:'coupon-1',points:null,maxPoints:null});
  values['ops-survey-reward']='none';
  expect(form.surveyDraft()).toMatchObject({rewardCouponId:null,points:null,maxPoints:null});
});
