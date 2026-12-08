export function makeCalendar(event) {
  const escape = value => value.replaceAll('\\', '\\\\').replace(/\r\n|\r|\n/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
  const stamp = value => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const fold = line => {
    const parts = []; let current = ''; let size = 0; let limit = 75;
    for (const char of line) {
      const bytes = Buffer.byteLength(char);
      if (size + bytes > limit) { parts.push(current); current = ''; size = 0; limit = 74; }
      current += char; size += bytes;
    }
    parts.push(current);
    return parts.join('\r\n ');
  };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Overlap//Event//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:${event.id}@overlap`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(event.final_start)}`,
    `DTEND:${stamp(event.final_end)}`, `SUMMARY:${escape(event.title)}`,
    ...(event.location ? [`LOCATION:${escape(event.location)}`] : []),
    `DESCRIPTION:${escape(event.note || 'Made time together with Overlap.')}`,
    'END:VEVENT', 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
