(function () {
  function addUnique(list, value) {
    const text = String(value == null ? '' : value).trim();
    if (text && list.indexOf(text) < 0) list.push(text);
  }

  function termReference(term) {
    const wanted = String(term == null ? '' : term).trim().toLocaleLowerCase();
    if (!wanted) return null;
    let found = null;
    (state.calEvents || []).some((event) => {
      const source = String(event.title || '') + '\n' + String(event.notes || '');
      let inFence = false;
      return source.split('\n').some((line) => {
        if (/^\s*```/.test(line)) { inFence = !inFence; return false; }
        if (inFence) return false;
        const tokens = line.match(/\[\[([^\]\n]+)\]\]/g) || [];
        return tokens.some((token) => {
          const parsed = calParseTermToken(token.slice(2, -2));
          if (!parsed || parsed.term.toLocaleLowerCase() !== wanted) return false;
          found = parsed;
          return true;
        });
      });
    });
    return found;
  }

  function locateCandidates(partial) {
    const needle = calNormManualTitle(partial);
    const seen = new Map();
    (state.calEvents || []).forEach((event) => {
      const date = String(event.date || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      const full = String(event.title || '');
      if (needle && calNormManualTitle(full).indexOf(needle) < 0) return;
      const title = full.replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*>\s*/, '').replace(/\s+/g, ' ').trim() || full;
      const key = calNormManualTitle(title) + '\u0000' + date;
      const lineCount = String(event.notes || '').replace(/\r\n/g, '\n').split('\n').length;
      const hasSticky = (parseInt(event.sticky, 10) || 0) > 0;
      const existing = seen.get(key);
      if (existing) {
        existing.hasSticky = existing.hasSticky || hasSticky;
        existing.lineCount = Math.max(existing.lineCount, lineCount);
      } else {
        seen.set(key, { title, date, hasSticky, lineCount });
      }
    });
    return Array.from(seen.values()).sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }

  function showLocatePicks(panel, titleInput, dateInput, candidates, onPick) {
    const old = panel.querySelector('.gp-return-name-picks');
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'gp-return-name-picks';
    const head = document.createElement('div');
    head.className = 'gp-return-name-picks-head';
    head.textContent = '找到 ' + candidates.length + ' 筆，請選擇（名稱 / 起始日期 / 便利貼 / 行數）：';
    box.appendChild(head);
    candidates.forEach((candidate) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gp-return-name-pick';
      const name = document.createElement('span');
      name.className = 'gp-return-name-pick-title';
      name.textContent = candidate.title;
      const date = document.createElement('span');
      date.className = 'gp-return-name-pick-date';
      date.textContent = candidate.date;
      const sticky = document.createElement('span');
      sticky.className = 'gp-return-name-pick-sticky' + (candidate.hasSticky ? ' has' : '');
      sticky.textContent = candidate.hasSticky ? '📌' : '—';
      const lines = document.createElement('span');
      lines.className = 'gp-return-name-pick-lines';
      lines.textContent = candidate.lineCount + ' 行';
      button.append(name, date, sticky, lines);
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        titleInput.value = candidate.title;
        if (dateInput) dateInput.value = candidate.date;
        if (typeof onPick === 'function') onPick();
        box.remove();
      });
      box.appendChild(button);
    });
    panel.appendChild(box);
  }

  window.tlQuickInsertApi = {
    toast: (message, bad) => showToast(String(message || ''), bad ? 'error' : 'success'),
    normTitle: calNormManualTitle,
    termReference,
    locateCandidates,
    showLocatePicks,
    // 🆕 2026-12-27：locate TERM 候选——只列「围栏设定中有 TERM」的术语（与桌面 tlCollectGpTermFences 同口径）。
    fencedTermChoices: () => {
      const out = [];
      (state.calEvents || []).forEach((event) => {
        const scan = calGpFenceScan(String(event.notes || '').split(/\r?\n/));
        scan.ranges.forEach((range) => {
          const v = String(range.termName || range.term || '').trim();
          if (v && out.indexOf(v) < 0) out.push(v);
        });
      });
      return out.sort((a, b) => a.localeCompare(b, 'zh'));
    },
    gpNameChoices: () => {
      const choices = { NAME: [], TERM: [] };
      (state.calEvents || []).forEach((event) => {
        const scan = calGpFenceScan(String(event.notes || '').split(/\r?\n/));
        scan.ranges.forEach((range) => {
          addUnique(choices.NAME, range.name);
          addUnique(choices.TERM, range.term);
        });
      });
      return choices;
    }
  };
})();
