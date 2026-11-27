(() => {
  'use strict';

  if (window.__kimiOrchastrator && typeof window.__kimiOrchastrator.destroy === 'function') {
    try { window.__kimiOrchastrator.destroy(); } catch { /* Reinitialize below. */ }
  }

  const SCRIPT_SRC = document.currentScript?.src || '';
  const ASSET_BASE = SCRIPT_SRC ? new URL('./', SCRIPT_SRC).href : '/assets/kimi-orchastrator/';
  const STATE_URL = new URL('state.json', ASSET_BASE).href;
  const STYLE_ID = 'kimi-orchastrator-style';
  const TAB_ID = 'ko-tab';
  const PANEL_ID = 'ko-panel';
  const MENU_ATTR = 'data-ko-orchestrator';
  const POLL_MS = 2000;
  const SAVE_DEBOUNCE_MS = 500;
  const CHUNK_SIZE = 1600;
  const SCOPE_FALLBACK = {
    shell: 'data-v-61ef5c5e',
    row: 'data-v-61ef5c5e',
    seg: 'data-v-bdc6200e',
    button: 'data-v-8e826006',
    textarea: 'data-v-19f84def',
  };
  const TEXT = {
    zh: {
      tab: '编排模式',
      title: '编排模式',
      menuName: '编排模式',
      menuDesc: '主代理规划审查，子代理执行测试',
      dismiss: '关闭编排模式',
      enabled: '已开启',
      disabled: '未开启',
      on: '开启',
      off: '关闭',
      modeTitle: '当前会话',
      modeDesc: '主代理负责规划、设计、审查和验收，Executor 负责执行、构建和测试。',
      mainTitle: '主代理提示词',
      subTitle: '子代理提示词',
      mainPlaceholder: '发给主代理的 Orchestrator 额外系统提示词',
      subPlaceholder: '仅供当前会话的 Executor 子代理使用',
      reset: '恢复默认',
      sessionOnly: '仅限当前会话',
      pendingSession: '新会话 · 首条消息发送后自动关联',
      mainScope: '持久保存 · 所有开启编排模式的会话共用',
      saved: '已保存',
      saving: '保存中…',
      saveFailed: '保存失败',
      retry: '重试',
      serviceOffline: '后台服务未运行，重启 Kimi Code 后自动恢复。',
      desktopOnly: '仅 Kimi Code 桌面端支持这个操作',
      timeout: '后台服务没有响应',
      hookWaiting: '主代理将在下一轮收到提示词',
      hookReady: '主代理提示词已交付',
      hookOff: '当前会话未向主代理注入',
      loading: '正在读取当前会话…',
    },
    en: {
      tab: 'Orchestrator',
      title: 'Orchestrator Mode',
      menuName: 'Orchestrator',
      menuDesc: 'Main agent plans and reviews; subagents implement and test',
      dismiss: 'Turn off Orchestrator',
      enabled: 'On',
      disabled: 'Off',
      on: 'On',
      off: 'Off',
      modeTitle: 'Current session',
      modeDesc: 'The main agent plans, designs, reviews and accepts. Executor implements, builds and tests.',
      mainTitle: 'Main-agent prompt',
      subTitle: 'Subagent prompt',
      mainPlaceholder: 'Additional Orchestrator system prompt for the main agent',
      subPlaceholder: 'Executor prompt for the current session only',
      reset: 'Reset defaults',
      sessionOnly: 'Current session only',
      pendingSession: 'New session · linked automatically after the first message',
      mainScope: 'Persistent · shared by sessions with Orchestrator mode enabled',
      saved: 'Saved',
      saving: 'Saving…',
      saveFailed: 'Could not save',
      retry: 'Retry',
      serviceOffline: 'The background service is not running. Restart Kimi Code to restore it.',
      desktopOnly: 'This action requires the Kimi Code desktop app',
      timeout: 'The background service did not respond',
      hookWaiting: 'The main agent receives the prompt on its next turn',
      hookReady: 'Main-agent prompt delivered',
      hookOff: 'No main-agent injection for this session',
      loading: 'Loading the current session…',
    },
  };
  const uiLanguage = (() => {
    if ((navigator.language || '').toLowerCase().startsWith('zh')) return 'zh';
    const title = document.querySelector('.settings-dialog-title');
    return title && /设置|偏好|提示词|壁纸/.test(title.textContent || '') ? 'zh' : 'en';
  })();
  const T = TEXT[uiLanguage] || TEXT.zh;
  const t = (key) => T[key] ?? key;
  const ICONS = {
    orchestrator: '<circle cx="6" cy="6" r="2.2"></circle><circle cx="18" cy="6" r="2.2"></circle><circle cx="12" cy="18" r="2.2"></circle><path d="M8 7.2 10.7 16M16 7.2 13.3 16M8.2 6h7.6"></path>',
  };

  let scopes = { ...SCOPE_FALLBACK };
  let styleEl = null;
  let settingsDialog = null;
  let settingsList = null;
  let settingsBody = null;
  let settingsHeader = null;
  let tabObserver = null;
  let bodyObserver = null;
  let tabEl = null;
  let panelEl = null;
  let mainTextarea = null;
  let subTextarea = null;
  let modeSeg = null;
  let sessionLabelEl = null;
  let statusEl = null;
  let noticeEl = null;
  let noticeTextEl = null;
  let retryButton = null;
  let panelFrame = 0;
  let active = false;
  let destroyed = false;

  let state = null;
  let stateAt = 0;
  let online = false;
  let fetching = false;
  let pollTimer = 0;
  let serviceTimer = 0;
  let routeTimer = 0;
  let errorText = '';
  let localMain = null;
  let mainSaved = '';
  let mainDirty = false;
  let mainSaving = false;
  let mainQueued = false;
  let mainSaveTimer = 0;
  let localSub = null;
  let subSaved = '';
  let subDirty = false;
  let subSaving = false;
  let subQueued = false;
  let subSaveTimer = 0;
  let localEnabled = false;
  let enableSaving = false;
  let sessionReady = false;
  let routeSessionId = currentSessionId();
  let routeBusy = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function scopedEl(tag, className, scope) {
    const node = el(tag, className);
    if (scope) node.setAttribute(scope, '');
    return node;
  }

  function svgIcon(size = 16) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = ICONS.orchestrator;
    return svg;
  }

  function currentSessionId() {
    const match = window.location.pathname.match(/^\/sessions\/([^/?#]+)/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch { return match[1]; }
    }
    const activeItem = document.querySelector(
      '.se-item.is-active[data-session-id], .se-item.active[data-session-id], [data-session-id].is-active, [data-session-id].active, [data-session-id][aria-current="page"]'
    );
    return activeItem?.getAttribute('data-session-id') || '';
  }

  function scopeFromDom(selector) {
    const node = document.querySelector(selector);
    if (!node) return '';
    for (const attr of node.attributes) {
      if (attr.name.startsWith('data-v-')) return attr.name;
    }
    return '';
  }

  function extractRuleScope(selectorText, className) {
    if (typeof selectorText !== 'string') return '';
    const prefix = `.${className}[data-v-`;
    for (const part of selectorText.split(',')) {
      const trimmed = part.trim();
      if (!trimmed.startsWith(prefix)) continue;
      const match = trimmed.slice(className.length + 1).match(/^\[(data-v-[0-9a-zA-Z_-]+)\]/);
      if (match) return match[1];
    }
    return '';
  }

  function collectStyleScopes(targets) {
    const found = {};
    const remaining = new Set(Object.keys(targets));
    const walk = (rules) => {
      if (!rules) return;
      for (const rule of rules) {
        if (remaining.size === 0) return;
        if (rule.selectorText) {
          for (const key of remaining) {
            const scope = extractRuleScope(rule.selectorText, targets[key]);
            if (scope) {
              found[key] = scope;
              remaining.delete(key);
            }
          }
        }
        if (rule.cssRules) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) {
      if (sheet.ownerNode?.id === STYLE_ID) continue;
      try { walk(sheet.cssRules); } catch { /* Cross-origin sheets are ignored. */ }
    }
    return found;
  }

  function resolveScopes() {
    const css = collectStyleScopes({
      shell: 'settings-tab-list',
      row: 'settings-group',
      seg: 'ui-seg',
      button: 'ui-button',
      textarea: 'ui-textarea',
    });
    scopes = {
      shell: scopeFromDom('.settings-tab-list') || css.shell || SCOPE_FALLBACK.shell,
      row: scopeFromDom('.settings-group') || css.row || SCOPE_FALLBACK.row,
      seg: css.seg || scopeFromDom('.ui-seg') || SCOPE_FALLBACK.seg,
      button: css.button || scopeFromDom('.ui-button') || SCOPE_FALLBACK.button,
      textarea: css.textarea || scopeFromDom('.ui-textarea') || SCOPE_FALLBACK.textarea,
    };
  }

  function injectStyle() {
    const existing = document.getElementById(STYLE_ID);
    if (existing) {
      styleEl = existing;
      return;
    }
    styleEl = el('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = CSS;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function group() {
    return scopedEl('div', 'settings-group', scopes.row);
  }

  function section(title) {
    const sec = scopedEl('section', 'sec', scopes.shell);
    const heading = scopedEl('h3', 'sec-title', scopes.shell);
    heading.textContent = title;
    sec.appendChild(heading);
    return sec;
  }

  function nativeButton(label, onClick) {
    const button = scopedEl('button', 'ui-button ui-button--secondary ui-button--sm', scopes.button);
    button.type = 'button';
    const content = scopedEl('span', 'ui-button__content', scopes.button);
    content.textContent = label;
    button.appendChild(content);
    button.addEventListener('click', onClick);
    return button;
  }

  function promptHead(title, onReset) {
    const head = el('div', 'ko-prompt-head');
    const heading = scopedEl('h3', 'sec-title', scopes.shell);
    heading.textContent = title;
    head.append(heading, nativeButton(t('reset'), onReset));
    return head;
  }

  function makeTextarea(placeholder, ariaLabel, onInput, onBlur) {
    const node = scopedEl('textarea', 'ui-textarea ko-textarea', scopes.textarea);
    node.rows = 12;
    node.spellcheck = false;
    node.placeholder = placeholder;
    node.setAttribute('aria-label', ariaLabel);
    node.addEventListener('input', onInput);
    node.addEventListener('blur', onBlur);
    return node;
  }

  function setSeg(value) {
    if (!modeSeg) return;
    for (const item of modeSeg.querySelectorAll('.ui-seg__item')) {
      const on = item.dataset.value === (value ? 'on' : 'off');
      item.classList.toggle('is-on', on);
      item.setAttribute('aria-pressed', String(on));
    }
  }

  function buildModeSeg() {
    const seg = scopedEl('div', 'ui-seg ui-seg--md ko-seg', scopes.seg);
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', t('title'));
    for (const option of [{ value: 'off', label: t('off') }, { value: 'on', label: t('on') }]) {
      const item = scopedEl('button', 'ui-seg__item', scopes.seg);
      item.type = 'button';
      item.dataset.value = option.value;
      item.textContent = option.label;
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => setEnabled(option.value === 'on'));
      seg.appendChild(item);
    }
    return seg;
  }

  function buildPanel() {
    panelEl = scopedEl('section', 'panel ko-panel', scopes.shell);
    panelEl.id = PANEL_ID;
    panelEl.setAttribute('role', 'tabpanel');
    panelEl.setAttribute('aria-label', t('title'));
    const sections = scopedEl('div', 'panel-sections', scopes.shell);

    const modeSection = section(t('modeTitle'));
    const modeBox = group();
    const modeRow = scopedEl('div', 'row ko-mode-row', scopes.row);
    const modeCopy = el('div', 'ko-mode-copy');
    const modeStatus = el('div', 'ko-mode-status');
    sessionLabelEl = el('div', 'ko-session-label');
    const modeDesc = el('div', 'ko-mode-desc', t('modeDesc'));
    modeCopy.append(modeStatus, sessionLabelEl, modeDesc);
    modeSeg = buildModeSeg();
    modeRow.append(modeCopy, modeSeg);
    modeBox.appendChild(modeRow);
    modeSection.appendChild(modeBox);

    const mainSection = scopedEl('section', 'sec', scopes.shell);
    mainSection.appendChild(promptHead(t('mainTitle'), resetMain));
    const mainBox = group();
    const mainRow = scopedEl('div', 'row ko-prompt-row', scopes.row);
    mainTextarea = makeTextarea(t('mainPlaceholder'), t('mainTitle'), () => {
      localMain = mainTextarea.value;
      mainDirty = true;
      scheduleMainSave();
      renderStatus();
    }, flushMainSave);
    mainRow.appendChild(mainTextarea);
    mainBox.appendChild(mainRow);
    mainSection.append(mainBox, el('div', 'ko-scope-note', t('mainScope')));

    const subSection = scopedEl('section', 'sec', scopes.shell);
    subSection.appendChild(promptHead(t('subTitle'), resetSub));
    const subBox = group();
    const subRow = scopedEl('div', 'row ko-prompt-row', scopes.row);
    subTextarea = makeTextarea(t('subPlaceholder'), t('subTitle'), () => {
      if (!sessionReady) return;
      localSub = subTextarea.value;
      subDirty = true;
      scheduleSubSave();
      renderStatus();
    }, flushSubSave);
    subRow.appendChild(subTextarea);
    subBox.appendChild(subRow);
    subSection.append(subBox, el('div', 'ko-scope-note', t('sessionOnly')));

    statusEl = el('div', 'ko-save-status');
    statusEl.setAttribute('aria-live', 'polite');
    noticeEl = el('div', 'ko-notice');
    noticeEl.hidden = true;
    noticeTextEl = el('span', 'ko-notice-text');
    retryButton = nativeButton(t('retry'), retry);
    noticeEl.append(noticeTextEl, retryButton);
    sections.append(modeSection, mainSection, subSection, statusEl, noticeEl);
    panelEl.appendChild(sections);
    return panelEl;
  }

  function buildTab() {
    const tab = scopedEl('button', 'tab', scopes.shell);
    tab.type = 'button';
    tab.id = TAB_ID;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(active));
    tab.setAttribute('aria-controls', PANEL_ID);
    tab.dataset.koKind = 'orchestrator';
    tab.appendChild(svgIcon(16));
    tab.appendChild(el('span', '', t('tab')));
    return tab;
  }

  function syncActive({ resetScroll = false } = {}) {
    if (!settingsDialog) return;
    if (tabEl) {
      tabEl.classList.toggle('on', active);
      tabEl.setAttribute('aria-selected', String(active));
    }
    if (panelEl) panelEl.classList.toggle('ko-on', active);
    if (settingsHeader) {
      if (active) {
        if (settingsHeader.dataset.koPrev === undefined) {
          settingsHeader.dataset.koPrev = settingsHeader.textContent || '';
        }
        if (settingsHeader.textContent !== t('title')) settingsHeader.textContent = t('title');
      } else if (settingsHeader.dataset.koPrev !== undefined) {
        settingsHeader.textContent = settingsHeader.dataset.koPrev;
        delete settingsHeader.dataset.koPrev;
      }
    }
    if (active) {
      for (const tab of settingsDialog.querySelectorAll('.settings-tab-list .tab')) {
        if (tab === tabEl) continue;
        tab.classList.remove('on');
        tab.setAttribute('aria-selected', 'false');
      }
      if (resetScroll && settingsBody) settingsBody.scrollTop = 0;
    }
  }

  function onTabListClick(event) {
    const tab = event.target?.closest?.('.tab');
    if (!tab || !settingsDialog) return;
    if (tab === tabEl || tab.dataset.koKind === 'orchestrator') {
      event.preventDefault();
      event.stopPropagation();
      const wasActive = active;
      active = true;
      syncActive({ resetScroll: !wasActive });
      if (!state) fetchState();
      return;
    }
    active = false;
    syncActive();
  }

  function settingsNeedsService(dialog) {
    if (dialog !== settingsDialog) return true;
    const list = dialog.querySelector('.settings-tab-list');
    if (!list || list !== settingsList) return true;
    if (!tabEl?.isConnected || !list.contains(tabEl)) return true;
    const body = dialog.querySelector('.settings-region .body');
    if (!body || body !== settingsBody) return true;
    if (panelFrame) return false;
    return !panelEl?.isConnected || !body.contains(panelEl);
  }

  function touchesSettingsSurface(node) {
    if (!node || (node.nodeType !== 1 && node.nodeType !== 11)) return false;
    return Boolean(node.matches?.('.settings-dialog') || node.querySelector?.('.settings-dialog'));
  }

  function onBodyMutations(records) {
    if (destroyed) return;
    serviceMenus();
    if (settingsDialog) {
      if (!settingsDialog.isConnected || settingsNeedsService(settingsDialog)) serviceSettings();
      return;
    }
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (touchesSettingsSurface(node)) {
          serviceSettings();
          return;
        }
      }
    }
  }

  function ensureTab(list) {
    if (tabEl?.isConnected && list.contains(tabEl)) {
      for (const node of list.querySelectorAll(`#${TAB_ID}`)) {
        if (node !== tabEl) node.remove();
      }
      return;
    }
    for (const node of list.querySelectorAll(`#${TAB_ID}`)) node.remove();
    if (tabEl?.isConnected) tabEl.remove();
    tabEl = buildTab();
    list.appendChild(tabEl);
  }

  function ensurePanel(body) {
    if (!body?.isConnected) return;
    if (panelEl?.isConnected && body.contains(panelEl)) {
      syncActive();
      return;
    }
    if (panelFrame) return;
    const run = () => {
      panelFrame = 0;
      if (destroyed || !settingsBody) return;
      if (panelEl?.isConnected) panelEl.remove();
      panelEl = buildPanel();
      settingsBody.appendChild(panelEl);
      renderValues();
      renderStatus();
      syncActive();
    };
    if (typeof requestAnimationFrame === 'function') panelFrame = requestAnimationFrame(run);
    else panelFrame = setTimeout(run, 0);
  }

  function resetUi() {
    if (mainDirty) flushMainSave();
    if (subDirty) flushSubSave();
    if (panelFrame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(panelFrame);
      else clearTimeout(panelFrame);
      panelFrame = 0;
    }
    if (settingsList) settingsList.removeEventListener('click', onTabListClick, true);
    if (tabObserver) tabObserver.disconnect();
    tabObserver = null;
    if (tabEl) tabEl.remove();
    if (panelEl) panelEl.remove();
    tabEl = null;
    panelEl = null;
    settingsDialog = null;
    settingsList = null;
    settingsBody = null;
    settingsHeader = null;
    mainTextarea = null;
    subTextarea = null;
    modeSeg = null;
    sessionLabelEl = null;
    statusEl = null;
    noticeEl = null;
    noticeTextEl = null;
    retryButton = null;
    active = false;
  }

  function serviceSettings() {
    if (destroyed) return;
    const dialog = document.querySelector('.settings-dialog');
    if (!dialog) {
      if (settingsDialog) resetUi();
      return;
    }
    const list = dialog.querySelector('.settings-tab-list');
    if (!list) return;
    if (dialog !== settingsDialog) {
      resetUi();
      dialog.querySelectorAll(`#${TAB_ID}, #${PANEL_ID}`).forEach((node) => node.remove());
      settingsDialog = dialog;
      resolveScopes();
      injectStyle();
    }
    if (settingsList !== list) {
      if (settingsList) settingsList.removeEventListener('click', onTabListClick, true);
      if (tabObserver) tabObserver.disconnect();
      settingsList = list;
      list.addEventListener('click', onTabListClick, true);
      tabObserver = new MutationObserver(() => {
        if (!tabEl?.isConnected || !settingsList?.contains(tabEl)) serviceSettings();
      });
      tabObserver.observe(list, { childList: true });
    }
    settingsHeader = dialog.querySelector('.settings-region-header');
    ensureTab(list);
    if (tabEl) tabEl.style.order = '96';
    settingsBody = dialog.querySelector('.settings-region .body');
    if (settingsBody) ensurePanel(settingsBody);
    syncActive();
    if (!state && !fetching) fetchState();
  }

  function serviceMenus() {
    for (const scroll of document.querySelectorAll('.add-menu .am-scroll')) ensureMenu(scroll);
    updateMenuStates();
    serviceComposerChips();
  }

  function ensureMenu(scroll) {
    const existing = scroll.querySelector(`[${MENU_ATTR}]`);
    if (existing) return;
    const entries = Array.from(scroll.querySelectorAll('.am-entry'));
    if (entries.length === 0) return;
    const swarm = entries.find((entry) => /Swarm/i.test(entry.textContent || ''));
    const template = swarm || entries[entries.length - 1];
    const entry = template.cloneNode(true);
    entry.dataset.koEntry = 'orchestrator';
    const button = entry.querySelector('.am-row');
    if (!button) return;
    button.setAttribute(MENU_ATTR, 'true');
    button.classList.add('ko-menu-row');
    const spans = Array.from(button.children).filter((node) => node.tagName === 'SPAN');
    if (spans[0]) {
      spans[0].classList.add('ko-menu-icon');
      spans[0].replaceChildren(svgIcon(16));
    }
    if (spans[1]) spans[1].textContent = t('menuName');
    if (spans[2]) spans[2].textContent = t('menuDesc');
    button.querySelectorAll('.am-shortcut, .ko-menu-state').forEach((node) => node.remove());
    button.appendChild(el('span', 'ko-menu-state'));
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const next = !localEnabled;
      setEnabled(next);
      const menu = button.closest('.add-menu');
      menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    if (swarm) scroll.insertBefore(entry, swarm);
    else scroll.appendChild(entry);
  }

  function updateMenuStates() {
    for (const button of document.querySelectorAll(`[${MENU_ATTR}]`)) {
      button.setAttribute('aria-pressed', String(localEnabled));
      button.classList.toggle('ko-is-on', localEnabled);
      const label = button.querySelector('.ko-menu-state');
      const text = localEnabled ? t('enabled') : '';
      if (label && label.textContent !== text) label.textContent = text;
    }
  }

  function buildComposerChip(toolbar) {
    const scope = Array.from(toolbar.attributes).find((attr) => attr.name.startsWith('data-v-'))?.name || '';
    const applyScope = (node) => {
      if (scope) node.setAttribute(scope, '');
      return node;
    };
    const chip = applyScope(el('span', 'swarm-chip ko-mode-chip'));
    chip.dataset.koModeChip = 'true';
    chip.title = t('menuDesc');
    const icon = applyScope(svgIcon(16));
    icon.classList.add('swarm-ic', 'ko-mode-icon');
    const label = applyScope(el('span', 'swarm-label ko-mode-label', t('tab')));
    const close = applyScope(el('button', 'ui-icon-button ui-icon-button--sm swarm-x ko-mode-close'));
    close.type = 'button';
    close.title = t('dismiss');
    close.setAttribute('aria-label', t('dismiss'));
    const closeIcon = applyScope(svgIcon(14));
    closeIcon.classList.add('ko-close-icon');
    closeIcon.innerHTML = '<path d="m6 6 12 12M18 6 6 18"></path>';
    close.appendChild(closeIcon);
    close.addEventListener('mousedown', (event) => event.preventDefault());
    close.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setEnabled(false);
    });
    chip.append(icon, label, close);
    return chip;
  }

  function serviceComposerChips() {
    for (const chip of document.querySelectorAll('[data-ko-mode-chip]')) {
      if (!localEnabled || !chip.closest('.composer-card')) chip.remove();
    }
    if (!localEnabled) return;
    for (const toolbar of document.querySelectorAll('.composer-card .toolbar-left')) {
      if (!toolbar.querySelector('.ko-mode-chip')) toolbar.appendChild(buildComposerChip(toolbar));
    }
  }

  function closeNotice() {
    errorText = '';
    renderStatus();
  }

  function retry() {
    closeNotice();
    if (mainDirty) flushMainSave();
    if (subDirty) flushSubSave();
    fetchState({ force: true });
  }

  function toBase64(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  function sendCommand(op, payload = {}) {
    const desktop = window.kimiDesktop;
    if (!desktop || typeof desktop.log !== 'function') return Promise.reject(new Error(t('desktopOnly')));
    const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    const encoded = toBase64(JSON.stringify({ ...payload, id, op, at: Date.now() }));
    const total = Math.max(1, Math.ceil(encoded.length / CHUNK_SIZE));
    if (total > 600) return Promise.reject(new Error(t('saveFailed')));
    const result = waitForResult(id, 12_000);
    for (let index = 0; index < total; index += 1) {
      desktop.log('info', `kimi-orchastrator:${id}:${index}:${total}:${encoded.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE)}`);
    }
    return result;
  }

  async function waitForResult(id, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await fetchState({ force: true });
      const result = state?.results?.[id];
      if (result) {
        if (result.ok) return result;
        throw new Error(result.error || t('saveFailed'));
      }
    }
    throw new Error(t('timeout'));
  }

  function scheduleMainSave() {
    clearTimeout(mainSaveTimer);
    mainSaveTimer = setTimeout(flushMainSave, SAVE_DEBOUNCE_MS);
  }

  function scheduleSubSave() {
    clearTimeout(subSaveTimer);
    subSaveTimer = setTimeout(flushSubSave, SAVE_DEBOUNCE_MS);
  }

  function flushMainSave() {
    clearTimeout(mainSaveTimer);
    mainSaveTimer = 0;
    if (localMain === null) return;
    const snapshot = localMain;
    if (!mainDirty && snapshot === mainSaved && !errorText) return;
    if (mainSaving) {
      mainQueued = true;
      return;
    }
    mainSaving = true;
    mainQueued = false;
    renderStatus();
    sendCommand('save-main', { mainPrompt: snapshot }).then(() => {
      mainSaved = snapshot;
      mainDirty = localMain !== snapshot;
      errorText = '';
    }).catch((error) => {
      errorText = `${t('saveFailed')}: ${error instanceof Error ? error.message : String(error)}`;
    }).finally(() => {
      mainSaving = false;
      renderStatus();
      if (mainQueued || mainDirty) {
        mainQueued = false;
        flushMainSave();
      }
    });
  }

  function flushSubSave() {
    clearTimeout(subSaveTimer);
    subSaveTimer = 0;
    if (localSub === null || !sessionReady) return;
    const snapshot = localSub;
    const sessionId = routeSessionId;
    if (!subDirty && snapshot === subSaved && !errorText) return;
    if (subSaving) {
      subQueued = true;
      return;
    }
    subSaving = true;
    subQueued = false;
    renderStatus();
    sendCommand('save-session', { sessionId, subPrompt: snapshot }).then(() => {
      if (routeSessionId === sessionId) {
        subSaved = snapshot;
        subDirty = localSub !== snapshot;
      }
      errorText = '';
    }).catch((error) => {
      errorText = `${t('saveFailed')}: ${error instanceof Error ? error.message : String(error)}`;
    }).finally(() => {
      subSaving = false;
      renderStatus();
      if (subQueued || subDirty) {
        subQueued = false;
        flushSubSave();
      }
    });
  }

  function setEnabled(value) {
    const previous = localEnabled;
    localEnabled = value === true;
    updateMenuStates();
    setSeg(localEnabled);
    renderStatus();
    if (enableSaving) return;
    enableSaving = true;
    const sessionId = routeSessionId;
    const snapshot = localEnabled;
    sendCommand('save-session', { sessionId, enabled: snapshot }).then(() => {
      errorText = '';
    }).catch((error) => {
      if (routeSessionId === sessionId && localEnabled === snapshot) localEnabled = previous;
      errorText = `${t('saveFailed')}: ${error instanceof Error ? error.message : String(error)}`;
    }).finally(() => {
      enableSaving = false;
      updateMenuStates();
      setSeg(localEnabled);
      renderStatus();
      if (routeSessionId === sessionId && localEnabled !== snapshot) setEnabled(localEnabled);
    });
  }

  function resetMain() {
    if (!state?.defaults || localMain === null) return;
    localMain = state.defaults.mainPrompt;
    if (mainTextarea) mainTextarea.value = localMain;
    mainDirty = true;
    flushMainSave();
  }

  function resetSub() {
    if (!state?.defaults || !sessionReady) return;
    localSub = state.defaults.subPrompt;
    if (subTextarea) subTextarea.value = localSub;
    subDirty = true;
    flushSubSave();
  }

  function renderValues() {
    if (mainTextarea && document.activeElement !== mainTextarea && localMain !== null) {
      if (mainTextarea.value !== localMain) mainTextarea.value = localMain;
    }
    if (subTextarea) {
      subTextarea.disabled = !sessionReady;
      if (document.activeElement !== subTextarea && localSub !== null) {
        if (subTextarea.value !== localSub) subTextarea.value = localSub;
      }
    }
    setSeg(localEnabled);
  }

  function renderStatus() {
    updateMenuStates();
    serviceComposerChips();
    setSeg(localEnabled);
    if (sessionLabelEl) {
      sessionLabelEl.textContent = routeSessionId
        ? `${t('sessionOnly')} · ${routeSessionId}`
        : t('pendingSession');
    }
    if (statusEl) {
      let text = localEnabled ? t('enabled') : t('disabled');
      if (mainSaving || subSaving) text += ` · ${t('saving')}`;
      else if ((mainDirty || subDirty) === false && (mainSaved || subSaved)) text += ` · ${t('saved')}`;
      if (localEnabled) {
        const hook = state?.delivery?.hook;
        text += ` · ${hook?.sessionId === routeSessionId && ['full', 'reminder', 'skip'].includes(hook.mode) ? t('hookReady') : t('hookWaiting')}`;
      } else {
        text += ` · ${t('hookOff')}`;
      }
      if (!sessionReady) text += ` · ${t('loading')}`;
      statusEl.textContent = text;
    }
    if (noticeEl) {
      const offline = !online && (state || Date.now() - stateAt > 5000);
      const text = errorText || (offline ? t('serviceOffline') : '');
      noticeEl.hidden = text === '';
      noticeTextEl.textContent = text;
    }
  }

  function adoptState(next) {
    if (!next || typeof next !== 'object') return;
    state = next;
    stateAt = Date.now();
    const heartbeat = Date.parse(next.service?.heartbeatAt || '');
    online = Boolean(next.service?.ok) && Number.isFinite(heartbeat) && Date.now() - heartbeat < 15_000;
    const incomingMain = typeof next.config?.mainPrompt === 'string' ? next.config.mainPrompt : '';
    if (localMain === null) {
      localMain = incomingMain;
      mainSaved = incomingMain;
    } else if (!mainDirty && !mainSaving && incomingMain !== mainSaved) {
      localMain = incomingMain;
      mainSaved = incomingMain;
    }
    if (next.selectedSessionId === routeSessionId && next.session) {
      const wasReady = sessionReady;
      sessionReady = true;
      const incomingSub = typeof next.session.subPrompt === 'string' ? next.session.subPrompt : '';
      if (!wasReady || localSub === null || (!subDirty && !subSaving && incomingSub !== subSaved)) {
        localSub = incomingSub;
        subSaved = incomingSub;
        subDirty = false;
      }
      if (!enableSaving) localEnabled = next.session.enabled === true;
    }
    renderValues();
    renderStatus();
    if (next.selectedSessionId !== routeSessionId) ensureRouteSelected();
  }

  async function fetchState() {
    if (fetching) return;
    fetching = true;
    try {
      const response = await fetch(`${STATE_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      adoptState(await response.json());
    } catch {
      if (Date.now() - stateAt > 5000) online = false;
      renderStatus();
    } finally {
      fetching = false;
    }
  }

  function ensureRouteSelected() {
    if (routeBusy || !window.kimiDesktop) return;
    routeBusy = true;
    const id = routeSessionId;
    sendCommand('select-session', { sessionId: id }).catch(() => {}).finally(() => {
      routeBusy = false;
    });
  }

  function checkRoute() {
    const id = currentSessionId();
    if (id === routeSessionId) return;
    if (subDirty) flushSubSave();
    routeSessionId = id;
    sessionReady = false;
    localSub = null;
    subSaved = '';
    subDirty = false;
    localEnabled = false;
    renderValues();
    renderStatus();
    ensureRouteSelected();
  }

  function destroy() {
    destroyed = true;
    clearInterval(pollTimer);
    clearInterval(serviceTimer);
    clearInterval(routeTimer);
    clearTimeout(mainSaveTimer);
    clearTimeout(subSaveTimer);
    if (bodyObserver) bodyObserver.disconnect();
    bodyObserver = null;
    resetUi();
    document.querySelectorAll('[data-ko-entry="orchestrator"], [data-ko-mode-chip]').forEach((node) => node.remove());
    if (styleEl) styleEl.remove();
    styleEl = null;
    window.__kimiOrchastrator = null;
  }

  function init() {
    injectStyle();
    resolveScopes();
    bodyObserver = new MutationObserver(onBodyMutations);
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    pollTimer = setInterval(() => {
      if (!document.hidden) fetchState();
    }, POLL_MS);
    serviceTimer = setInterval(() => {
      if (!document.hidden) {
        serviceSettings();
        serviceMenus();
      }
    }, 2000);
    routeTimer = setInterval(checkRoute, 500);
    serviceSettings();
    serviceMenus();
    fetchState();
    ensureRouteSelected();
    window.__kimiOrchastrator = {
      destroy,
      refresh: fetchState,
      serviceMenus,
      serviceComposerChips,
      get state() { return state; },
      get sessionId() { return routeSessionId; },
      get enabled() { return localEnabled; },
      get mainPrompt() { return localMain; },
      get subPrompt() { return localSub; },
    };
  }

  const CSS = `
#${TAB_ID} { order: 96; }
#${PANEL_ID} { display: none; min-height: 100%; }
#${PANEL_ID}.ko-on { display: block; }
.settings-region .body:has(> #${PANEL_ID}.ko-on) > .panel:not(.ko-panel),
.settings-region .body:has(> #${PANEL_ID}.ko-on) > .settings-subpage,
.settings-dialog:has(#${PANEL_ID}.ko-on) .settings-subpage { display: none !important; }
.ko-panel .panel-sections { display: flex; flex-direction: column; gap: var(--space-5, 20px); padding-bottom: 16px; }
.ko-mode-row { align-items: center !important; gap: 16px !important; }
.ko-mode-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.ko-mode-status { color: var(--color-text, #222); font-size: var(--text-sm, 13px); font-weight: var(--weight-ui-strong, 600); }
.ko-session-label { color: var(--color-text-muted, #777); font-size: var(--text-xs, 12px); overflow-wrap: anywhere; }
.ko-mode-desc, .ko-scope-note { color: var(--color-text-faint, #888); font-size: var(--text-xs, 12px); line-height: 1.5; }
.ko-scope-note { margin-top: 7px; }
.ko-seg { flex: none; width: auto; }
.ko-seg .ui-seg__item { flex: none; min-width: 52px; white-space: nowrap; }
.ko-prompt-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.ko-prompt-head .sec-title { margin: 0; }
.ko-prompt-row { flex-direction: column !important; align-items: stretch !important; }
.ko-textarea { width: 100%; box-sizing: border-box; min-height: 260px; resize: vertical; font-family: var(--font-mono, ui-monospace, monospace); font-size: 12px; line-height: 1.55; }
.ko-textarea:disabled { opacity: .65; }
.ko-save-status { min-height: 18px; color: var(--color-text-faint, #888); font-size: var(--text-xs, 12px); line-height: 1.5; overflow-wrap: anywhere; }
.ko-notice { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border: 1px solid color-mix(in srgb, var(--color-warning, #d97706) 38%, transparent); border-radius: 10px; color: var(--color-text-muted, #888); font-size: var(--text-xs, 12px); }
.ko-notice[hidden] { display: none !important; }
.ko-notice-text { flex: 1; min-width: 0; }
.ko-menu-icon { flex: none; display: inline-flex; align-items: center; justify-content: center; pointer-events: none; }
.ko-menu-icon svg { display: block; }
.ko-menu-state { flex: none; margin-left: auto; color: var(--color-accent, #7c8cff); font-size: 11px; white-space: nowrap; }
.ko-menu-row.ko-is-on { background: var(--color-selected, rgba(127,127,127,.12)); }
.ko-mode-chip:after { pointer-events: none; }
.ko-mode-icon, .ko-close-icon { display: block; flex: none; pointer-events: none; }
.ko-mode-close { position: relative; z-index: 1; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; opacity: 0; }
.ko-mode-chip:hover .ko-mode-close, .ko-mode-close:focus-visible { opacity: 1; }
.ko-mode-close:focus-visible { outline: 2px solid var(--color-accent, #7c8cff); outline-offset: 1px; }
@media (hover: none) { .ko-mode-close { opacity: 1; } }
@media (max-width: 640px) {
  .ko-mode-row { align-items: flex-start !important; flex-direction: column !important; }
  .ko-textarea { min-height: 220px; }
}
`;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
