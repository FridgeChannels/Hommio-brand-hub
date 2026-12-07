import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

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
    providerText: (value: string) => value,
    mockTag: () => '',
    link: () => '',
    action: () => {},
    afterRender: () => {},
    resourceOps: null as Controls | null,
  };
  runInNewContext(source, { window: { Hub: hub }, document, URL });
  return hub.resourceOps!;
}

it('edits and reads back the saved points and cap for the current DTC survey', () => {
  const values = { 'ops-survey-points': '10', 'ops-survey-max-points': '10' };
  const form = editor('dtc', values);
  expect(form.surveyControls({ points: 10, maxPoints: 10 }).points)
    .toMatch(/id="ops-survey-points"[^>]*value="10"[\s\S]*id="ops-survey-max-points"[^>]*value="10"/);
  expect(form.surveyDraft()).toMatchObject({ points: 10, maxPoints: 10 });
  values['ops-survey-points'] = '';
  values['ops-survey-max-points'] = '';
  expect(form.surveyDraft()).toMatchObject({ points: null, maxPoints: null });
});

it('rejects unsafe point values and excludes reward fields on Amazon', () => {
  const form = editor('dtc');
  for (const points of [-1, 0.5, 2147483648]) {
    expect(form.validateSurvey({ points, dimensions: {} })).toMatch(/points/i);
  }
  expect(form.validateSurvey({ points: 10, maxPoints: 10, dimensions: {} })).toBe('');
  const amazon = editor('amazon', { 'ops-survey-points': '10', 'ops-survey-max-points': '10' });
  expect(amazon.surveyControls({ points: 10, maxPoints: 10 }).points).not.toContain('ops-survey-points');
  expect(amazon.surveyDraft()).toMatchObject({ points: null, maxPoints: null });
});
