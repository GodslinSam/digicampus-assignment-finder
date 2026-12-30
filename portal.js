// This function runs in the campus tab's isolated extension world.
export function readPortal(action) {
  if (location.origin !== 'https://snuc.digiicampus.com') return {};
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const visible = element => Boolean(element?.getClientRects().length) && !element.closest('[hidden], [aria-hidden="true"]');
  const content = document.querySelector('main, [role="main"]') || document;
  const route = location.hash.match(/^#\/?classroom\/(\d+)\/student\/assignment\/?(?:\?.*)?$/i);
  if (action === 'deadline' || action?.kind === 'deadline') {
    const detail = location.hash.match(/^#\/?classroom\/(\d+)\/student\/assignment\/\d+\/?(?:\?.*)?$/i);
    if (!detail) return {};
    const labels = [...content.querySelectorAll('span, dt, label')].filter(node =>
      visible(node) && /^(?:due date|submission deadline)\s*:?$/i.test(clean(node.textContent)));
    const deadlines = labels.map(label => {
      const sibling = label.nextElementSibling;
      return clean(sibling?.querySelector?.('time[datetime]')?.getAttribute('datetime') ||
        sibling?.getAttribute?.('datetime') || sibling?.textContent);
    });
    const dueRaw = deadlines.find(value => /\d{1,2}:\d{2}/.test(value));
    const matches = new Set();
    if (action.titles?.length) {
      const titles = new Set(action.titles);
      for (const node of content.querySelectorAll('h1, h2, h3, h4, [role="heading"], span, div')) {
        if (node.children.length && !node.matches('h1, h2, h3, h4, [role="heading"]')) continue;
        const text = clean(node.textContent);
        if (titles.has(text) && visible(node)) matches.add(text);
      }
    }
    return { id: detail[1], dueRaw, href: location.href, title: matches.size === 1 ? [...matches][0] : undefined };
  }
  if (action?.kind === 'search' && route) {
    const input = [...content.querySelectorAll('input')].find(node =>
      visible(node) && clean(node.getAttribute('placeholder')) === 'Search by assignment name');
    if (!input) return {};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, action.title);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return { searched: true };
  }

  const linkURL = value => {
    try {
      const url = new URL(value, location.href);
      if (url.origin === location.origin) return url;
    } catch {
      return null;
    }
    return null;
  };

  const knownClasses = {};
  for (const node of content.querySelectorAll('a[href], [routerlink], [data-class-id]')) {
    if (!visible(node)) continue;
    const rawLink = node.getAttribute('href') || node.getAttribute('routerlink');
    const path = rawLink ? linkURL(rawLink)?.hash || rawLink : '';
    const id = path.match(/^#?\/?classroom\/(\d+)(?=[/?]|$)/i)?.[1] || node.dataset.classId;
    if (/^\d+$/.test(id ?? '')) {
      const label = clean(node.querySelector('h2, h3, h4, [class*="course-name"], [class*="class-name"]')?.textContent ||
        node.getAttribute('aria-label') || node.textContent);
      knownClasses[id] ||= label && label.length <= 110 && !/^(assignments?|classroom)$/i.test(label) ? label : '';
    }
  }

  if (!route) return { knownClasses, login: Boolean(document.querySelector('input[type="password"]')) };
  const id = route[1];
  const sectionTabs = [...content.querySelectorAll('[role="tab"]')].filter(visible)
    .map(node => ({ node, match: clean(node.textContent).match(/^(Ongoing|Closed)\s*(\d+)?$/i) }))
    .filter(tab => tab.match);
  const selected = sectionTabs.find(tab => tab.node.getAttribute('aria-selected') === 'true');
  const activeSection = selected?.match[1].toLowerCase();
  const expected = selected?.match[2] === undefined ? null : Number(selected.match[2]);
  const courseHeading = [...content.querySelectorAll('[data-course-name], [class*="course-name"], [class*="class-name"], main nav li, h1, h2')]
    .filter(visible)
    .map(node => clean(node.getAttribute('data-course-name') || node.textContent))
    .find(label => label && label.length <= 110 && !/^(assignments?|classroom|digii?campus|my classes|home)$/i.test(label));

  const deadlineLabel = /^(?:(?:assignment|submission)\s+)?(?:due(?:\s+(?:date|on|by)(?:\s+(?:and|&)\s+time)?)?|deadline|end\s+date(?:\s+(?:and|&)\s+time)?|last\s+date(?:\s+for\s+submission)?|submission\s+(?:date|ends?))\b\s*[:\-]?\s*/i;
  const headerText = /^(?:assignments?(?: name| title)?|title|name)$/i;
  const completeText = /^(?:submitted(?:\s+(?:late|on time|successfully))?|submission (?:completed|received|submitted)|graded|evaluated|completed|turned in)$/i;
  const pendingText = /^(?:not (?:yet )?submitted|unsubmitted|pending(?: submission)?|submission pending|yet to submit|awaiting (?:your )?submission|not started|not attempted|overdue|missing|draft|assigned)$/i;
  const urlFor = node => {
    const url = linkURL(node?.getAttribute('href'));
    if (url?.hash.match(new RegExp(`^#/?classroom/${id}/student/assignment(?:s)?/(?!create(?:/|$)|new(?:/|$))[^?#/]+`, 'i'))) {
      return url.href;
    }
    return '';
  };

  function item(scope, title, dueRaw, status, sourceLink) {
    if (!title || headerText.test(title) || /^(view|details|view assignment|submit|download)$/i.test(title) || title.length > 250) return null;
    const submit = [...scope.querySelectorAll('button, a, [role="button"]')].some(node =>
      visible(node) && !node.disabled && !node.closest('[disabled], [aria-disabled="true"]') &&
      /^(?:submit assignment|submit|add submission|start assignment|start submission)$/i.test(clean(node.textContent)));
    return {
      title,
      dueRaw,
      status,
      complete: completeText.test(status),
      pending: pendingText.test(status) || submit,
      href: sourceLink || [...scope.querySelectorAll('a[href]')].map(urlFor).find(Boolean) || ''
    };
  }

  const items = [];
  const used = new Set();
  for (const table of content.querySelectorAll('table, [role="table"], [role="grid"]')) {
    if (!visible(table)) continue;
    const headings = [...table.querySelectorAll('thead th, [role="columnheader"], tr:first-child > th')].map(node => clean(node.textContent));
    const titleIndex = headings.findIndex(heading => headerText.test(heading));
    const dueIndex = headings.findIndex(heading => {
      const match = heading.match(deadlineLabel);
      return match && match[0] === heading;
    });
    const statusIndex = headings.findIndex(heading => /^(?:submission\s+)?status$/i.test(heading));
    if (titleIndex < 0 || (dueIndex < 0 && statusIndex < 0 && !headings.some(heading => /assignment/i.test(heading)))) continue;
    const rows = [...table.querySelectorAll('tbody tr, [role="row"], tr')].filter(visible);
    for (const row of rows) {
      const cells = [...row.querySelectorAll(':scope > td, :scope > [role="cell"], :scope > [role="gridcell"]')];
      const title = clean(cells[titleIndex]?.textContent);
      const dueCell = cells[dueIndex];
      const dueRaw = clean(dueCell?.querySelector('time[datetime]')?.getAttribute('datetime') || dueCell?.textContent);
      const status = clean(cells[statusIndex]?.textContent);
      const assignment = item(row, title, dueRaw, status);
      if (assignment && !/^(?:no assignments?(?: found| available| yet)?|no data(?: available)?)\.?$/i.test(title) && cells.length >= headings.length) {
        items.push(assignment);
        used.add(row);
      }
    }
  }

  const candidates = new Set();
  const matchedCards = [];
  for (const node of content.querySelectorAll('[data-assignment-id], [class*="assignment-card"], [class*="assignment-item"], [class*="assignment-row"], nz-card, mat-card, .ant-card, a[href]')) {
    if (!visible(node) || used.has(node.closest('tr, [role="row"]'))) continue;
    const link = urlFor(node);
    if (node.matches('a') && !link) continue;
    candidates.add(node.closest('[data-assignment-id], [class*="assignment-card"], [class*="assignment-item"], [class*="assignment-row"], tr, article, li, [role="row"], nz-card, mat-card, .ant-card, .card') ||
      (link ? node.parentElement : node));
  }
  for (const heading of content.querySelectorAll('article h3, article h4, .card h3, .card h4, .card-title')) {
    const card = heading.closest('article, .card');
    if (card && visible(heading) && !used.has(card.closest('tr, [role="row"]')) &&
        card.innerText.split(/\n/).some(line => deadlineLabel.test(clean(line)))) {
      candidates.add(card);
    }
  }
  for (const card of candidates) {
    const detailLink = [...card.querySelectorAll('a[href]')].find(urlFor);
    const lines = (card.innerText || '').split(/\n/).map(clean).filter(Boolean);
    const dueLine = lines.findIndex(line => deadlineLabel.test(line) && !/^due\s+in\b/i.test(line));
    const dueText = dueLine < 0 ? '' : lines[dueLine].replace(deadlineLabel, '') || lines[dueLine + 1] || '';
    const titleNode = [...card.querySelectorAll('[data-assignment-title], [class*="assignment-title"], [class*="assignment-name"], h2, h3, h4, h5, .ant-card-head-title, mat-card-title, .card-title')].find(visible);
    // On the SNUC student list, the card header contains an initial, the
    // title with a tooltip, and the submission status. Metadata is below it.
    const snucTitle = dueLine >= 0 && card.matches('.ant-card') ?
      card.querySelector(':scope > .ant-card-body > div:first-child [aria-describedby]') : null;
    const title = clean(card.getAttribute('data-assignment-title') || titleNode?.textContent ||
      snucTitle?.textContent || detailLink?.textContent);
    const dueRaw = clean(card.getAttribute('data-due-date') ||
      (dueLine >= 0 && card.querySelectorAll('time[datetime]').length === 1 ? card.querySelector('time[datetime]').getAttribute('datetime') : '') ||
      dueText);
    const status = clean(card.getAttribute('data-submission-status') ||
      lines.map(line => line.replace(/^(?:submission\s+)?status\s*:\s*/i, '')).find(line => completeText.test(line) || pendingText.test(line)));
    const assignment = item(card, title, dueRaw, status, urlFor(detailLink));
    if (assignment) {
      items.push(assignment);
      if (action?.kind === 'open' && title === action.title && (!action.dueRaw || dueRaw === action.dueRaw)) {
        matchedCards.push(snucTitle || detailLink || card);
      }
    }
  }
  if (action?.kind === 'open') {
    if (matchedCards.length !== 1) return {};
    matchedCards[0].click();
    return { opened: true };
  }

  const text = clean(content.innerText || document.body?.innerText);
  const explicitlyEmpty = /\b(?:no ongoing assignments?|no assignments? (?:found|available|yet|to display|have been (?:added|posted))|no (?:class |group |individual )?assignments? (?:to show|for this class)|no data (?:found|available))\b/i.test(text);
  const next = [...content.querySelectorAll('button, a, [role="button"]')].find(node => {
    if (!visible(node) || node.disabled || node.closest('[disabled], .disabled, [aria-disabled="true"]')) return false;
    const controlLabel = clean(node.getAttribute('aria-label') || node.getAttribute('title') || node.textContent);
    return /^(?:next(?: page)?|load more(?: assignments)?|show more assignments)$/i.test(controlLabel) &&
      (/assignments/i.test(controlLabel) || Boolean(node.closest('mat-paginator, nav[aria-label*="pagination" i], [class*="paginat"]')) ||
        /^(?:load more|next page)$/i.test(controlLabel));
  });

  if (action === true || action === 'next') {
    if (next) next.click();
    return { advanced: Boolean(next) };
  }
  return {
    id, courseHeading, knownClasses, items, activeSection, expected, recognized: items.length > 0 || explicitlyEmpty,
    next: Boolean(next), incomplete: Boolean(content.querySelector('[aria-busy="true"]'))
  };
}

export function readClassroom(action, value) {
  if (location.origin !== 'https://snuc.digiicampus.com') return {};
  const login = Boolean(document.querySelector('input[type="password"]')) ||
    /^\/(?:login|sign-in)(?:\/|$)/i.test(location.pathname);
  if (location.pathname !== '/classroom') return { login };
  const visible = element => Boolean(element?.getClientRects().length);
  const label = element => element?.innerText.replace(/\s+/g, ' ').trim() || '';
  const cards = [...document.querySelectorAll('.classroom-card-column[role="button"][ng-click="redirect(class);"]')].filter(visible);
  const tabs = [...document.querySelectorAll('[ng-click="click(tab)"]')].filter(visible);
  const current = tabs.find(tab => tab.parentElement.classList.contains('tab-selected'));
  if (action === 'term') {
    const target = tabs.find(tab => label(tab) === value);
    if (target && current !== target) target.click();
    return { found: Boolean(target) };
  }
  if (action === 'class') {
    const card = cards.find(node => label(node) === value);
    if (card) card.click();
    return { found: Boolean(card) };
  }
  return {
    term: label(current),
    cards: cards.map(label),
    empty: /\bNo classes found\b/i.test(document.body.innerText),
    login
  };
}
