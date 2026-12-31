(() => {
  const head = document.querySelector('.site-head');
  if (head) {
    const sheet = head.querySelector('.nav-sheet');
    const closeSheet = () => { sheet.open = false; };
    // The menu is a <details>, so it opens without this. Here the page behind it steps aside.
    sheet.addEventListener('toggle', () => {
      document.querySelectorAll('.skip, main, footer').forEach(part => { part.inert = sheet.open; });
    });
    sheet.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !sheet.open) return;
      closeSheet();
      sheet.querySelector('summary').focus();
    });
    sheet.addEventListener('click', event => { if (event.target.closest('a:not([target])')) closeSheet(); });
    matchMedia('(min-width: 1024px)').addEventListener('change', closeSheet);

    // Escape takes the sign away until the next label is considered.
    const bar = head.querySelector('.nav-bar');
    document.addEventListener('keydown', event => { if (event.key === 'Escape') bar.classList.add('quiet'); });
    ['pointerover', 'focusin'].forEach(type => bar.addEventListener(type, event => { if (event.target.closest('a')) bar.classList.remove('quiet'); }));

    const finder = head.querySelector('.finder');
    if (finder.showModal) {
      const input = finder.querySelector('input');
      const list = finder.querySelector('ul');
      const status = finder.querySelector('p');
      const words = value => (value || '').toLowerCase().split(/[\s-]+/).filter(Boolean);
      let index;
      let results = [];
      let picked = 0;
      // Every word must match something. Names count most, then other names, then descriptions.
      const score = (item, terms) => terms.reduce((total, term) => {
        if (total < 0) return total;
        const names = [...words(item.title), ...words(item.note)];
        const points = item.title.toLowerCase() === term ? 9 : words(item.title).some(word => word.startsWith(term)) ? 5
          : names.some(word => word.startsWith(term)) ? 4 : words(item.keys).some(word => word.startsWith(term)) ? 3
          : `${item.title} ${item.note} ${item.about || ''}`.toLowerCase().includes(term) ? 1 : -1;
        return points < 0 ? -1 : total + points;
      }, 0);
      const pick = next => {
        picked = next;
        [...list.children].forEach((row, i) => row.setAttribute('aria-selected', i === picked));
        const row = list.children[picked];
        if (!row) return input.removeAttribute('aria-activedescendant');
        input.setAttribute('aria-activedescendant', row.id);
        row.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      };
      const visit = i => {
        if (!results[i]) return;
        finder.close();
        location.href = `${head.dataset.root}${results[i].url}`;
      };
      const draw = () => {
        const terms = words(input.value);
        results = !index ? [] : !terms.length ? index.slice(0, 7)
          : index.map(item => [score(item, terms), item]).filter(([points]) => points > 0).sort((a, b) => b[0] - a[0]).slice(0, 12).map(([, item]) => item);
        list.replaceChildren(...results.map((item, i) => {
          const row = document.createElement('li');
          const title = document.createElement('b');
          const note = document.createElement('span');
          row.id = `found-${i}`;
          row.setAttribute('role', 'option');
          title.textContent = item.title;
          note.textContent = item.note;
          row.append(title, note);
          row.addEventListener('pointermove', () => { if (picked !== i) pick(i); });
          row.addEventListener('click', () => visit(i));
          return row;
        }));
        status.textContent = index && !results.length ? `Nothing matches “${input.value.trim()}”. Try a skill, a language, or a version.` : '';
        pick(0);
      };
      const openFinder = async () => {
        if (finder.open) return;
        closeSheet();
        finder.showModal();
        input.value = '';
        draw();
        input.focus();
        if (index) return;
        try {
          const response = await fetch(`${head.dataset.root}find.json`);
          if (!response.ok) throw new Error(response.status);
          index = await response.json();
          draw();
        } catch {
          status.textContent = 'Find didn’t load. Close this and use the menu, or try again.';
        }
      };
      head.querySelectorAll('.find').forEach(button => {
        button.hidden = false;
        button.addEventListener('click', openFinder);
      });
      document.addEventListener('keydown', event => {
        if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
        event.preventDefault();
        openFinder();
      });
      input.addEventListener('input', draw);
      input.addEventListener('keydown', event => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step && results.length) {
          event.preventDefault();
          pick((picked + step + results.length) % results.length);
        }
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          visit(picked);
        }
      });
      finder.addEventListener('click', event => { if (event.target === finder) finder.close(); });
    }
  }

  document.querySelectorAll('.copy').forEach(button => button.addEventListener('click', async () => {
    const pre = button.parentElement.querySelector('pre');
    const live = button.parentElement.querySelector('.copy-live');
    const value = pre.textContent.split('\n')
      .filter(line => !line.trim().startsWith('#'))
      .map(line => line.replace(/^\$\s?/, '')).join('\n');
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = 'Copied';
      live.textContent = 'Commands copied';
      setTimeout(() => button.textContent = 'Copy', 2000);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(pre);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      live.textContent = 'Clipboard unavailable. Commands selected; copy them manually.';
    }
  }));

  document.querySelectorAll('.install-tabs').forEach(group => {
    const tabs = [...group.querySelectorAll('[role=tab]')];
    const panels = [...group.querySelectorAll('[role=tabpanel]')];
    tabs.forEach((tab, index) => tab.addEventListener('click', () => {
      tabs.forEach((item, other) => item.setAttribute('aria-selected', index === other));
      panels.forEach((panel, other) => panel.hidden = index !== other);
    }));
    group.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        const index = tabs.indexOf(document.activeElement);
        tabs[(index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length].focus();
        event.preventDefault();
      }
    });
  });

  const heroVideo = document.querySelector('.hero-video');
  if (heroVideo) {
    const video = heroVideo.querySelector('video');
    const play = heroVideo.querySelector('.video-play');
    video.controls = false;
    play.hidden = false;
    video.addEventListener('play', () => {
      if (play.hidden) return;
      video.controls = true;
      video.focus();
      play.hidden = true;
    });
    play.addEventListener('click', () => {
      video.play().catch(() => {
        video.controls = true;
        play.hidden = true;
      });
    });
  }

  const bays = document.querySelector('.bays');
  if (bays) {
    const doors = [...bays.querySelectorAll('.bay')];
    const floors = doors.map(door => document.querySelector(door.hash));
    const openBay = () => {
      const target = document.getElementById(location.hash.slice(1));
      if (location.hash.length > 1 && !floors.some(floor => floor.contains(target))) return;
      const open = Math.max(0, floors.findIndex(floor => floor.contains(target)));
      doors.forEach((door, index) => index === open ? door.setAttribute('aria-current', 'true') : door.removeAttribute('aria-current'));
      floors.forEach((floor, index) => floor.hidden = index !== open);
      if (target && !floors.includes(target)) target.scrollIntoView();
    };
    openBay();
    bays.classList.add('bays-ready');
    setTimeout(() => bays.classList.add('bays-live'), 50);
    window.addEventListener('hashchange', openBay);
    window.addEventListener('popstate', openBay);
    doors.forEach(door => door.addEventListener('click', event => {
      event.preventDefault();
      if (location.hash !== door.hash) history.pushState({}, '', door.hash);
      openBay();
    }));
  }

  document.querySelectorAll('[data-tabs]').forEach(group => {
    const list = group.querySelector('[role=tablist]');
    const tabs = [...list.querySelectorAll('[role=tab]')];
    const select = (tab, focus) => {
      tabs.forEach(item => {
        const active = item === tab;
        item.setAttribute('aria-selected', active);
        item.tabIndex = active ? 0 : -1;
        document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
      });
      if (focus) tab.focus();
    };
    list.hidden = false;
    tabs.forEach(tab => tab.addEventListener('click', () => select(tab)));
    list.addEventListener('keydown', event => {
      const index = tabs.indexOf(document.activeElement);
      const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      select(tabs[(next + tabs.length) % tabs.length], true);
    });
    const windows = /windows|win32|win64/i.test(navigator.userAgentData?.platform || navigator.platform || '');
    select(windows ? document.getElementById('tab-download') : tabs[0]);
  });

  const toolPickers = [...document.querySelectorAll('.tool-picker')];
  if (toolPickers.length) {
    const showTool = input => {
      const { label, path } = input.dataset;
      document.querySelectorAll('.tool-picker input').forEach(item => item.checked = item.value === input.value);
      document.querySelectorAll('[data-tool=label]').forEach(item => item.textContent = label);
      document.querySelectorAll('[data-tool=path]').forEach(item => item.textContent = path);
      document.querySelectorAll('.tool-result').forEach(item => item.hidden = item.hasAttribute('data-project-tool') && input.value !== 'copilot-app');
      document.querySelector('#skills details pre').textContent = `garage config add skill-target ${input.value}`;
      document.querySelector('#place-part pre').textContent = `mkdir -p ${path}\nunzip ~/Downloads/implementation-knowledge-workflow.zip -d ${path}`;
    };
    toolPickers.forEach(picker => {
      picker.hidden = false;
      picker.addEventListener('change', event => showTool(event.target));
    });
    showTool(toolPickers[0].querySelector('input:checked'));
  }

  const tour = document.querySelector('.tour');
  if (tour) {
    const stages = [...tour.querySelectorAll('.stage')];
    const stations = document.querySelector('.stations');
    const areas = [...stations.querySelectorAll('.station')];
    const nav = [...tour.querySelectorAll('[data-go]')];
    const ticket = tour.querySelector('.ticket');
    const records = ticket.querySelector('ol');
    const next = tour.querySelector('[data-next]');
    const changes = tour.querySelector('[data-changes]');
    const main = nav.map(button => button.dataset.go);
    // Each action names the stage it leads to and, for a review, the verdict it records.
    const actions = {
      discover: ['Assess readiness', 'ready'], ready: ['Hand to Agent #1', 'implement'], implement: ['Hand to Agent #2', 'inspect'],
      inspect: ['Approve the work', 'ship', 'APPROVED'], correct: ['Hand back to Agent #2', 'inspect'], pause: ['Resume with a correction', 'correct'], ship: ['Start again', 'discover']
    };
    let path = [{ id: 'discover' }];
    const line = (tag, text, className) => {
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      return element;
    };
    const show = focus => {
      const { id } = path[path.length - 1];
      const stage = stages.find(item => item.dataset.stage === id);
      const lit = stage.dataset.areas.split(' ');
      stages.forEach(item => item.hidden = item !== stage);
      areas.forEach(area => area.classList.toggle('lit', lit.includes(area.dataset.area)));
      nav.forEach(button => {
        const active = button.dataset.go === id || (button.dataset.go === 'implement' && id === 'correct') || (button.dataset.go === 'inspect' && id === 'pause');
        active ? button.setAttribute('aria-current', 'step') : button.removeAttribute('aria-current');
      });
      records.replaceChildren(...path.map((step, index) => {
        const source = stages.find(item => item.dataset.stage === step.id).dataset;
        const item = document.createElement('li');
        if (index === path.length - 1) {
          item.className = 'open-record';
          item.append(line('span', `Now with: ${source.by}`));
        } else {
          item.append(line('strong', source.stamp), line('span', source.by));
          if (step.verdict) item.append(' ', line('em', step.verdict, step.verdict === 'APPROVED' ? '' : 'changes'));
        }
        return item;
      }));
      records.scrollTop = records.scrollHeight;
      next.textContent = actions[id][0];
      changes.hidden = id !== 'inspect';
      if (!focus) return;
      const heading = stage.querySelector('h3');
      heading.focus({ preventScroll: true });
      const top = heading.getBoundingClientRect().top;
      if (top < 130 || top > innerHeight - 160) heading.scrollIntoView({ block: 'start' });
    };
    const move = (id, verdict) => {
      if (verdict) path[path.length - 1].verdict = verdict;
      path = id === 'discover' ? [{ id }] : [...path, { id }];
      show(true);
    };
    next.addEventListener('click', () => {
      const [, id, verdict] = actions[path[path.length - 1].id];
      move(id, verdict);
    });
    changes.addEventListener('click', () => {
      const corrections = path.filter(step => step.id === 'correct').length;
      move(corrections >= 3 ? 'pause' : 'correct', 'CHANGES REQUIRED');
    });
    nav.forEach((button, index) => button.addEventListener('click', () => {
      path = main.slice(0, index + 1).map((id, step) => id === 'inspect' && step < index ? { id, verdict: 'APPROVED' } : { id });
      show(false);
    }));
    tour.classList.add('tour-live');
    stations.classList.add('stations-live');
    tour.querySelectorAll('.tour-nav,.ticket,.tour-actions').forEach(item => item.hidden = false);
    // A link to one stage opens the tour there.
    const linked = main.indexOf(location.hash.replace('#stage-', ''));
    if (linked > 0) nav[linked].click();
    else show(false);
  }

  const since = document.querySelector('#since');
  if (since) {
    // Newest first, matching the order of the version list.
    const versions = [...since.options].map(option => option.value).filter(Boolean);
    const records = [...document.querySelectorAll('[data-version]')];
    const result = document.querySelector('.since-result');
    const bars = [...document.querySelectorAll('.log-chart a')];
    const showSince = () => {
      const index = versions.indexOf(since.value);
      const newer = version => index < 0 || versions.indexOf(version) < index;
      records.forEach(record => {
        if (record.classList.contains('entry')) record.hidden = !newer(record.dataset.version);
      });
      document.querySelectorAll('.log-month').forEach(month => month.hidden = !month.querySelector('.entry:not([hidden])'));
      bars.forEach(bar => bar.classList.toggle('past', !newer(bar.hash.slice(1))));
      const missed = records.filter(record => newer(record.dataset.version));
      const changes = missed.reduce((total, record) => total + Number(record.dataset.changes), 0);
      result.textContent = index < 0 ? '' : index === 0 ? `${since.value} is the newest release in this log.`
        : `${missed.length} ${missed.length === 1 ? 'release' : 'releases'} and ${changes} merged ${changes === 1 ? 'change' : 'changes'} since ${since.value}${missed.length === 1 ? ', shown at the top of the page' : ', starting at the top of the page'}.`;
      const params = new URLSearchParams(location.search);
      since.value ? params.set('since', since.value) : params.delete('since');
      history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
    };
    const wanted = new URLSearchParams(location.search).get('since');
    if (versions.includes(wanted)) since.value = wanted;
    since.closest('.since').hidden = false;
    since.addEventListener('change', showSince);
    if (since.value) showSince();
    // A link to one release always works, even when it is older than the chosen version.
    bars.forEach(bar => bar.addEventListener('click', () => {
      if (!document.getElementById(bar.hash.slice(1)).hidden) return;
      since.value = '';
      showSince();
    }));
    const strip = document.querySelector('.log-chart ol');
    strip.scrollLeft = strip.scrollWidth;
  }

  const osSelector = document.querySelector('.os-selector');
  if (osSelector) {
    const options = [...osSelector.querySelectorAll('input[name=download-os]')];
    const platforms = [...document.querySelectorAll('.download-platform')];
    function showPlatform() {
      const selected = options.find(option => option.checked).value;
      platforms.forEach(panel => panel.hidden = selected !== 'all' && panel.dataset.platform !== selected);
    }
    const userAgent = navigator.userAgent || '';
    const platform = navigator.userAgentData?.platform || navigator.platform || '';
    let detected = 'all';
    if (!/android|iphone|ipad|ipod/i.test(`${platform} ${userAgent}`)) {
      if (/windows|win32|win64/i.test(platform)) detected = 'windows';
      else if (/mac/i.test(platform) && !(navigator.maxTouchPoints > 1 && /mac/i.test(platform))) detected = 'macos';
      else if (/linux/i.test(platform)) detected = 'linux';
    }
    options.forEach(option => {
      option.checked = option.value === detected;
      option.addEventListener('change', showPlatform);
    });
    showPlatform();
    osSelector.hidden = false;
  }

  const search = document.querySelector('#library-search');
  if (!search) return;
  const rows = [...document.querySelectorAll('.resource-row')];
  const count = document.querySelector('#result-count');
  const filters = [...document.querySelectorAll('.filters input')];
  const tabs = [...document.querySelectorAll('.tabs button')];
  const empty = document.querySelector('.empty');
  const initial = new URLSearchParams(location.search);
  let type = tabs.some(tab => tab.dataset.type === initial.get('type')) ? initial.get('type') : 'all';
  search.value = initial.get('q') || '';
  const group = input => input.name === 'setup' ? 'setup' : 'role';
  filters.forEach(input => input.checked = initial.getAll(group(input)).includes(input.value));
  const bins = [...document.querySelectorAll('.bin,.bin-group')];
  const haystacks = rows.map(row => `${row.textContent} ${row.dataset.search || ''}`.toLowerCase());
  const words = haystacks.map(haystack => haystack.split(/[^a-z0-9#+]+/));
  // Short terms such as "go" or "pr" match whole words, or word beginnings when no part has the word.
  const matches = (index, term) => term.length > 2 ? haystacks[index].includes(term)
    : words.some(list => list.includes(term)) ? words[index].includes(term)
    : words[index].some(word => word.startsWith(term));

  function apply() {
    const query = search.value.trim().toLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    const checked = name => filters.filter(input => input.checked && group(input) === name).map(input => input.value);
    const roles = checked('role'), setups = checked('setup');
    let total = 0;
    rows.forEach((row, index) => {
      const match = terms.every(term => matches(index, term))
        && (type === 'all' || row.dataset.type === type)
        && (!roles.length || roles.includes(row.dataset.role))
        && (!setups.length || setups.includes(row.dataset.setup));
      row.hidden = !match;
      const item = row.closest?.('li');
      if (item) item.hidden = !match;
      if (match) total++;
    });
    bins.forEach(bin => bin.hidden = !bin.querySelector('.resource-row:not([hidden])'));
    count.textContent = `${total} ${total === 1 ? 'part' : 'parts'}`;
    empty.hidden = total !== 0;
    tabs.forEach(tab => {
      const active = tab.dataset.type === type;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-pressed', active);
    });
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (type !== 'all') params.set('type', type);
    roles.forEach(role => params.append('role', role));
    setups.forEach(setup => params.append('setup', setup));
    history.replaceState({}, '', params.size ? `?${params}` : location.pathname);
  }

  search.addEventListener('input', apply);
  filters.forEach(input => input.addEventListener('change', apply));
  tabs.forEach(tab => tab.addEventListener('click', () => {
    type = tab.dataset.type;
    apply();
  }));
  document.querySelector('.clear').addEventListener('click', () => {
    search.value = '';
    filters.forEach(input => input.checked = false);
    type = 'all';
    apply();
  });
  document.querySelector('.filter-toggle').addEventListener('click', event => {
    const open = document.querySelector('.filters').classList.toggle('open');
    event.currentTarget.setAttribute('aria-expanded', open);
  });
  apply();
})();
