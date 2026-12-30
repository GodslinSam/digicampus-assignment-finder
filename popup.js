import { assignmentPage, courseId } from './model.js';
import { deadlineDisplay, deadlineGroups, scanAge, shortClassName } from './presentation.js';

const ui = Object.fromEntries([
  'count', 'scan', 'actions', 'add', 'clear', 'status', 'class-filter', 'course', 'state',
  'state-title', 'state-detail', 'retry', 'sign-in', 'assignments', 'undo-panel', 'undo'
].map(id => [id, document.getElementById(id)]));
const keys = ['courses', 'running', 'status', 'scanMeta', 'pendingClear'];
let data = { running: true, status: 'Loading…' };
let undoTimer;

function textElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function assignmentCard(item, due) {
  const row = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'assignment';
  link.href = item.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.dataset.urgency = due.urgency;
  const className = textElement('span', 'class-name', shortClassName(item.className));
  className.title = item.className;
  const deadline = textElement('span', 'deadline', '');
  const absolute = textElement(due.datetime ? 'time' : 'span', 'absolute', due.date);
  if (due.datetime) absolute.dateTime = due.datetime;
  if (due.datetime && !item.due.dateOnly) absolute.title = 'India Standard Time';
  deadline.append(absolute, textElement('span', 'relative', due.relative));
  link.append(textElement('span', 'assignment-title', item.title), className, deadline);
  if (item.status && !/^submission pending$/i.test(item.status.trim())) {
    link.append(textElement('span', 'assignment-status', item.status));
  }
  row.append(link);
  return row;
}

function updateStatus() {
  const progress = data.status?.match(/^Scanning (?:class )?(\d+) of (\d+)/i);
  const meta = data.scanMeta;
  let text = 'Times in IST';
  if (data.running) text = progress ? `Scanning ${progress[1]} of ${progress[2]}…` : data.status || 'Starting scan…';
  else if (meta?.scannedAt && Number.isInteger(meta.count)) {
    text = `Scanned ${meta.count} ${meta.count === 1 ? 'class' : 'classes'} · ${scanAge(meta.scannedAt, Date.now())}`;
  }
  if (ui.status.textContent !== text) ui.status.textContent = text;
}

function updateUndo() {
  clearTimeout(undoTimer);
  const remaining = (data.pendingClear?.expiresAt ?? 0) - Date.now();
  ui['undo-panel'].hidden = remaining <= 0 || Boolean(data.running);
  if (remaining > 0) undoTimer = setTimeout(() => {
    const focused = document.activeElement === ui.undo;
    ui['undo-panel'].hidden = true;
    if (focused) ui.scan.focus();
  }, remaining);
}

function renderState(items) {
  const outcome = data.scanMeta?.outcome;
  let title = '';
  let detail = '';
  const retry = !data.running && ['error', 'partial'].includes(outcome);
  const loggedOut = !data.running && outcome === 'logout';
  if (retry) {
    title = outcome === 'partial' ? 'Scan incomplete' : 'Scan failed';
    detail = data.status || 'Try refreshing your assignments.';
  } else if (loggedOut) {
    title = 'Sign in to Digiicampus';
    detail = 'Sign in to your SNU Chennai account, then come back and refresh.';
  } else if (!items.length && !data.running) {
    if (outcome === 'success') {
      title = 'All caught up';
      detail = 'No assignments are waiting for submission.';
    } else if (outcome === 'cleared') {
      title = 'List cleared';
      detail = 'Refresh to get current assignments.';
    } else {
      title = 'No scan yet';
      detail = 'Refresh to find assignments from your ongoing classes.';
    }
  }
  ui.state.hidden = !title;
  ui.state.dataset.outcome = outcome || '';
  ui['state-title'].textContent = title;
  ui['state-detail'].textContent = detail;
  ui.retry.hidden = !retry;
  ui['sign-in'].hidden = !loggedOut;
}

