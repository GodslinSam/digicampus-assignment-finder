export const origin = 'https://snuc.digiicampus.com';
export const classroom = `${origin}/classroom`;

export function courseId(address) {
  try {
    const url = new URL(address);
    if (url.origin === origin) {
      return url.hash.match(/^#\/?classroom\/(\d+)(?=[/?]|$)/i)?.[1] ?? '';
    }
  } catch {
    return '';
  }
  return '';
}

export function assignmentPage(id) {
  return `${origin}/V2/#/classroom/${id}/student/assignment`;
}

const months = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const indiaOffset = 330 * 60 * 1000;

export function deadline(text) {
  const value = text.trim().replace(/\s+/g, ' ');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    const stamp = Date.parse(value);
    if (Number.isFinite(stamp)) return { stamp, dateOnly: false };
  }
  const iso = value.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})(?=\b|T)/);
  const numeric = value.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b/);
  const dayFirst = value.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})[,\s-]+(\d{4})\b/i);
  const monthFirst = value.match(/\b([a-z]{3,9})[\s-]+(\d{1,2})(?:st|nd|rd|th)?[,\s-]+(\d{4})\b/i);
  let year, month, day;
  if (iso) [, year, month, day] = iso.map(Number);
  else if (numeric) [, day, month, year] = numeric.map(Number);
  else if (dayFirst || monthFirst) {
    const [, first, second, yearText] = dayFirst || monthFirst;
    year = Number(yearText);
    day = Number(dayFirst ? first : second);
    month = months.indexOf((dayFirst ? second : first).slice(0, 3).toLowerCase()) + 1;
  } else return null;

  const midnight = new Date(Date.UTC(year, month - 1, day));
  if (midnight.getUTCFullYear() !== year || midnight.getUTCMonth() !== month - 1 || midnight.getUTCDate() !== day) return null;
  const time = value.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  let hours = 23, minutes = 59, seconds = 59;
  if (time) {
    hours = Number(time[1]);
    minutes = Number(time[2]);
    seconds = Number(time[3] || 0);
    if (hours > 23 || minutes > 59 || seconds > 59) return null;
    if (time[4]) {
      if (hours < 1 || hours > 12) return null;
      hours = hours % 12 + (time[4].toLowerCase() === 'pm' ? 12 : 0);
    }
  }
  return { stamp: midnight.getTime() - indiaOffset + (hours * 3600 + minutes * 60 + seconds) * 1000, dateOnly: !time };
}

export function assignmentState(item, now) {
  if (item.complete) return 'complete';
  if (!item.due) return 'undated';
  return item.due.stamp < now ? 'overdue' : 'upcoming';
}
