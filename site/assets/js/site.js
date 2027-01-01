(() => {
  const fallbackCopy = (text) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
    return copied;
  };

  const copyText = async (text, button) => {
    const original = button.textContent || 'Copy';
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) copied = fallbackCopy(text);
    button.textContent = copied ? 'Copied' : 'Failed';
    if (copied) button.classList.add('is-copied');
    window.setTimeout(() => {
      button.textContent = original;
      button.classList.remove('is-copied');
    }, 1600);
  };

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('.copy-code') : null;
    if (!target) return;
    let text = target.getAttribute('data-copy') || '';
    if (!text) {
      const block = target.closest('.code-block');
      const code = block ? block.querySelector('code, pre') : null;
      text = code ? code.textContent || '' : '';
    }
    if (text) copyText(text, target);
  });

  const initTabs = (root) => {
    const tabs = Array.from(root.querySelectorAll('[role="tab"]'));
    const panels = Array.from(root.querySelectorAll('[role="tabpanel"]'));
    if (tabs.length === 0 || panels.length === 0) return;
    const select = (id, focus = false) => {
      for (const tab of tabs) {
        const active = tab.id === id;
        tab.setAttribute('aria-selected', active ? 'true' : 'false');
        tab.tabIndex = active ? 0 : -1;
        if (active && focus) tab.focus();
      }
      for (const panel of panels) {
        const active = panel.getAttribute('aria-labelledby') === id;
        panel.hidden = !active;
      }
    };
    const initial = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
    if (initial) select(initial.id);
    for (const tab of tabs) {
      tab.addEventListener('click', () => select(tab.id));
    }
    root.addEventListener('keydown', (event) => {
      const current = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
      if (!current) return;
      const index = tabs.indexOf(current);
      let nextIndex = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % tabs.length;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + tabs.length) % tabs.length;
      if (event.key === 'Home') nextIndex = 0;
      if (event.key === 'End') nextIndex = tabs.length - 1;
      if (nextIndex >= 0) {
        event.preventDefault();
        select(tabs[nextIndex].id, true);
      }
    });
  };

  document.querySelectorAll('[data-tabs]').forEach(initTabs);

  const vectorImage = document.getElementById('compare-vector');
  const htmlImage = document.getElementById('compare-html');
  const compareCaption = document.getElementById('compare-caption');
  const slideButtons = Array.from(document.querySelectorAll('[data-compare-slide]'));
  for (const button of slideButtons) {
    button.addEventListener('click', () => {
      if (!vectorImage || !htmlImage) return;
      for (const other of slideButtons) other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
      vectorImage.src = button.getAttribute('data-vector') || vectorImage.src;
      htmlImage.src = button.getAttribute('data-html') || htmlImage.src;
      if (button.getAttribute('data-alt')) {
        vectorImage.alt = button.getAttribute('data-alt') || vectorImage.alt;
        htmlImage.alt = button.getAttribute('data-alt') || htmlImage.alt;
      }
      if (compareCaption) compareCaption.textContent = button.getAttribute('data-caption') || compareCaption.textContent;
    });
  }

  const dialog = document.getElementById('search-dialog');
  if (dialog instanceof HTMLDialogElement) {
    const input = document.getElementById('search-input');
    const resultsList = document.getElementById('search-results');
    const trigger = document.querySelector('.search-trigger');
    const items = Array.isArray(window.AGENTSHIP_SEARCH) ? window.AGENTSHIP_SEARCH : [];
    let activeIndex = -1;
    let currentResults = [];

    if (trigger && !('commandForElement' in HTMLButtonElement.prototype)) {
      trigger.addEventListener('click', () => dialog.showModal());
    }

    const openDialog = () => {
      if (!dialog.open) dialog.showModal();
      if (input) {
        input.focus();
        input.select();
      }
    };

    document.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openDialog();
      }
    });

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    const setActive = (index) => {
      if (!resultsList) return;
      const links = Array.from(resultsList.querySelectorAll('li'));
      links.forEach((item, itemIndex) => item.classList.toggle('is-active', itemIndex === index));
      activeIndex = index;
      const active = links[index];
      if (active) active.scrollIntoView({ block: 'nearest' });
    };

    const snippetFor = (text, terms) => {
      const lower = text.toLowerCase();
      let first = -1;
      for (const term of terms) {
        const index = lower.indexOf(term);
        if (index >= 0 && (first < 0 || index < first)) first = index;
      }
      const start = Math.max(0, first - 55);
      const end = Math.min(text.length, start + 170);
      return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
    };

    const render = (rawQuery) => {
      if (!resultsList) return;
      const query = rawQuery.trim().toLowerCase();
      resultsList.replaceChildren();
      activeIndex = -1;
      if (!query) return;
      const terms = query.split(/\s+/).filter(Boolean);
      const scored = [];
      for (const item of items) {
        const title = String(item.title || '');
        const section = String(item.section || '');
        const text = String(item.text || '');
        const haystack = (title + ' ' + section + ' ' + text).toLowerCase();
        if (!terms.every((term) => haystack.includes(term))) continue;
        const titleLower = title.toLowerCase();
        const sectionLower = section.toLowerCase();
        let score = 0;
        for (const term of terms) {
          if (titleLower.includes(term)) score += 8;
          if (sectionLower.includes(term)) score += 5;
          if (text.toLowerCase().includes(term)) score += 1;
        }
        scored.push({ item, score });
      }
      scored.sort((a, b) => b.score - a.score);
      currentResults = scored.slice(0, 12).map((entry) => entry.item);
      if (currentResults.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'search-empty';
        empty.textContent = 'No pages matched. Try a tool name, slot or phrase.';
        resultsList.append(empty);
        return;
      }
      currentResults.forEach((item, index) => {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = item.url;
        const head = document.createElement('span');
        head.className = 'search-result-head';
        const title = document.createElement('span');
        title.className = 'search-result-title';
        title.textContent = item.title;
        head.append(title);
        if (item.section) {
          const section = document.createElement('span');
          section.className = 'search-result-section';
          section.textContent = item.section;
          head.append(section);
        }
        const snippet = document.createElement('span');
        snippet.className = 'search-result-snippet';
        snippet.textContent = snippetFor(item.text || item.section || '', terms);
        link.append(head, snippet);
        li.append(link);
        li.addEventListener('mouseenter', () => setActive(index));
        resultsList.append(li);
      });
    };

    if (input) {
      input.addEventListener('input', () => render(input.value));
      input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          if (currentResults.length) setActive((activeIndex + 1) % currentResults.length);
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (currentResults.length) setActive((activeIndex - 1 + currentResults.length) % currentResults.length);
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          const item = currentResults[activeIndex >= 0 ? activeIndex : 0];
          if (item) window.location.href = item.url;
        }
      });
    }
    dialog.addEventListener('close', () => {
      if (resultsList) resultsList.replaceChildren();
      if (input) input.value = '';
      activeIndex = -1;
      currentResults = [];
    });
  }
})();