function render() {
  const now = Date.now();
  const groups = Object.entries(data.courses || {}).map(([id, group]) => ({
    id, name: group.name, items: group.items.filter(item => item.pending && !item.complete)
  }));
  const classes = groups.filter(group => group.items.length > 0).sort((a, b) => a.name.localeCompare(b.name));
  const items = classes.flatMap(group => group.items.map(item => ({ ...item, classId: group.id, className: group.name })));
  const selected = ui.course.value;
  ui['class-filter'].hidden = classes.length < 2;
  ui.course.replaceChildren(new Option('All classes', ''));
  for (const group of classes) {
    const option = new Option(shortClassName(group.name), group.id);
    option.title = group.name;
    ui.course.add(option);
  }
  if (!ui['class-filter'].hidden && classes.some(group => group.id === selected)) ui.course.value = selected;

  ui.count.textContent = `· ${items.length}`;
  ui.count.setAttribute('aria-label', `${items.length} ${items.length === 1 ? 'assignment' : 'assignments'}`);
  ui.scan.disabled = ui.add.disabled = Boolean(data.running);
  ui.clear.disabled = Boolean(data.running) || !items.length;
  updateStatus();
  updateUndo();
  renderState(items);

  const grouped = new Map(deadlineGroups.map(group => [group, []]));
  const shown = items.filter(item => !ui.course.value || ui.course.value === item.classId);
  shown.sort((a, b) => (a.due?.stamp ?? Infinity) - (b.due?.stamp ?? Infinity) || a.title.localeCompare(b.title));
  for (const item of shown) {
    const due = deadlineDisplay(item.due, now);
    grouped.get(due.group).push(assignmentCard(item, due));
  }
  ui.assignments.replaceChildren();
  for (const [group, cards] of grouped) {
    if (!cards.length) continue;
    const section = document.createElement('section');
    section.className = 'group';
    const title = textElement('h2', '', group);
    const list = document.createElement('ul');
    list.append(...cards);
    section.append(title, list);
    ui.assignments.append(section);
  }
}

async function refresh() {
  data = await chrome.storage.session.get(keys);
  render();
}

async function start(mode) {
  ui.actions.open = false;
  data = { ...data, running: true, status: 'Starting scan…' };
  render();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const result = await chrome.runtime.sendMessage({ type: 'scan', mode, tabId: tab?.id });
    if (!result?.ok) await refresh();
  } catch {
    data = { ...data, running: false, scanMeta: { ...data.scanMeta, outcome: 'error' },
      status: 'Could not start the scan. Try again.' };
    render();
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && keys.some(key => Object.hasOwn(changes, key))) refresh().catch(() => {});
});
ui.scan.addEventListener('click', () => start('all'));
ui.add.addEventListener('click', () => start('current'));
ui.retry.addEventListener('click', () => start('all'));
ui.clear.addEventListener('click', async () => {
  ui.actions.open = false;
  await chrome.runtime.sendMessage({ type: 'clear' });
  await refresh();
  if (!ui['undo-panel'].hidden) ui.undo.focus();
});
ui.undo.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'undo-clear' });
  await refresh();
  ui.scan.focus();
});
ui.course.addEventListener('change', render);
document.addEventListener('click', event => {
  if (ui.actions.open && !ui.actions.contains(event.target)) ui.actions.open = false;
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !ui.actions.open) return;
  event.preventDefault();
  ui.actions.open = false;
  ui.actions.querySelector('summary').focus();
});

const live = await chrome.runtime.sendMessage({ type: 'state' }).catch(() => null);
data = await chrome.storage.session.get(keys);
if (data.running && !live?.running) {
  data = { ...data, running: false, scanMeta: { ...data.scanMeta, outcome: 'error' },
    status: 'The last scan was interrupted. Try again.' };
}
render();
setInterval(updateStatus, 30_000);

const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
const activeCourse = courseId(activeTab?.url);
if (!data.running && activeCourse && activeTab.url.startsWith(`${assignmentPage(activeCourse)}/`)) {
  await chrome.runtime.sendMessage({ type: 'read-open-deadline', tabId: activeTab.id }).catch(() => {});
}
