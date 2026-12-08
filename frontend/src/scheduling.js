export function localInput(time) {
  const date = new Date(time);
  return new Date(time - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function localTime(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) && localInput(time) === value ? time : NaN;
}

export const ordered = (windows) => [...windows].sort((a, b) => a[0] - b[0]);

export function merge(windows) {
  const merged = [];
  for (const [start, end] of ordered(windows)) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(end, previous[1]);
    else merged.push([start, end]);
  }
  return merged;
}

export function overlappingWindows(guests) {
  const changes = [];
  for (const guest of guests) {
    for (const [start, end] of merge(guest.windows)) {
      changes.push({ time: start, guest, available: true }, { time: end, guest, available: false });
    }
  }
  changes.sort((a, b) => a.time - b.time);
  const available = new Set();
  const matches = [];
  let previous;
  for (const { time, guest, available: joins } of changes) {
    if (time > previous && available.size) {
      matches.push({ start: previous, end: time, people: [...available] });
    }
    if (joins) available.add(guest);
    else available.delete(guest);
    previous = time;
  }
  return matches;
}
