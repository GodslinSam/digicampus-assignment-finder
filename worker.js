import { assignmentPage, classroom, courseId, deadline, origin } from './model.js';
import { readClassroom, readPortal } from './portal.js';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let running = false;

async function read(tabId, action) {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: readPortal,
    args: [action ?? null]
  });
  return result?.result ?? {};
}

async function newScanTab(url, windowId) {
  return chrome.tabs.create({ url, windowId, active: false });
}

async function closeScanTab(tabId) {
  await chrome.tabs.remove(tabId).catch(() => {});
}

async function waitFor(tabId, isReady, duration = 18000, reader = read) {
  const end = Date.now() + duration;
  do {
    // Use the rendered portal state to determine readiness. A background
    // request can keep the browser tab marked as loading after the UI is ready.
    const data = await reader(tabId).catch(() => ({}));
    if (isReady(data) || data.login) return data;
    await delay(500);
  } while (Date.now() < end);
  return {};
}

async function withDeadline(item, id, windowId) {
  if (item.due && !item.due.dateOnly) return item;
  const listURL = assignmentPage(id);
  const direct = item.href.startsWith(`${listURL}/`);
  const tab = await newScanTab(direct ? item.href : listURL, windowId);
  try {
    if (!direct) {
      const target = { kind: 'open', title: item.title, dueRaw: item.dueRaw };
      const assignmentDetail = async () => {
        const tabState = await chrome.tabs.get(tab.id);
        return tabState.url?.startsWith(`${listURL}/`);
      };
      const page = await waitFor(tab.id, data => data.id === id && data.recognized && !data.incomplete);
      if (page.id !== id) return item;

      const open = async () => {
        if (await assignmentDetail()) return true;
        return (await read(tab.id, target)).opened;
      };
      if (!await open()) {
        const search = await read(tab.id, { kind: 'search', title: item.title });
        if (!search.searched) return item;
        const match = await waitFor(tab.id, data => data.opened, 10000, async () => ({ opened: await open() }));
        if (!match.opened) return item;
      }

      // A dispatched click alone does not establish that the SPA navigated.
      const route = async () => ({ detail: await assignmentDetail() });
      const navigated = await waitFor(tab.id, data => data.detail, 5500, route);
      if (!navigated.detail) {
        await open();
        const retry = await waitFor(tab.id, data => data.detail, 10000, route);
        if (!retry.detail) return item;
      }
    }
    const detail = await waitFor(tab.id, data => data.id === id && Boolean(data.dueRaw),
      18000, tabId => read(tabId, 'deadline'));
    const due = detail.dueRaw && deadline(detail.dueRaw);
    if (detail.id !== id || !due || due.dateOnly) return item;
    return { ...item, dueRaw: detail.dueRaw, due, href: detail.href };
  } finally {
    await closeScanTab(tab.id);
  }
}

async function addDeadlines(items, id, windowId) {
  const results = [];
  for (let offset = 0; offset < items.length; offset += 3) {
    results.push(...await Promise.all(items.slice(offset, offset + 3).map(item =>
      withDeadline(item, id, windowId).catch(() => item))));
  }
  return results;
}

async function scanCourse(id, windowId) {
  const tab = await newScanTab(assignmentPage(id), windowId);
  try {
    const ready = page => page.id === id && page.activeSection === 'ongoing' && page.recognized && !page.incomplete;
    let page = await waitFor(tab.id, ready);
    if (!ready(page)) return page.login ? { login: true, items: [], partial: true } : null;
    const { courseHeading, expected } = page;
    const items = new Map();
    const seenPages = new Set();
    const signature = data => JSON.stringify(data.items);
    let partial = false;
    while (ready(page)) {
      seenPages.add(signature(page));
      for (const item of page.items) {
        const key = item.href || JSON.stringify([item.title.toLowerCase(), item.dueRaw]);
        items.set(key, { ...item, due: deadline(item.dueRaw), href: item.href || assignmentPage(id) });
      }
      if (!page.next) break;
      if (seenPages.size >= 50 || !(await read(tab.id, 'next')).advanced) {
        partial = true;
        break;
      }
      page = await waitFor(tab.id, data => ready(data) && !seenPages.has(signature(data)), 6000);
    }
    partial ||= !ready(page) || (expected != null && items.size < expected);
    const entries = [...items.values()];
    return {
      items: await addDeadlines(entries.filter(item => item.pending && !item.complete), id, windowId),
      unknown: entries.filter(item => !item.pending && !item.complete).length,
      courseHeading,
      partial
    };
  } finally {
    await closeScanTab(tab.id);
  }
}

