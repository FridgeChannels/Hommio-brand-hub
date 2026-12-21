const eastern = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
export function easternInstant(value) {
  const match = typeof value === 'string' && /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d:\d\d)(\.\d{1,3})?(-0[45]:00)?$/.exec(value);
  if (!match) throw Error('Enter an Eastern date and time with seconds.');
  const [,date,time,fraction='',offset] = match;
  const candidates = (offset ? [offset] : ['-04:00','-05:00']).map(zone =>
    new Date(date+'T'+time+fraction+zone)).filter(d => Number.isFinite(+d) && eastern.format(d) === date+' '+time);
  if (candidates.length !== 1) throw Error('Check the Eastern time. For a repeated hour include -04:00 or -05:00.');
  return candidates[0].toISOString();
}
