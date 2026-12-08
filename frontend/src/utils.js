export const hour = 3600000;
export const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const range = (start, end) => timeFormat.formatRange(start, end);
export const color = (index) => 'person-color-' + (index % 8);
export function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export async function request(path, { method = 'GET', data, token } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error('Could not connect. Check your connection and try again.');
  }
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
export function rememberEvent(event) {
  const recent = read('overlap:events', []);
  const list = Array.isArray(recent) ? recent : [];
  const { id, title, start, end, duration, has_image } = event;
  write(
    'overlap:events',
    [
      { id, title, start, end, duration, has_image },
      ...list.filter((item) => item.id !== id),
    ].slice(0, 30),
  );
}
export async function imageData(file) {
  if (!file) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2_000_000)
    throw new Error('Choose a JPG, PNG, or WebP image under 2 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}