async function classroomAction(tabId, action = '', value = '') {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId }, func: readClassroom, args: [action, value]
  });
  return result?.result ?? {};
}

async function openTerm(tabId, term) {
  const initial = await waitFor(tabId, page => Boolean(page.term), 10500, classroomAction);
  if (!initial.term) return initial;
  if (initial.term !== term) {
    if (!(await classroomAction(tabId, 'term', term)).found) return {};
    await delay(700);
  }
  return waitFor(tabId, page => page.term === term && (page.cards?.length || page.empty), 10500, classroomAction);
}

async function classroomIndex(windowId, report) {
  const tab = await newScanTab(classroom, windowId);
  const cards = [];
  let missed = 0;
  try {
    const data = await openTerm(tab.id, 'On Going');
    if (data.login) return { classes: new Map(), missed: 0, login: true };
    if (data.term !== 'On Going') missed++;
    else cards.push(...(data.cards || []));
  } finally {
    await closeScanTab(tab.id);
  }

  const classes = new Map();
  for (let offset = 0; offset < cards.length; offset += 3) {
    await report(`Finding classes · ${offset} of ${cards.length} cards checked…`);
    const batch = cards.slice(offset, offset + 3);
    const results = await Promise.all(batch.map(async label => {
      const cardTab = await newScanTab(classroom, windowId);
      try {
        const data = await openTerm(cardTab.id, 'On Going');
        if (!data.cards?.includes(label) || !(await classroomAction(cardTab.id, 'class', label)).found) return '';
        const result = await waitFor(cardTab.id, data => Boolean(data.id), 8000,
          async id => ({ id: courseId((await chrome.tabs.get(id)).url) }));
        return result.id || '';
      } finally {
        await closeScanTab(cardTab.id);
      }
    }).map(result => result.catch(() => '')));
    results.forEach((id, index) => {
      if (id) classes.set(id, batch[index]);
      else missed++;
    });
  }
  return { classes, missed };
}

function scanResult(outcome, status, count) {
  const scanMeta = { outcome };
  if (Number.isInteger(count)) Object.assign(scanMeta, { count, scannedAt: Date.now() });
  return { status, scanMeta };
}

async function scan(mode, activeTabId) {
  const active = await chrome.tabs.get(activeTabId);
  const tabs = await chrome.tabs.query({ windowId: active.windowId, url: `${origin}/*` });
  if (!tabs.length) {
    return scanResult('logout', 'Open Digiicampus and sign in before scanning.');
  }
  const currentId = courseId(active.url);
  if (mode === 'current' && !currentId) {
    return scanResult('error', 'Open an ongoing class’s Assignments page, then choose Scan current class.');
  }

  const index = await classroomIndex(active.windowId, status => chrome.storage.session.set({ status }))
    .catch(() => ({ classes: new Map(), missed: 1 }));
  if (index.login) return scanResult('logout', 'Sign in to Digiicampus before scanning.');
  const known = index.classes;
  const missedDiscovery = index.missed;
  if (mode === 'all') {
    await chrome.storage.session.set({ courses: {} });
  } else {
    if (!known.has(currentId)) {
      return scanResult('error', 'This class could not be verified as ongoing in Classroom.');
    }
    for (const id of known.keys()) {
      if (id !== currentId) known.delete(id);
    }
  }
  const { courses = {} } = await chrome.storage.session.get('courses');
  if (!known.size) {
    return missedDiscovery ? scanResult('error', 'No ongoing classes could be read. Check the Classroom page and try again.') :
      scanResult('success', 'Scanned 0 ongoing classes.', 0);
  }

  let scanned = 0;
  let missed = 0;
  let unknown = 0;
  let missingTimes = 0;
  for (const [id, label] of known) {
    await chrome.storage.session.set({ status: `Scanning class ${scanned + missed + 1} of ${known.size}…` });
    const result = await scanCourse(id, active.windowId).catch(() => null);
    if (result?.login) return scanResult('logout', 'Your Digiicampus session ended during the scan.', scanned);
    unknown += result?.unknown || 0;
    missingTimes += result?.items.filter(item => item.due?.dateOnly).length || 0;
    if (result && !result.partial) {
      courses[id] = { name: label || result.courseHeading || courses[id]?.name || `Class ${id}`, items: result.items };
      scanned++;
    } else {
      missed++;
      if (result?.items.length) {
        const items = new Map((courses[id]?.items || []).map(item => [JSON.stringify([item.title, item.dueRaw, item.href]), item]));
        for (const item of result.items) items.set(JSON.stringify([item.title, item.dueRaw, item.href]), item);
        courses[id] = {
          name: label || result.courseHeading || courses[id]?.name || `Class ${id}`,
          items: [...items.values()]
        };
      }
    }
    await chrome.storage.session.set({ courses });
  }

  const skipped = unknown ? ` ${unknown} with unclear submission status omitted.` : '';
  const unavailable = missingTimes ? ` Exact times unavailable for ${missingTimes}.` : '';
  if (missed || missedDiscovery) {
    return scanResult(scanned ? 'partial' : 'error',
      `Read ${scanned} of ${known.size} identified ongoing classes. Some pages could not be fully read.${skipped}${unavailable}`, scanned);
  }
  if (unknown) return scanResult('partial', `${unknown} with unclear submission status omitted.${unavailable}`, scanned);
  return scanResult('success', `Scanned ${scanned} ongoing ${scanned === 1 ? 'class' : 'classes'}.${unavailable}`, scanned);
}

