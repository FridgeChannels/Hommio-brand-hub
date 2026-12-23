(function () {
  'use strict';

  const zone = 'America/New_York';
  const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
  const dayMs = 86_400_000;
  const clocks = new Map();
  function clockFor(timeZone) {
    if (!clocks.has(timeZone)) clocks.set(timeZone, new Intl.DateTimeFormat('sv-SE', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }));
    return clocks.get(timeZone);
  }
  const calendar = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: 'short', day: 'numeric',
  });
  const timestamp = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });

  /** @param {string | number | Date | null | undefined} value */
  function localSecond(value, timeZone = zone) {
    if (value == null || value === '') return '';
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? clockFor(timeZone).format(date).replace(' ', 'T') : '';
  }

  /** @param {string | number | Date | null | undefined} value */
  function toInput(value) {
    return localSecond(value).slice(0, 16);
  }

  /** @param {string | number | Date | null | undefined} value */
  function day(value) {
    return typeof value === 'string' && dayPattern.test(value) ? value : localSecond(value).slice(0, 10);
  }

  /** @param {string} value @param {number} count */
  function addDays(value, count) {
    const date = new Date(Date.parse(value + 'T00:00:00Z') + dayMs * count);
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
  }

  /** @param {string} value @param {string | null} [previous] */
  function toInstant(value, previous = null, timeZone = zone) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) return '';
    if (previous && localSecond(previous, timeZone).slice(0, value.length) === value) return new Date(previous).toISOString();
    const local = value.length === 16 ? value + ':00' : value;
    const wall = Date.parse(local + 'Z');
    if (!Number.isFinite(wall)) return '';
    // Sample offsets on either side of the wall time to cover both sides of a DST transition.
    for (const probe of [wall - dayMs, wall + dayMs]) {
      const candidate = wall + probe - Date.parse(localSecond(probe, timeZone) + 'Z');
      if (localSecond(candidate, timeZone) === local) return new Date(candidate).toISOString();
    }
    return '';
  }

  /** @param {string} value */
  function startOfDay(value) {
    return toInstant(value + 'T00:00');
  }

  /** @param {string} value */
  function endOfDay(value) {
    const next = Date.parse(startOfDay(addDays(value, 1)));
    return Number.isFinite(next) ? new Date(next - 1).toISOString() : '';
  }

  /** @param {string | number | Date | null | undefined} value */
  function format(value) {
    if (typeof value === 'string' && dayPattern.test(value)) {
      const noon = Date.parse(value + 'T12:00:00Z');
      return Number.isFinite(noon) ? calendar.format(noon) : '';
    }
    return localSecond(value) ? timestamp.format(new Date(value)) : '';
  }

  /** @param {string | number | Date | null | undefined} value */
  function abbreviation(value) {
    if (value == null || value === '') return '';
    const date = new Date(typeof value === 'string' && dayPattern.test(value) ? startOfDay(value) : value);
    if (!Number.isFinite(date.getTime())) return '';
    return timestamp.formatToParts(date).find(part => part.type === 'timeZoneName')?.value ?? '';
  }

  /** @param {...(string | number | Date | null | undefined)} values */
  function abbreviations(...values) {
    return [...new Set(values.map(abbreviation).filter(Boolean))].join(' / ');
  }

  /** @param {string} value @param {string | null} [previous] */
  function inputAbbreviation(value, previous = null) {
    return abbreviation(toInstant(value, previous) || Date.now());
  }

  /** @param {string} value */
  function normalizeZone(value) {
    if (typeof value !== 'string' || (value !== 'UTC' && !value.includes('/'))) return '';
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
    } catch {
      return '';
    }
  }

  function deviceZone() {
    return normalizeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) || zone;
  }

  const commonZones = ['America/New_York','America/Chicago','America/Denver','America/Los_Angeles',
    'America/Phoenix','America/Anchorage','America/Adak','Pacific/Honolulu','America/Puerto_Rico',
    'Pacific/Pago_Pago','Pacific/Guam','UTC'];
  function availableZones() {
    const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return [...new Set([...commonZones.map(normalizeZone).filter(Boolean), deviceZone(), ...supported])];
  }

  let personalZone = typeof window === 'object' ? deviceZone() : zone;
  /** @param {string} value */
  function setDisplayZone(value) {
    const normalized = normalizeZone(value);
    if (!normalized) return false;
    personalZone = normalized;
    return true;
  }

  const displayZone = () => personalZone;
  const formatters = new Map([[zone, timestamp]]);

  /** @param {string | number | Date | null | undefined} value @param {string} requestedZone */
  function formatInZone(value, requestedZone) {
    if (value == null || value === '') return '';
    if (typeof value === 'string' && dayPattern.test(value)) return format(value);
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    if (!formatters.has(requestedZone)) {
      const selected = normalizeZone(requestedZone);
      if (!selected) return '';
      formatters.set(requestedZone, new Intl.DateTimeFormat('en-US', {
        timeZone:selected, year:'numeric', month:'short', day:'numeric',
        hour:'numeric', minute:'2-digit', timeZoneName:'short',
      }));
    }
    return formatters.get(requestedZone).format(date);
  }

  /** @param {string | number | Date | null | undefined} value */
  function formatDisplay(value) {
    return formatInZone(value, personalZone);
  }

  /** @param {string | number | Date | null | undefined} value */
  function displayDay(value) {
    if (typeof value === 'string' && dayPattern.test(value)) return value;
    return localSecond(value, personalZone).slice(0, 10);
  }

  /** @param {string | number | Date | null | undefined} value */
  function displayInput(value) {
    return localSecond(value, personalZone).slice(0, 16);
  }

  // A saved draft can have been entered in a different zone from today's preference.
  /** @param {string} value @param {string | null} [previous] @param {string} [savedZone] */
  function displayInstant(value, previous = null, savedZone = personalZone) {
    if (savedZone !== personalZone && !normalizeZone(savedZone)) return '';
    return toInstant(value, previous, savedZone);
  }

  /** @param {string | number | Date} value */
  function displayAbbreviation(value) {
    if (!formatDisplay(value)) return '';
    return formatters.get(personalZone).formatToParts(new Date(value))
      .find(part => part.type === 'timeZoneName')?.value ?? '';
  }

  const time = { zone, day, addDays, toInput, toInstant, startOfDay, endOfDay, format, abbreviation, abbreviations, inputAbbreviation,
    normalizeZone, deviceZone, availableZones, displayZone, setDisplayZone, formatInZone, formatDisplay, formatSchedule: formatDisplay,
    displayDay, displayInput, displayInstant, displayAbbreviation };
  if (typeof module === 'object' && module.exports) module.exports = time;
  else globalThis.WorkspaceTime = time;
}());
