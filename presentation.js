const day = 86_400_000;
const hour = day / 24;
const istOffset = 5.5 * hour;
const timezone = 'Asia/Kolkata';
const dateFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: timezone });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: timezone });

export const deadlineGroups = ['Overdue', 'Due today', 'Due tomorrow', 'This week', 'Later'];

export function deadlineDisplay(due, now) {
  if (!Number.isFinite(due?.stamp)) {
    return { group: 'Later', urgency: 'regular', relative: 'No deadline', date: 'Deadline unavailable' };
  }
  const delta = due.stamp - now;
  const today = Math.floor((now + istOffset) / day);
  const dueDay = Math.floor((due.stamp + istOffset) / day);
  const daysAway = dueDay - today;
  const daysToSunday = (7 - new Date(today * day).getUTCDay()) % 7;
  const group = delta < 0 ? 'Overdue' : daysAway === 0 ? 'Due today' : daysAway === 1 ? 'Due tomorrow' :
    daysAway <= daysToSunday ? 'This week' : 'Later';
  const urgency = delta < day ? 'urgent' : delta < 3 * day ? 'soon' : 'regular';
  const relative = delta < 0 ? 'Overdue' : delta < hour && !due.dateOnly ? 'Under 1 hour' :
    delta < day && !due.dateOnly ? `In ${Math.floor(delta / hour)} hr` :
    daysAway === 0 ? 'Today' : daysAway === 1 ? 'Tomorrow' : `In ${daysAway} days`;
  const date = dateFormat.format(due.stamp).replace(',', '');
  const time = timeFormat.format(due.stamp).toLowerCase().replace(/\s+/g, ' ');
  return {
    group, urgency, relative, date: due.dateOnly ? `${date} · time unavailable` : `${date}, ${time}`,
    datetime: due.dateOnly ? new Date(due.stamp + istOffset).toISOString().slice(0, 10) : new Date(due.stamp).toISOString()
  };
}

export function shortClassName(name) {
  const full = name.trim().replace(/\s+/g, ' ');
  const title = full.split(/\s+\[[^\]]+\]/, 1)[0];
  const format = full.match(/\b(Practical|Lecture|Tutorial)$/i)?.[1].toLowerCase();
  if (/\s*\+\s*Lab$/i.test(title)) {
    const suffix = format === 'lecture' ? 'Lecture' : format === 'tutorial' ? 'Tutorial' : 'Lab';
    return `${title.replace(/\s*\+\s*Lab$/i, '')} · ${suffix}`;
  }
  if (title !== full && format === 'tutorial') return `${title} · Tutorial`;
  return title;
}

export function scanAge(stamp, now) {
  const minutes = Math.max(0, Math.floor((now - stamp) / 60_000));
  if (minutes === 0) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : `${Math.floor(hours / 24)} d ago`;
}