async function readOpenDeadline(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const id = courseId(tab.url);
  if (!id || !tab.url.startsWith(`${assignmentPage(id)}/`)) return;
  const { courses = {} } = await chrome.storage.session.get('courses');
  const group = courses[id];
  if (!group) return;
  const items = group.items.filter(item => !item.due || item.due.dateOnly);
  if (!items.length) return;
  const detail = await read(tabId, { kind: 'deadline', titles: items.map(item => item.title) });
  const due = detail.dueRaw && deadline(detail.dueRaw);
  if (!due || due.dateOnly || detail.id !== id) return;
  const matches = items.filter(item => item.href === detail.href || item.title === detail.title);
  if (matches.length !== 1) return;
  const item = matches[0];
  Object.assign(item, { href: detail.href, due, dueRaw: detail.dueRaw });
  await chrome.storage.session.set({ courses });
}

async function updateClearedList(type) {
  const storage = chrome.storage.session;
  const { courses, scanMeta, status, pendingClear } = await storage.get(['courses', 'scanMeta', 'status', 'pendingClear']);
  if (type === 'undo-clear') {
    if (!pendingClear || pendingClear.expiresAt <= Date.now()) return;
    await storage.set({ ...pendingClear.previous, pendingClear: null });
    return;
  }
  if (!courses || !Object.values(courses).some(group => group.items.length)) return;
  const expiresAt = Date.now() + 5000;
  await storage.set({ courses: {}, scanMeta: { ...scanMeta, outcome: 'cleared' }, status: '',
    pendingClear: { expiresAt, previous: { courses, scanMeta: scanMeta ?? null, status: status ?? '' } } });
  setTimeout(async () => {
    const current = (await storage.get('pendingClear')).pendingClear;
    if (current?.expiresAt === expiresAt) await storage.remove('pendingClear');
  }, 5000);
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.url !== chrome.runtime.getURL('popup.html')) return;
  if (message.type === 'state') {
    respond({ running });
    return;
  }
  if (message.type === 'read-open-deadline' && !running) {
    running = true;
    readOpenDeadline(message.tabId).catch(() => {}).finally(() => {
      running = false;
      respond({ ok: true });
    });
    return true;
  }
  if (['clear', 'undo-clear'].includes(message.type) && !running) {
    running = true;
    (async () => {
      let ok = false;
      try {
        await updateClearedList(message.type);
        ok = true;
      } finally {
        running = false;
        respond({ ok });
      }
    })().catch(() => {});
    return true;
  }
  if (message.type !== 'scan' || running || !['all', 'current'].includes(message.mode)) return;
  running = true;
  respond({ ok: true });
  (async () => {
    let result = scanResult('error', 'The scan stopped. Check that Digiicampus is open and try again.');
    try {
      await chrome.storage.session.set({ running: true, status: 'Finding your classes…', pendingClear: null });
      result = await scan(message.mode, message.tabId);
    } finally {
      try {
        await chrome.storage.session.set({ running: false, ...result });
      } finally {
        running = false;
      }
    }
  })().catch(() => {});
});
