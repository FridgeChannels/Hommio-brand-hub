import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import time from '../../src/lib/workspace-time.cjs';
import { monthRange } from '../../src/services/dashboard-facts.service.js';

describe('Eastern workspace time', () => {
  it('renders the same instant in IANA personal zones without changing business boundaries', () => {
    const instant = '2026-07-01T13:00:00Z';
    const zones = [
      ['America/New_York', '9:00 AM EDT'], ['America/Chicago', '8:00 AM CDT'],
      ['America/Denver', '7:00 AM MDT'], ['America/Los_Angeles', '6:00 AM PDT'],
      ['America/Phoenix', '6:00 AM MST'], ['America/Anchorage', '5:00 AM AKDT'],
      ['Pacific/Honolulu', '3:00 AM HST'], ['America/Puerto_Rico', '9:00 AM AST'],
    ];
    for (const [zone, clock] of zones) {
      expect(time.normalizeZone(zone)).toBeTruthy();
      expect(time.formatInZone(instant, zone)).toContain(clock);
    }
    expect(time.normalizeZone('CST')).toBe('');
    expect(time.normalizeZone('America/Invalid')).toBe('');
    expect(time.formatInZone('2026-07-01', 'Pacific/Honolulu')).toBe('Jul 1, 2026');
    expect(time.formatInZone('2026-07-01T04:15:00Z', 'America/Los_Angeles')).toBe('Jun 30, 2026, 9:15 PM PDT');
    try {
      time.setDisplayZone('America/Los_Angeles');
      expect(time.formatDisplay(instant)).toContain('6:00 AM PDT');
      expect(time.formatSchedule(instant)).toBe('Jul 1, 2026, 6:00 AM PDT');
      expect(time.displayInstant('2026-03-08T02:30')).toBe('');
      expect(time.displayInstant('2026-11-01T01:30')).toBe('2026-11-01T08:30:00.000Z');
      expect(time.displayInstant('2026-11-01T01:30', '2026-11-01T09:30:32.523Z')).toBe('2026-11-01T09:30:32.523Z');
      expect(time.displayInput(instant)).toBe('2026-07-01T06:00');
      expect(time.displayDay('2026-07-01T04:15:00Z')).toBe('2026-06-30');
      expect(time.displayDay('2026-07-01')).toBe('2026-07-01');
      expect(time.displayDay('')).toBe('');
      time.setDisplayZone('Asia/Kolkata');
      expect(time.displayInput('2026-07-01T19:30:00Z')).toBe('2026-07-02T01:00');
      expect(time.displayInstant('2026-07-02T01:00')).toBe('2026-07-01T19:30:00.000Z');
      expect(time.displayInstant('2026-02-30T01:00')).toBe('');
      expect(time.displayInstant('2026-07-01T09:00',null,'America/New_York')).toBe('2026-07-01T13:00:00.000Z');
      expect(time.toInstant('2026-07-01T09:00')).toBe('2026-07-01T13:00:00.000Z');
      expect(monthRange(new Date('2026-11-01T01:00:00Z'))).toEqual({
        from:'2026-10-01T04:00:00.000Z',to:'2026-11-01T03:59:59.999Z',
      });
    } finally { time.setDisplayZone(time.zone); }
  });
  it('converts Eastern inputs and stored instants in winter and summer', () => {
    expect(time.toInput('2026-12-09T03:35:00Z')).toBe('2026-12-08T22:35');
    expect(time.toInstant('2026-12-08T22:35')).toBe('2026-12-09T03:35:00.000Z');
    expect(time.toInstant('2026-07-01T09:00')).toBe('2026-07-01T13:00:00.000Z');
    expect(time.day('2026-07-01')).toBe('2026-07-01');
    expect(time.format('2026-07-01')).toBe('Jul 1, 2026');
  });

  it('rejects skipped times, preserves saved times in the repeated hour and finds business-day boundaries', () => {
    expect(time.toInstant('2026-03-08T02:30')).toBe('');
    expect(time.toInstant('2026-11-01T01:30')).toBe('2026-11-01T05:30:00.000Z');
    expect(time.toInstant('2026-11-01T01:30', '2026-11-01T06:30:32Z')).toBe('2026-11-01T06:30:32.000Z');
    expect(time.toInstant('2026-03-08T00:00')).toBe('2026-03-08T05:00:00.000Z');
    expect(time.toInstant('2026-03-09T00:00')).toBe('2026-03-09T04:00:00.000Z');
  });

  it('names the Eastern offset for saved instants and edited schedules', () => {
    expect(time.abbreviation('2026-12-09T03:35:00Z')).toBe('EST');
    expect(time.abbreviation('2026-07-01T13:00:00Z')).toBe('EDT');
    expect(time.inputAbbreviation('2026-11-01T01:30', '2026-11-01T06:30:32Z')).toBe('EST');
    expect(time.inputAbbreviation('2026-11-01T01:30')).toBe('EDT');
    expect(time.abbreviations('2026-07-01T13:00:00Z', '2026-12-09T03:35:00Z')).toBe('EDT / EST');
  });

  it('uses local month boundaries in reporting', () => {
    expect(monthRange(new Date('2026-11-01T01:00:00Z'))).toEqual({
      from: '2026-10-01T04:00:00.000Z', to: '2026-11-01T03:59:59.999Z',
    });
    expect(monthRange(new Date('2026-11-10T00:00:00Z'))).toEqual({
      from: '2026-11-01T04:00:00.000Z', to: '2026-12-01T04:59:59.999Z',
    });
  });

  it('migrates the actual monthly points routines and keeps privileges', async () => {
    const db = new PGlite();
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role;
        create table hommio_sn_dimension(key text, source text);
        create table hommio_event(id int, customer_id bigint, channel text, name text, sn text, occurred_at timestamptz, properties jsonb);
        insert into hommio_event values (1,1,'dtc','open_card','SN','2027-01-01T04:30:00Z','{}'),
          (2,1,'dtc','open_card','SN','2027-01-01T06:30:00Z','{}'), (3,1,'dtc','open_card','SN','2027-01-02T03:00:00Z','{}'),
          (4,1,'dtc','open_card','SN','2027-01-02T08:00:00Z','{}');`);
      const file = (name: string) => readFileSync(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8');
      const previous = file('20261207163000_hommio_earn_actions.sql');
      await db.exec(previous.slice(0, previous.indexOf('-- Attribute only')));
      const read = async () => (await db.query(`select hommio_monthly_open_progress(1,'SN',null,'2027-01-03T00:00:00Z') progress,
        hommio_monthly_open_unit('2027-01-01T04:30:00Z') unit,
        has_function_privilege('anon','hommio_monthly_open_unit(timestamptz)','execute') allowed`)).rows[0];
      expect(await read()).toEqual({ progress: 2, unit: 'days', allowed: false });
      await db.exec(file('20261209040000_hommio_eastern_workspace_time.sql'));
      expect(await read()).toEqual({ progress: 2, unit: 'opens', allowed: false });
      await db.exec("delete from hommio_event where id = 4");
      expect(await read()).toEqual({ progress: 1, unit: 'opens', allowed: false });
    } finally {
      await db.close();
    }
  });
});

it('keeps personal timestamps and dates on the shared formatter throughout Brand Hub', () => {
  const ui=(file: string)=>readFileSync('docs/design/brand-hub-v1.1/'+file+'.js','utf8');
  const pages=['order-record','recipe-editor','community','community-amazon','resources','magnets',
    'intelligence-profile','card-evidence','card-groups','list-product-demand','coupon-parity','amazon-resources',
    'points','banner-ai','insights','resource-operations','hub'];
  for (const name of pages) {
    expect.soft(ui(name).match(/.{0,24}(?:Eastern Time|Eastern calendar|brand time zone|Brand operating time zone|America\/New_York|timeZone:\s*window\.WorkspaceTime\.zone|new Date\([^)]+\)\.toLocaleString\(\)|ISO date and time with time zone).{0,24}/gi), name).toBeNull();
  }
  for(const name of ['resources','magnets','community','community-amazon','coupon-parity','points']){
    expect.soft(ui(name).includes('.displayDay('),name).toBe(true);
  }
});
