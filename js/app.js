(function () {
  var cfg = window.APP_CONFIG;
  var api = window.StockApi;
  var calc = window.StockCalc;
  var charts = window.StockCharts;
  var views = window.StockViews;

  var state = {
    raw: {
      transactions: [],
      dividends: [],
      dcaPlans: [],
      quotes: [],
      settings: {
        fx: { usdTwd: 32.5, cnyTwd: 4.48, zarTwd: 1.75, updatedAt: '' },
        divParams: { wireFeeTwd: 10, nhiThresholdTwd: 20000, nhiRate: 0.0211, usWithholdingTaxRate: 0.3 },
        feeRules: [],
        accounts: []
      }
    },
    selectedMembers: 'ALL',
    activeTab: 'dashboard',
    divMatrixOpts: {
      year: String(new Date().getFullYear()),
      scope: 'ALL',
      dateBasis: 'PAY_DATE'
    },
    holdingsSearch: '',
    holdingsSort: 'value',
    txSearch: '',
    txOpFilter: 'ALL',
    txManualFeeTouched: false,
    divStatusFilter: 'ALL',
    alerts: {
      failedQuotes: [],
      missingAnnouncements: []
    }
  };

  /* ==================== 工具與介面基礎 ==================== */

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function showToast(message, type) {
    var container = qs('#toast-container');
    if (!container) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' toast-' + type : '');
    el.textContent = message;
    container.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3600);
  }

  function openModal(title, bodyHtml, onReady) {
    qs('#modal-title').textContent = title;
    qs('#modal-body').innerHTML = bodyHtml;
    qs('#modal-backdrop').classList.remove('hidden');
    if (typeof onReady === 'function') onReady(qs('#modal-body'));
  }

  function closeModal() {
    qs('#modal-backdrop').classList.add('hidden');
    qs('#modal-body').innerHTML = '';
  }

  function showLoginScreen(errorMsg) {
    qs('#app-shell').classList.add('hidden');
    qs('#login-screen').classList.remove('hidden');
    var errBox = qs('#login-error');
    if (errorMsg) {
      errBox.textContent = errorMsg;
      errBox.classList.remove('hidden');
    } else {
      errBox.classList.add('hidden');
    }
  }

  function showAppShell(isDemo) {
    qs('#login-screen').classList.add('hidden');
    qs('#app-shell').classList.remove('hidden');
    var demoBadge = qs('#demo-badge');
    if (isDemo) demoBadge.classList.remove('hidden');
    else demoBadge.classList.add('hidden');
  }

  function getActiveAccountNames() {
    return (state.raw.settings.accounts || [])
      .filter(function (a) { return a.status !== '停用'; })
      .map(function (a) { return a.name; });
  }

  function updateMemberFilterDropdown() {
    var menu = qs('#member-filter-menu');
    var labelEl = qs('#member-filter-label');
    if (!menu || !labelEl) return;

    var activeNames = getActiveAccountNames();
    // 清理已被停用或刪除的成員選擇
    if (Array.isArray(state.selectedMembers)) {
      state.selectedMembers = state.selectedMembers.filter(function (n) {
        return activeNames.indexOf(n) !== -1;
      });
      if (activeNames.length > 0 && state.selectedMembers.length === activeNames.length) {
        state.selectedMembers = 'ALL';
      }
    }

    var isAll = state.selectedMembers === 'ALL';
    var selectedArr = isAll ? activeNames.slice() : (Array.isArray(state.selectedMembers) ? state.selectedMembers : []);

    if (isAll || (activeNames.length > 0 && selectedArr.length === activeNames.length)) {
      labelEl.textContent = '全體帳戶';
    } else if (selectedArr.length === 0) {
      labelEl.textContent = '未選帳戶';
    } else if (selectedArr.length <= 2) {
      labelEl.textContent = selectedArr.join('、');
    } else {
      labelEl.textContent = '已選 ' + selectedArr.length + ' 戶';
    }

    var html = '<label class="member-filter-option">' +
      '<input type="checkbox" data-mf-all="1"' + (isAll ? ' checked' : '') + ' />' +
      '<span>全體帳戶（' + activeNames.length + '）</span>' +
    '</label><div class="member-filter-divider"></div>';

    activeNames.forEach(function (name) {
      var checked = isAll || selectedArr.indexOf(name) !== -1;
      html += '<label class="member-filter-option">' +
        '<input type="checkbox" data-mf-member="' + views.escapeHtml(name) + '"' + (checked ? ' checked' : '') + ' />' +
        '<span>' + views.escapeHtml(name) + '</span>' +
      '</label>';
    });
    menu.innerHTML = html;

    var allCb = qs('[data-mf-all]', menu);
    if (allCb) {
      allCb.addEventListener('change', function () {
        state.selectedMembers = allCb.checked ? 'ALL' : [];
        updateMemberFilterDropdown();
        renderCurrentTab();
      });
    }

    qsa('[data-mf-member]', menu).forEach(function (cb) {
      cb.addEventListener('change', function () {
        var checkedNames = qsa('[data-mf-member]:checked', menu).map(function (el) {
          return el.getAttribute('data-mf-member');
        });
        state.selectedMembers = (activeNames.length > 0 && checkedNames.length === activeNames.length)
          ? 'ALL'
          : checkedNames;
        updateMemberFilterDropdown();
        renderCurrentTab();
      });
    });
  }

  function refreshAlertBadge() {
    var failedFromQuotes = (state.raw.quotes || []).filter(function (q) {
      return q.fetchStatus === '抓取失敗－請手動更新';
    }).map(function (q) {
      return { symbol: q.symbol, name: q.name, reason: '現價／基金淨值抓取失敗，請手動更新' };
    });

    // 合併以 symbol 去重
    var mergedMap = {};
    failedFromQuotes.forEach(function (f) { mergedMap[f.symbol] = f; });
    (state.alerts.failedQuotes || []).forEach(function (f) { mergedMap[f.symbol] = f; });
    state.alerts.failedQuotes = Object.keys(mergedMap).map(function (k) { return mergedMap[k]; });

    var count = state.alerts.failedQuotes.length + (state.alerts.missingAnnouncements || []).length;
    var btn = qs('#btn-alerts');
    var span = qs('#alert-count');
    if (count > 0) {
      span.textContent = String(count);
      btn.classList.remove('hidden');
    } else {
      btn.classList.add('hidden');
    }
  }

  /* ==================== 資料載入與分頁渲染 ==================== */

  async function loadBootstrap() {
    var data = await api.post('getBootstrap', {});
    state.raw = {
      transactions: data.transactions || [],
      dividends: data.dividends || [],
      dcaPlans: data.dcaPlans || [],
      quotes: data.quotes || [],
      settings: data.settings || state.raw.settings
    };
    updateMemberFilterDropdown();
    refreshAlertBadge();
    renderCurrentTab();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    qsa('.tab-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
    });
    qsa('.mobile-nav-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabName);
    });
    qsa('.tab-panel').forEach(function (p) {
      p.classList.toggle('active', p.id === 'tab-' + tabName);
    });
    renderCurrentTab();
  }

  function renderCurrentTab() {
    var tab = state.activeTab;
    var container = qs('#tab-' + tab);
    if (!container) return;

    var portfolio = calc.computePortfolio(state.raw, state.selectedMembers);

    if (tab === 'dashboard') {
      var divMatrix = calc.computeMonthlyDividendMatrix(
        state.raw.dividends,
        state.raw.settings.accounts,
        Object.assign({}, state.divMatrixOpts, { memberFilter: state.selectedMembers })
      );
      views.renderDashboard(container, state, portfolio, divMatrix);
      charts.renderCategoryChart('chart-category', portfolio.byCategory);
      charts.renderRegionChart('chart-region', portfolio.byRegion);
      charts.renderMonthlyDividendChart('chart-dividends', divMatrix);
      bindDashboardEvents(container, divMatrix);
    } else if (tab === 'holdings') {
      views.renderHoldings(container, state, portfolio);
      bindHoldingsEvents(container);
    } else if (tab === 'transactions') {
      views.renderTransactions(container, state);
      bindTransactionsEvents(container);
    } else if (tab === 'dca') {
      var dcaList = calc.computeDcaPerformance(state.raw, state.selectedMembers, new Date().toISOString().slice(0, 7));
      views.renderDca(container, state, dcaList);
      bindDcaEvents(container, dcaList);
    } else if (tab === 'dividends') {
      views.renderDividends(container, state);
      bindDividendsEvents(container);
    } else if (tab === 'settings') {
      views.renderSettings(container, state);
      bindSettingsEvents(container);
    }
  }

  /* ==================== 各分頁事件綁定 ==================== */

  function bindDashboardEvents(container, divMatrix) {
    var yrSel = qs('#div-matrix-year', container);
    var scSel = qs('#div-matrix-scope', container);
    var bsSel = qs('#div-matrix-basis', container);
    if (yrSel) yrSel.addEventListener('change', function () { state.divMatrixOpts.year = yrSel.value; renderCurrentTab(); });
    if (scSel) scSel.addEventListener('change', function () { state.divMatrixOpts.scope = scSel.value; renderCurrentTab(); });
    if (bsSel) bsSel.addEventListener('change', function () { state.divMatrixOpts.dateBasis = bsSel.value; renderCurrentTab(); });

    qsa('[data-div-cell]', container).forEach(function (cell) {
      cell.addEventListener('click', function () {
        var parts = cell.getAttribute('data-div-cell').split('||');
        var member = parts[0];
        var mIdx = parseInt(parts[1], 10);
        var row = (divMatrix.rows || []).find(function (r) { return r.member === member; });
        var items = row && row.itemsByMonth[mIdx] ? row.itemsByMonth[mIdx] : [];
        var listHtml = items.map(function (d) {
          return '<div class="m-card mb-sm">' +
            '<div class="row-between"><strong>' + views.escapeHtml(d.symbol) + ' ' + views.escapeHtml(d.name) + '</strong>' +
            '<span class="badge ' + (d.status === '已入帳' ? 'badge-success' : 'badge-warn') + '">' + views.escapeHtml(d.status) + '</span></div>' +
            '<div class="hint-text mt-xs">除息日 ' + views.escapeHtml(d.exDivDate) + ' · 發放日 ' + views.escapeHtml(d.payDate || '-') + '</div>' +
            '<div class="mt-xs">除息前 ' + calc.formatNumber(d.eligibleShares, 2) + ' 股 × ' + calc.formatNumber(d.dpsOriginal, 4) + ' ' + views.escapeHtml(d.currency) + ' ＝ <strong>' + calc.formatMoney(d.actualNetTwd, 'TWD') + '</strong></div>' +
          '</div>';
        }).join('');
        openModal(member + ' — ' + state.divMatrixOpts.year + ' 年 ' + (mIdx + 1) + ' 月配息明細', listHtml || '<p class="muted">無明細</p>');
      });
    });
  }

  function bindHoldingsEvents(container) {
    var searchEl = qs('#holdings-search', container);
    var sortEl = qs('#holdings-sort', container);
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        var pos = searchEl.selectionStart;
        state.holdingsSearch = searchEl.value;
        renderCurrentTab();
        var next = qs('#holdings-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
    if (sortEl) {
      sortEl.addEventListener('change', function () {
        state.holdingsSort = sortEl.value;
        renderCurrentTab();
      });
    }
  }

  function bindTransactionsEvents(container) {
    state.txManualFeeTouched = false;

    var form = qs('#tx-form', container);
    var opEl = qs('#tx-op', container);
    var symEl = qs('#tx-symbol', container);
    var nameEl = qs('#tx-name', container);
    var catEl = qs('#tx-category', container);
    var curEl = qs('#tx-currency', container);
    var fxEl = qs('#tx-fx', container);
    var sharesWrap = qs('#tx-shares-wrap', container);
    var sharesEl = qs('#tx-shares', container);
    var priceLabel = qs('#tx-price-label', container);
    var priceEl = qs('#tx-price', container);
    var feeEl = qs('#tx-fee', container);
    var taxEl = qs('#tx-tax', container);
    var previewBox = qs('#tx-preview-box', container);

    function syncFxByCurrency() {
      var c = curEl.value;
      fxEl.value = String(calc.getLatestFx(c, state.raw.settings));
    }

    function updatePreview() {
      var op = opEl.value;
      var cur = curEl.value;
      var shares = Number(sharesEl.value || 0);
      var price = Number(priceEl.value || 0);
      var fx = cur === 'TWD' ? 1 : Number(fxEl.value || 1);
      var amountOrig = shares * price;

      if (!state.txManualFeeTouched) {
        var auto = calc.calcFeeAndTax({
          opType: op,
          amountOriginal: amountOrig,
          currency: cur,
          assetCategory: catEl.value
        }, state.raw.settings);
        feeEl.value = String(auto.feeOriginal);
        taxEl.value = String(auto.taxOriginal);
      }

      var fee = Number(feeEl.value || 0);
      var tax = Number(taxEl.value || 0);
      var netOrig = 0;
      if (op === '買進') netOrig = -(amountOrig + fee + tax);
      else if (op === '賣出' || op === '現金股利') netOrig = amountOrig - fee - tax;
      else if (op === '入金') netOrig = Math.abs(amountOrig);
      else if (op === '出金') netOrig = -Math.abs(amountOrig);

      var netTwd = netOrig * fx;
      previewBox.innerHTML = '成交金額：<strong>' + views.escapeHtml(calc.formatMoney(amountOrig, cur)) + '</strong>' +
        ' ｜ 手續費：' + calc.formatNumber(fee, 2) +
        ' ｜ 證交稅：' + calc.formatNumber(tax, 2) +
        ' ｜ 單筆淨收付：<strong>' + views.escapeHtml(views.formatSignedMoney(netOrig, cur)) + '</strong>' +
        '（折合 <strong>' + views.escapeHtml(views.formatSignedMoney(netTwd, 'TWD')) + '</strong>）';
    }

    function handleOpMode() {
      var op = opEl.value;
      var isCashFlow = op === '入金' || op === '出金';
      if (isCashFlow) {
        sharesWrap.classList.add('hidden');
        sharesEl.value = '1';
        priceLabel.textContent = '異動金額（原幣）';
        if (!symEl.value || symEl.value !== 'CASH') {
          symEl.value = 'CASH';
          nameEl.value = op === '入金' ? '帳戶入金' : '帳戶出金';
          catEl.value = '現金';
        }
      } else {
        sharesWrap.classList.remove('hidden');
        priceLabel.textContent = op === '現金股利' ? '每股配息或總金額基數（原幣）' : '成交單價（原幣）';
        if (symEl.value === 'CASH') {
          symEl.value = '';
          nameEl.value = '';
          if (catEl.value === '現金') catEl.value = '台股';
        }
      }
      updatePreview();
    }

    symEl.addEventListener('change', function () {
      var sym = symEl.value.trim();
      var q = (state.raw.quotes || []).find(function (item) { return item.symbol === sym; });
      if (q) {
        nameEl.value = q.name || '';
        catEl.value = q.assetCategory || '台股';
        curEl.value = q.currency || 'TWD';
        if (Number(priceEl.value || 0) === 0 && q.price > 0) {
          priceEl.value = String(q.price);
        }
        syncFxByCurrency();
      }
      updatePreview();
    });

    opEl.addEventListener('change', function () { state.txManualFeeTouched = false; handleOpMode(); });
    catEl.addEventListener('change', function () { state.txManualFeeTouched = false; updatePreview(); });
    curEl.addEventListener('change', function () { state.txManualFeeTouched = false; syncFxByCurrency(); updatePreview(); });
    [sharesEl, priceEl, fxEl].forEach(function (el) { el.addEventListener('input', updatePreview); });
    [feeEl, taxEl].forEach(function (el) {
      el.addEventListener('input', function () { state.txManualFeeTouched = true; updatePreview(); });
    });

    if (Array.isArray(state.selectedMembers) && state.selectedMembers.length === 1) {
      var memEl = qs('#tx-member', container);
      if (memEl) memEl.value = state.selectedMembers[0];
    }
    updatePreview();

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = qs('#btn-save-tx', container);
      await api.withButtonLock(btn, '儲存中...', async function () {
        var payload = {
          txId: qs('#tx-id', container).value.trim(),
          tradeDate: qs('#tx-date', container).value,
          member: qs('#tx-member', container).value,
          opType: opEl.value,
          symbol: symEl.value.trim(),
          name: nameEl.value.trim(),
          assetCategory: catEl.value,
          currency: curEl.value,
          fxRate: Number(fxEl.value || 1),
          shares: Number(sharesEl.value || 0),
          unitPrice: Number(priceEl.value || 0),
          feeOriginal: Number(feeEl.value || 0),
          taxOriginal: Number(taxEl.value || 0),
          note: qs('#tx-note', container).value.trim()
        };
        await api.post('saveTransaction', payload);
        showToast('交易流水已儲存！', 'success');
        await loadBootstrap();
      });
    });

    qs('#btn-cancel-tx-edit', container).addEventListener('click', function () {
      renderCurrentTab();
    });

    qsa('[data-tx-edit]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-tx-edit');
        var tx = (state.raw.transactions || []).find(function (t) { return t.txId === id; });
        if (!tx) return;
        qs('#tx-form-title', container).textContent = '✏️ 編輯交易流水';
        qs('#btn-cancel-tx-edit', container).classList.remove('hidden');
        qs('#tx-id', container).value = tx.txId;
        qs('#tx-date', container).value = tx.tradeDate;
        qs('#tx-member', container).value = tx.member;
        opEl.value = tx.opType;
        symEl.value = tx.symbol;
        nameEl.value = tx.name;
        catEl.value = tx.assetCategory;
        curEl.value = tx.currency;
        fxEl.value = String(tx.fxRate);
        sharesEl.value = String(tx.shares);
        priceEl.value = String(tx.unitPrice);
        feeEl.value = String(tx.feeOriginal);
        taxEl.value = String(tx.taxOriginal);
        qs('#tx-note', container).value = tx.note || '';
        state.txManualFeeTouched = true;
        handleOpMode();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    qsa('[data-tx-delete]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!window.confirm('確定刪除此筆交易流水嗎？（若為配息同步產生，該期配息將恢復為待入帳）')) return;
        var id = btn.getAttribute('data-tx-delete');
        await api.withButtonLock(btn, '刪除中...', async function () {
          await api.post('deleteTransaction', { txId: id });
          showToast('交易已刪除', 'success');
          await loadBootstrap();
        });
      });
    });

    var txSearchEl = qs('#tx-search', container);
    var txOpFilterEl = qs('#tx-op-filter', container);
    if (txSearchEl) {
      txSearchEl.addEventListener('input', function () {
        var pos = txSearchEl.selectionStart;
        state.txSearch = txSearchEl.value;
        renderCurrentTab();
        var next = qs('#tx-search');
        if (next) { next.focus(); next.setSelectionRange(pos, pos); }
      });
    }
    if (txOpFilterEl) {
      txOpFilterEl.addEventListener('change', function () {
        state.txOpFilter = txOpFilterEl.value;
        renderCurrentTab();
      });
    }
  }

  function bindDcaEvents(container, dcaList) {
    qs('#btn-add-dca', container).addEventListener('click', function () {
      openDcaPlanModal(null);
    });

    qsa('[data-dca-edit]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-dca-edit');
        var plan = dcaList.find(function (p) { return p.planId === id; });
        if (plan) openDcaPlanModal(plan);
      });
    });

    qsa('[data-dca-toggle]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var id = btn.getAttribute('data-dca-toggle');
        var plan = dcaList.find(function (p) { return p.planId === id; });
        if (!plan) return;
        await api.withButtonLock(btn, '更新中...', async function () {
          await api.post('saveDcaPlan', Object.assign({}, plan, {
            enabled: plan.enabled === '啟用' ? '暫停' : '啟用'
          }));
          showToast('定期定額狀態已更新', 'success');
          await loadBootstrap();
        });
      });
    });

    qsa('[data-dca-delete]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!window.confirm('確定刪除此定期定額計畫嗎？（已寫入的歷史交易流水不會被刪除）')) return;
        var id = btn.getAttribute('data-dca-delete');
        await api.withButtonLock(btn, '刪除中...', async function () {
          await api.post('deleteDcaPlan', { planId: id });
          showToast('計畫已刪除', 'success');
          await loadBootstrap();
        });
      });
    });

    qsa('[data-dca-confirm]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-dca-confirm');
        var plan = dcaList.find(function (p) { return p.planId === id; });
        if (!plan) return;
        openDcaConfirmModal(plan);
      });
    });
  }

  function openDcaPlanModal(plan) {
    var accounts = state.raw.settings.accounts || [];
    var accOpts = accounts.map(function (a) {
      return '<option value="' + views.escapeHtml(a.name) + '"' + (plan && plan.member === a.name ? ' selected' : '') + '>' + views.escapeHtml(a.name) + '</option>';
    }).join('');
    var catOpts = (cfg.ASSET_CATEGORIES || []).map(function (c) {
      return '<option value="' + views.escapeHtml(c) + '"' + (plan && plan.assetCategory === c ? ' selected' : '') + '>' + views.escapeHtml(c) + '</option>';
    }).join('');
    var curOpts = (cfg.CURRENCIES || []).map(function (c) {
      return '<option value="' + views.escapeHtml(c) + '"' + (plan && plan.currency === c ? ' selected' : '') + '>' + views.escapeHtml(c) + '</option>';
    }).join('');

    var html = '<form id="dca-plan-form" class="stack-md">' +
      '<div class="form-grid">' +
        '<div class="field"><label>成員帳戶</label><select name="member">' + accOpts + '</select></div>' +
        '<div class="field"><label>標的代號</label><input name="symbol" required value="' + views.escapeHtml(plan ? plan.symbol : '') + '" placeholder="例：0050" /></div>' +
        '<div class="field"><label>標的名稱</label><input name="name" required value="' + views.escapeHtml(plan ? plan.name : '') + '" placeholder="例：元大台灣50" /></div>' +
        '<div class="field"><label>資產類別</label><select name="assetCategory">' + catOpts + '</select></div>' +
        '<div class="field"><label>幣別</label><select name="currency">' + curOpts + '</select></div>' +
        '<div class="field"><label>每月扣款日（1～31）</label><input name="dayOfMonth" type="number" min="1" max="31" required value="' + views.escapeHtml(plan ? plan.dayOfMonth : 5) + '" /></div>' +
        '<div class="field"><label>每期扣款金額（原幣）</label><input name="amountOriginal" type="number" step="0.01" min="1" required value="' + views.escapeHtml(plan ? plan.amountOriginal : 5000) + '" /></div>' +
        '<div class="field"><label>備註</label><input name="note" value="' + views.escapeHtml(plan ? plan.note : '') + '" /></div>' +
      '</div>' +
      '<button id="btn-submit-dca-plan" type="submit" class="btn btn-primary btn-block">💾 儲存定期定額計畫</button>' +
    '</form>';

    openModal(plan ? '編輯定期定額計畫' : '新增定期定額計畫', html, function (body) {
      var form = qs('#dca-plan-form', body);
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var submitBtn = qs('#btn-submit-dca-plan', body);
        var fd = new FormData(form);
        await api.withButtonLock(submitBtn, '儲存中...', async function () {
          await api.post('saveDcaPlan', {
            planId: plan ? plan.planId : '',
            enabled: plan ? plan.enabled : '啟用',
            lastConfirmedYm: plan ? plan.lastConfirmedYm : '',
            member: fd.get('member'),
            symbol: String(fd.get('symbol')).trim(),
            name: String(fd.get('name')).trim(),
            assetCategory: fd.get('assetCategory'),
            currency: fd.get('currency'),
            dayOfMonth: Number(fd.get('dayOfMonth')),
            amountOriginal: Number(fd.get('amountOriginal')),
            note: String(fd.get('note') || '')
          });
          closeModal();
          showToast('定期定額計畫已儲存', 'success');
          await loadBootstrap();
        });
      });
    });
  }

  function openDcaConfirmModal(plan) {
    var q = (state.raw.quotes || []).find(function (item) { return item.symbol === plan.symbol; });
    var estPrice = q && q.price > 0 ? q.price : 100;
    var isFund = plan.assetCategory.indexOf('基金') !== -1 || plan.currency !== 'TWD';
    var estShares = estPrice > 0
      ? (isFund ? calc.roundNum(plan.amountOriginal / estPrice, 4) : Math.floor(plan.amountOriginal / estPrice))
      : 0;
    var fxRate = calc.getLatestFx(plan.currency, state.raw.settings);
    var autoFee = calc.calcFeeAndTax({
      opType: '買進',
      amountOriginal: estShares * estPrice,
      currency: plan.currency,
      assetCategory: plan.assetCategory
    }, state.raw.settings);
    var today = new Date().toISOString().slice(0, 10);

    var html = '<form id="dca-confirm-form" class="stack-md">' +
      '<div class="alert-box alert-info">' +
        '<strong>' + views.escapeHtml(plan.member) + '</strong> · ' + views.escapeHtml(plan.symbol) + ' ' + views.escapeHtml(plan.name) +
        '（設定每期 ' + calc.formatMoney(plan.amountOriginal, plan.currency) + '）<br/>已依最新現價預填，請核對券商實際成交零股與單價：' +
      '</div>' +
      '<div class="form-grid">' +
        '<div class="field"><label>成交日期</label><input id="dc-date" type="date" value="' + today + '" required /></div>' +
        '<div class="field"><label>歸屬年月</label><input id="dc-ym" type="month" value="' + today.slice(0, 7) + '" required /></div>' +
        '<div class="field"><label>實際成交單價（' + views.escapeHtml(plan.currency) + '）</label><input id="dc-price" type="number" step="0.0001" value="' + estPrice + '" required /></div>' +
        '<div class="field"><label>實際取得股數／單位</label><input id="dc-shares" type="number" step="0.0001" value="' + estShares + '" required /></div>' +
        '<div class="field"><label>手續費（' + views.escapeHtml(plan.currency) + '）</label><input id="dc-fee" type="number" step="0.01" value="' + autoFee.feeOriginal + '" required /></div>' +
        '<div class="field"><label>交易匯率</label><input id="dc-fx" type="number" step="0.0001" value="' + fxRate + '" required /></div>' +
      '</div>' +
      '<button id="btn-submit-dca-exec" type="submit" class="btn btn-primary btn-block">✅ 確認寫入交易流水</button>' +
    '</form>';

    openModal('一鍵確認定期定額扣款', html, function (body) {
      var form = qs('#dca-confirm-form', body);
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = qs('#btn-submit-dca-exec', body);
        await api.withButtonLock(btn, '儲存中...', async function () {
          await api.post('confirmDcaExecution', {
            planId: plan.planId,
            tradeDate: qs('#dc-date', body).value,
            yearMonth: qs('#dc-ym', body).value,
            unitPrice: Number(qs('#dc-price', body).value),
            shares: Number(qs('#dc-shares', body).value),
            feeOriginal: Number(qs('#dc-fee', body).value),
            taxOriginal: 0,
            fxRate: Number(qs('#dc-fx', body).value)
          });
          closeModal();
          showToast('定期定額扣款已入帳至交易流水！', 'success');
          await loadBootstrap();
        });
      });
    });
  }

  function bindDividendsEvents(container) {
    qs('#div-status-filter', container).addEventListener('change', function (e) {
      state.divStatusFilter = e.target.value;
      renderCurrentTab();
    });

    qs('#btn-sync-dividends', container).addEventListener('click', async function (e) {
      var btn = e.currentTarget;
      await api.withButtonLock(btn, '更新公告中...', async function () {
        var res = await api.post('syncDividends', {});
        state.alerts.missingAnnouncements = res.missingAnnouncements || [];
        await loadBootstrap();
        showToast('除息公告已同步（更新 ' + (res.upsertedCount || 0) + ' 筆，到期自動入帳 ' + (res.autoPaidCount || 0) + ' 筆）', 'success');
      });
    });

    qs('#btn-add-dividend', container).addEventListener('click', function () {
      openDividendModal(null);
    });

    qsa('[data-div-quick-add]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sym = btn.getAttribute('data-div-quick-add');
        var q = (state.raw.quotes || []).find(function (x) { return x.symbol === sym; });
        openDividendModal({
          symbol: sym,
          name: q ? q.name : '',
          currency: q ? q.currency : 'TWD',
          member: Array.isArray(state.selectedMembers) && state.selectedMembers.length === 1 ? state.selectedMembers[0] : '',
          stage: '手動'
        }, true);
      });
    });

    qsa('[data-div-edit]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-div-edit');
        var dv = (state.raw.dividends || []).find(function (d) { return d.divId === id; });
        if (dv) openDividendModal(dv);
      });
    });

    qsa('[data-div-confirm]', container).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-div-confirm');
        var dv = (state.raw.dividends || []).find(function (d) { return d.divId === id; });
        if (dv) openConfirmDividendModal(dv);
      });
    });

    qsa('[data-div-delete]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        if (!window.confirm('確定刪除此筆配息追蹤紀錄嗎？')) return;
        var id = btn.getAttribute('data-div-delete');
        await api.withButtonLock(btn, '刪除中...', async function () {
          await api.post('deleteDividend', { divId: id });
          showToast('配息紀錄已刪除', 'success');
          await loadBootstrap();
        });
      });
    });
  }

  function openDividendModal(dv, isQuickAdd) {
    var isEdit = Boolean(dv && dv.divId && !isQuickAdd);
    var accounts = state.raw.settings.accounts || [];
    var accOpts = accounts.map(function (a) {
      return '<option value="' + views.escapeHtml(a.name) + '"' + (dv && dv.member === a.name ? ' selected' : '') + '>' + views.escapeHtml(a.name) + '</option>';
    }).join('');
    var curOpts = (cfg.CURRENCIES || []).map(function (c) {
      return '<option value="' + views.escapeHtml(c) + '"' + (dv && dv.currency === c ? ' selected' : '') + '>' + views.escapeHtml(c) + '</option>';
    }).join('');
    var curVal = (dv && dv.currency) || 'TWD';
    var default54c = (dv && dv.div54cRatio !== undefined) ? dv.div54cRatio : (curVal === 'TWD' ? 100 : 0);
    var stageVal = (dv && dv.stage) || '手動';
    var stageOpts = ['第一階段預估', '第二階段確定', '基金配息(AnueFund)', '美股配息(Yahoo)', '手動'].map(function (s) {
      return '<option value="' + views.escapeHtml(s) + '"' + (stageVal === s ? ' selected' : '') + '>' + views.escapeHtml(s) + '</option>';
    }).join('');
    var today = new Date().toISOString().slice(0, 10);

    var html = '<form id="div-form" class="stack-md">' +
      '<div class="form-grid">' +
        '<div class="field"><label>成員帳戶</label><select name="member">' + accOpts + '</select></div>' +
        '<div class="field"><label>標的代號</label><input name="symbol" required value="' + views.escapeHtml(dv ? dv.symbol : '') + '" /></div>' +
        '<div class="field"><label>標的名稱</label><input name="name" required value="' + views.escapeHtml(dv ? dv.name : '') + '" /></div>' +
        '<div class="field"><label>幣別</label><select name="currency" id="dm-currency">' + curOpts + '</select></div>' +
        '<div class="field"><label>公告階段</label><select name="stage">' + stageOpts + '</select></div>' +
        '<div class="field"><label>除息交易日</label><input name="exDivDate" type="date" required value="' + views.escapeHtml((dv && dv.exDivDate) || today) + '" /></div>' +
        '<div class="field"><label>發放日（預期入帳日）</label><input name="payDate" type="date" value="' + views.escapeHtml((dv && dv.payDate) || today) + '" /></div>' +
        '<div class="field"><label>每股配息（原幣）</label><input id="dm-dps" name="dpsOriginal" type="number" step="0.0001" required value="' + views.escapeHtml(dv && dv.dpsOriginal !== undefined ? dv.dpsOriginal : 0) + '" /></div>' +
        '<div class="field"><label>除息前持有股數</label><input id="dm-shares" name="eligibleShares" type="number" step="0.0001" required value="' + views.escapeHtml(dv && dv.eligibleShares !== undefined ? dv.eligibleShares : 0) + '" /></div>' +
        '<div class="field"><label>股利所得(54C)比例(%)</label><input id="dm-54c" name="div54cRatio" type="number" step="0.01" min="0" max="100" value="' + views.escapeHtml(default54c) + '" /></div>' +
        '<div class="field"><label>匯費（NT$）</label><input id="dm-wire" name="wireFeeTwd" type="number" step="1" value="' + views.escapeHtml(dv && dv.wireFeeTwd !== undefined ? dv.wireFeeTwd : (curVal === 'TWD' ? (state.raw.settings.divParams.wireFeeTwd || 10) : 0)) + '" /></div>' +
        '<div class="field"><label>海外預扣稅（原幣）</label><input id="dm-ftax" name="foreignTaxOriginal" type="number" step="0.01" min="0" value="' + views.escapeHtml(dv && dv.foreignTaxOriginal !== undefined ? dv.foreignTaxOriginal : 0) + '" /></div>' +
        '<div class="field"><label>入帳狀態</label><select name="status"><option value="待入帳"' + (!dv || dv.status !== '已入帳' ? ' selected' : '') + '>待入帳</option><option value="已入帳"' + (dv && dv.status === '已入帳' ? ' selected' : '') + '>已入帳（自動同步交易流水）</option></select></div>' +
      '</div>' +
      '<div id="div-calc-preview" class="alert-box alert-info">試算中...</div>' +
      '<button id="btn-submit-div" type="submit" class="btn btn-primary btn-block">💾 儲存配息紀錄</button>' +
    '</form>';

    openModal(isEdit ? '編輯配息紀錄' : '新增配息追蹤', html, function (body) {
      var form = qs('#div-form', body);
      var preview = qs('#div-calc-preview', body);

      function updateDivPreview() {
        var c = qs('#dm-currency', body).value;
        var fx = calc.getLatestFx(c, state.raw.settings);
        var grossOrig = Number(qs('#dm-dps', body).value || 0) * Number(qs('#dm-shares', body).value || 0);
        var ratio = Math.min(100, Math.max(0, Number(qs('#dm-54c', body).value || 0)));
        var wireTwd = Number(qs('#dm-wire', body).value || 0);
        var ftax = Number(qs('#dm-ftax', body).value || 0);
        var income54cTwd = grossOrig * fx * (ratio / 100);
        var threshold = Number(state.raw.settings.divParams.nhiThresholdTwd || 20000);
        var nhiRate = Number(state.raw.settings.divParams.nhiRate || 0.0211);
        var nhiTwd = (c === 'TWD' && income54cTwd >= threshold) ? Math.round(income54cTwd * nhiRate) : 0;
        var netOrig = Math.max(0, grossOrig - (wireTwd / fx) - (nhiTwd / fx) - ftax);
        preview.innerHTML = '預估總額：<strong>' + views.escapeHtml(calc.formatMoney(grossOrig, c)) + '</strong>' +
          ' ｜ 54C 股利所得：' + views.escapeHtml(calc.formatMoney(income54cTwd, 'TWD')) +
          ' ｜ 二代健保(2.11%)：<strong>' + views.escapeHtml(calc.formatMoney(nhiTwd, 'TWD')) + '</strong>' +
          ' ｜ 預估實領：<strong>' + views.escapeHtml(calc.formatMoney(netOrig * fx, 'TWD')) + '</strong>';
      }

      ['#dm-currency', '#dm-dps', '#dm-shares', '#dm-54c', '#dm-wire', '#dm-ftax'].forEach(function (sel) {
        var el = qs(sel, body);
        if (el) el.addEventListener('input', updateDivPreview);
        if (el && el.tagName === 'SELECT') el.addEventListener('change', updateDivPreview);
      });
      updateDivPreview();

      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = qs('#btn-submit-div', body);
        var fd = new FormData(form);
        await api.withButtonLock(btn, '儲存中...', async function () {
          await api.post('saveDividend', {
            divId: isEdit ? dv.divId : '',
            member: fd.get('member'),
            symbol: String(fd.get('symbol')).trim(),
            name: String(fd.get('name')).trim(),
            currency: fd.get('currency'),
            exDivDate: fd.get('exDivDate'),
            payDate: fd.get('payDate'),
            stage: fd.get('stage'),
            dpsOriginal: Number(fd.get('dpsOriginal')),
            eligibleShares: Number(fd.get('eligibleShares')),
            div54cRatio: Number(fd.get('div54cRatio')),
            wireFeeTwd: Number(fd.get('wireFeeTwd')),
            foreignTaxOriginal: Number(fd.get('foreignTaxOriginal')),
            status: fd.get('status')
          });
          closeModal();
          showToast('配息紀錄已儲存', 'success');
          await loadBootstrap();
        });
      });
    });
  }

  function openConfirmDividendModal(dv) {
    var fxRate = calc.getLatestFx(dv.currency, state.raw.settings);
    var ratioVal = dv.div54cRatio !== undefined ? dv.div54cRatio : (dv.currency === 'TWD' ? 100 : 0);
    var html = '<form id="div-confirm-form" class="stack-md">' +
      '<div class="alert-box alert-info">確認後系統將自動寫入一筆「現金股利」至交易流水（帶關聯 ID 防止重複入帳）。調整 54C 比例或稅費時將自動重算實領金額，亦可直接微調實領金額。</div>' +
      '<div class="form-grid">' +
        '<div class="field"><label>股利所得(54C)比例(%)</label><input id="dc-54c" type="number" step="0.01" min="0" max="100" value="' + views.escapeHtml(ratioVal) + '" /></div>' +
        '<div class="field"><label>二代健保扣繳（NT$）</label><input id="dc-nhi" type="number" step="1" min="0" value="' + views.escapeHtml(dv.nhiFeeTwd || 0) + '" /></div>' +
        '<div class="field"><label>海外預扣稅（' + views.escapeHtml(dv.currency) + '）</label><input id="dc-ftax" type="number" step="0.01" min="0" value="' + views.escapeHtml(dv.foreignTaxOriginal || 0) + '" /></div>' +
        '<div class="field"><label>跨行匯費（NT$）</label><input id="dc-wire" type="number" step="1" value="' + views.escapeHtml(dv.wireFeeTwd) + '" required /></div>' +
        '<div class="field"><label>入帳匯率（對台幣）</label><input id="dc-div-fx" type="number" step="0.0001" value="' + fxRate + '" required /></div>' +
        '<div class="field"><label>實領金額（' + views.escapeHtml(dv.currency) + '）</label><input id="dc-net" type="number" step="0.01" value="' + views.escapeHtml(dv.actualNetOriginal) + '" required /></div>' +
      '</div>' +
      '<button id="btn-submit-div-paid" type="submit" class="btn btn-success btn-block">✅ 確認已入帳並同步流水</button>' +
    '</form>';

    openModal('確認配息入帳：' + dv.symbol + ' ' + dv.name, html, function (body) {
      var c54El = qs('#dc-54c', body);
      var nhiEl = qs('#dc-nhi', body);
      var ftaxEl = qs('#dc-ftax', body);
      var wireEl = qs('#dc-wire', body);
      var fxEl = qs('#dc-div-fx', body);
      var netEl = qs('#dc-net', body);

      function recalcNetFromDeductions(recomputeNhi) {
        var fx = Number(fxEl.value || 1);
        var gross = Number(dv.grossOriginal || 0);
        if (recomputeNhi && dv.currency === 'TWD') {
          var ratio = Math.min(100, Math.max(0, Number(c54El.value || 0)));
          var inc = gross * fx * (ratio / 100);
          var thres = Number(state.raw.settings.divParams.nhiThresholdTwd || 20000);
          var rate = Number(state.raw.settings.divParams.nhiRate || 0.0211);
          nhiEl.value = String(inc >= thres ? Math.round(inc * rate) : 0);
        }
        var net = Math.max(0, gross - (Number(wireEl.value || 0) / fx) - (Number(nhiEl.value || 0) / fx) - Number(ftaxEl.value || 0));
        netEl.value = String(calc.roundNum(net, 2));
      }

      c54El.addEventListener('input', function () { recalcNetFromDeductions(true); });
      [nhiEl, ftaxEl, wireEl, fxEl].forEach(function (el) {
        el.addEventListener('input', function () { recalcNetFromDeductions(false); });
      });

      qs('#div-confirm-form', body).addEventListener('submit', async function (e) {
        e.preventDefault();
        var btn = qs('#btn-submit-div-paid', body);
        await api.withButtonLock(btn, '儲存中...', async function () {
          await api.post('confirmDividendPaid', {
            divId: dv.divId,
            div54cRatio: Number(c54El.value || 0),
            nhiFeeTwd: Number(nhiEl.value || 0),
            foreignTaxOriginal: Number(ftaxEl.value || 0),
            wireFeeTwd: Number(wireEl.value || 0),
            actualFxRate: Number(fxEl.value || 1),
            actualNetOriginal: Number(netEl.value || 0)
          });
          closeModal();
          showToast('配息已確認入帳並同步交易流水！', 'success');
          await loadBootstrap();
        });
      });
    });
  }

  function bindSettingsEvents(container) {
    var syncSettingsBtn = qs('#btn-settings-sync-market', container);
    if (syncSettingsBtn) {
      syncSettingsBtn.addEventListener('click', function () {
        runSyncMarket(syncSettingsBtn);
      });
    }

    qs('#btn-add-quote', container).addEventListener('click', function () {
      var catOpts = (cfg.ASSET_CATEGORIES || []).map(function (c) {
        return '<option value="' + views.escapeHtml(c) + '">' + views.escapeHtml(c) + '</option>';
      }).join('');
      var curOpts = (cfg.CURRENCIES || []).map(function (c) {
        return '<option value="' + views.escapeHtml(c) + '">' + views.escapeHtml(c) + '</option>';
      }).join('');
      var html = '<form id="add-quote-form" class="stack-md">' +
        '<div class="form-grid">' +
          '<div class="field"><label>標的代號</label><input name="symbol" required placeholder="例：0056 / 2330 / VOO" /></div>' +
          '<div class="field"><label>標的名稱</label><input name="name" placeholder="留空將於同步現價時自動抓取" /></div>' +
          '<div class="field"><label>資產類別</label><select name="assetCategory">' + catOpts + '</select></div>' +
          '<div class="field"><label>幣別</label><select name="currency">' + curOpts + '</select></div>' +
          '<div class="field"><label>市場別</label><select name="market"><option value="TWSE">TWSE (上市)</option><option value="TPEX">TPEX (上櫃)</option><option value="US">US (美股)</option><option value="FUND">FUND (基金爬蟲)</option></select></div>' +
          '<div class="field"><label>基金代碼／查詢來源</label><input name="fundSource" placeholder="貼 AnueFund 網址或基金代碼（選填）" /></div>' +
          '<div class="field"><label>初始現價（原幣）</label><input name="price" type="number" step="0.0001" value="0" /></div>' +
        '</div>' +
        '<button id="btn-submit-quote" type="submit" class="btn btn-primary btn-block">💾 新增標的</button>' +
      '</form>';

      openModal('新增標的現價', html, function (body) {
        qs('#add-quote-form', body).addEventListener('submit', async function (e) {
          e.preventDefault();
          var btn = qs('#btn-submit-quote', body);
          var fd = new FormData(e.target);
          await api.withButtonLock(btn, '儲存中...', async function () {
            await api.post('saveQuote', {
              symbol: String(fd.get('symbol')).trim(),
              name: String(fd.get('name')).trim(),
              assetCategory: fd.get('assetCategory'),
              currency: fd.get('currency'),
              market: fd.get('market'),
              fundSource: String(fd.get('fundSource') || '').trim(),
              price: Number(fd.get('price') || 0),
              fetchStatus: '待同步'
            });
            closeModal();
            showToast('標的已新增', 'success');
            await loadBootstrap();
          });
        });
      });
    });

    qsa('[data-quote-save]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var sym = btn.getAttribute('data-quote-save');
        var q = (state.raw.quotes || []).find(function (item) { return item.symbol === sym; });
        if (!q) return;
        var priceInput = qs('[data-q-price="' + sym + '"]', container);
        var srcInput = qs('[data-q-source="' + sym + '"]', container);
        await api.withButtonLock(btn, '儲存中...', async function () {
          await api.post('saveQuote', Object.assign({}, q, {
            price: Number(priceInput.value || 0),
            fundSource: String(srcInput.value || '').trim(),
            fetchStatus: '手動鎖定'
          }));
          showToast(sym + ' 現價與來源已儲存', 'success');
          await loadBootstrap();
        });
      });
    });

    qsa('[data-quote-unlock]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var sym = btn.getAttribute('data-quote-unlock');
        var q = (state.raw.quotes || []).find(function (item) { return item.symbol === sym; });
        if (!q) return;
        await api.withButtonLock(btn, '處理中...', async function () {
          await api.post('saveQuote', Object.assign({}, q, { fetchStatus: '待同步' }));
          showToast(sym + ' 已恢復自動抓取', 'success');
          await loadBootstrap();
        });
      });
    });

    qsa('[data-quote-delete]', container).forEach(function (btn) {
      btn.addEventListener('click', async function () {
        var sym = btn.getAttribute('data-quote-delete');
        if (!window.confirm('確定刪除標的「' + sym + '」的現價追蹤紀錄嗎？（不會刪除既有交易流水）')) return;
        await api.withButtonLock(btn, '刪除中...', async function () {
          await api.post('deleteQuote', { symbol: sym });
          showToast('已刪除標的 ' + sym, 'success');
          await loadBootstrap();
        });
      });
    });

    qs('#fx-form', container).addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = qs('#btn-save-fx', container);
      await api.withButtonLock(btn, '儲存中...', async function () {
        await api.post('saveSettings', {
          fx: {
            usdTwd: Number(qs('#fx-usd', container).value),
            cnyTwd: Number(qs('#fx-cny', container).value),
            zarTwd: Number(qs('#fx-zar', container).value),
            updatedAt: new Date().toISOString().slice(0, 19).replace('T', ' ')
          }
        });
        showToast('即時匯率已儲存', 'success');
        await loadBootstrap();
      });
    });

    qs('#btn-add-account', container).addEventListener('click', function () {
      var tbody = qs('#accounts-form tbody', container);
      var idx = qsa('[data-acc-row]', tbody).length;
      var otherNum = Math.max(1, idx - 1);
      var tr = document.createElement('tr');
      tr.setAttribute('data-acc-row', String(idx));
      tr.innerHTML = '<td><input type="hidden" data-acc-id="' + idx + '" value="ACC_' + (idx + 1) + '" />' +
        '<input type="text" class="input-inline" data-acc-name="' + idx + '" value="其它帳戶' + otherNum + '" required /></td>' +
        '<td><select class="input-inline" data-acc-status="' + idx + '"><option value="啟用" selected>啟用</option><option value="停用">停用</option></select></td>' +
        '<td><input type="number" step="1" class="input-inline" data-acc-twd="' + idx + '" value="0" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-usd="' + idx + '" value="0" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-cny="' + idx + '" value="0" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-zar="' + idx + '" value="0" /></td>' +
        '<td><input type="text" class="input-inline" data-acc-note="' + idx + '" value="" /></td>';
      tbody.appendChild(tr);
    });

    qs('#accounts-form', container).addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = qs('#btn-save-accounts', container);
      var accounts = qsa('[data-acc-row]', container).map(function (row) {
        var idx = row.getAttribute('data-acc-row');
        return {
          id: qs('[data-acc-id="' + idx + '"]', row).value,
          name: qs('[data-acc-name="' + idx + '"]', row).value.trim(),
          status: qs('[data-acc-status="' + idx + '"]', row).value,
          initialCashTwd: Number(qs('[data-acc-twd="' + idx + '"]', row).value || 0),
          initialCashUsd: Number(qs('[data-acc-usd="' + idx + '"]', row).value || 0),
          initialCashCny: Number(qs('[data-acc-cny="' + idx + '"]', row).value || 0),
          initialCashZar: Number(qs('[data-acc-zar="' + idx + '"]', row).value || 0),
          note: qs('[data-acc-note="' + idx + '"]', row).value.trim()
        };
      });
      await api.withButtonLock(btn, '儲存中...', async function () {
        await api.post('saveSettings', { accounts: accounts });
        showToast('成員帳戶與現金池已儲存', 'success');
        await loadBootstrap();
      });
    });

    qs('#fee-rules-form', container).addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = qs('#btn-save-fees', container);
      var feeRules = qsa('[data-fee-row]', container).map(function (row) {
        var idx = row.getAttribute('data-fee-row');
        return {
          category: qs('[data-fee-cat="' + idx + '"]', row).value,
          buyFeeRate: Number(qs('[data-fee-buy="' + idx + '"]', row).value || 0),
          sellFeeRate: Number(qs('[data-fee-sell="' + idx + '"]', row).value || 0),
          discount: Number(qs('[data-fee-disc="' + idx + '"]', row).value || 1),
          minFee: Number(qs('[data-fee-min="' + idx + '"]', row).value || 0),
          sellTaxRate: Number(qs('[data-fee-tax="' + idx + '"]', row).value || 0),
          region: qs('[data-fee-reg="' + idx + '"]', row).value.trim()
        };
      });
      var divParams = {
        wireFeeTwd: Number(qs('#param-wire-fee', container).value || 10),
        nhiThresholdTwd: Number(qs('#param-nhi-threshold', container).value || 20000),
        nhiRate: Number(qs('#param-nhi-rate', container).value || 0.0211),
        usWithholdingTaxRate: Number(qs('#param-us-tax', container).value || 0.3)
      };
      await api.withButtonLock(btn, '儲存中...', async function () {
        await api.post('saveSettings', { feeRules: feeRules, divParams: divParams });
        showToast('費率與配息參數已儲存', 'success');
        await loadBootstrap();
      });
    });
  }

  async function runSyncMarket(btn) {
    await api.withButtonLock(btn, '同步中...', async function () {
      try {
        var res = await api.post('syncMarketData', {});
        state.alerts.failedQuotes = res.failed || [];
        await loadBootstrap();
        if (state.alerts.failedQuotes.length > 0) {
          showToast('同步完成，但有 ' + state.alerts.failedQuotes.length + ' 檔抓取失敗，請手動更新現價', 'warn');
        } else {
          showToast('最新現價與匯率同步完成（更新 ' + (res.updatedCount || 0) + ' 檔）', 'success');
        }
      } catch (err) {
        showToast('同步失敗：' + err.message, 'error');
      }
    });
  }

  /* ==================== 全域啟動與事件綁定 ==================== */

  function init() {
    api.setUnauthorizedHandler(function (msg) {
      charts.destroyAll();
      showLoginScreen(msg);
    });

    var apiInput = qs('#api-url-input');
    if (apiInput) apiInput.value = api.getApiUrl();

    qs('#btn-save-api-url').addEventListener('click', function () {
      var val = api.setApiUrl(apiInput.value);
      showToast(val ? 'GAS API 網址已儲存' : '已清除自訂 API 網址', 'success');
    });

    qs('#login-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var btn = qs('#btn-login');
      var errBox = qs('#login-error');
      errBox.classList.add('hidden');
      var pwd = qs('#login-password').value;
      var remember = qs('#login-remember').checked;

      await api.withButtonLock(btn, '驗證中...', async function () {
        try {
          await api.login(pwd, remember);
          qs('#login-password').value = '';
          showAppShell(false);
          await loadBootstrap();
        } catch (err) {
          errBox.textContent = err.message || '登入失敗';
          errBox.classList.remove('hidden');
        }
      });
    });

    qs('#btn-demo-mode').addEventListener('click', async function () {
      api.enterDemoMode();
      showAppShell(true);
      await loadBootstrap();
      showToast('已進入示範模式，所有異動僅存於本機瀏覽器', 'warn');
    });

    qs('#btn-logout').addEventListener('click', function () {
      api.clearSession();
      charts.destroyAll();
      showLoginScreen('');
    });

    var mfBtn = qs('#btn-member-filter');
    var mfMenu = qs('#member-filter-menu');
    var mfWrap = qs('#member-filter-wrap');
    if (mfBtn && mfMenu && mfWrap) {
      mfBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        var isHidden = mfMenu.classList.toggle('hidden');
        mfBtn.setAttribute('aria-expanded', String(!isHidden));
      });
      mfMenu.addEventListener('click', function (e) { e.stopPropagation(); });
      document.addEventListener('click', function (e) {
        if (!mfWrap.contains(e.target)) {
          mfMenu.classList.add('hidden');
          mfBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    qsa('.tab-btn, .mobile-nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    qs('#btn-sync-market').addEventListener('click', function (e) {
      runSyncMarket(e.currentTarget);
    });

    qs('#btn-alerts').addEventListener('click', function () {
      var fq = state.alerts.failedQuotes || [];
      var ma = state.alerts.missingAnnouncements || [];
      var html = '';
      if (fq.length > 0) {
        html += '<div class="alert-box alert-error mb-md"><strong>⚠️ 現價／基金淨值抓取失敗（' + fq.length + ' 檔）</strong>' +
          fq.map(function (f) { return '<div class="mt-xs">• <strong>' + views.escapeHtml(f.symbol) + ' ' + views.escapeHtml(f.name) + '</strong>：' + views.escapeHtml(f.reason) + '</div>'; }).join('') +
          '<button id="modal-go-settings" type="button" class="btn btn-primary btn-sm mt-sm">前往手動更新現價</button></div>';
      }
      if (ma.length > 0) {
        html += '<div class="alert-box alert-warn"><strong>ℹ️ 查無公開除息公告提醒（' + ma.length + ' 檔）</strong>' +
          ma.map(function (m) { return '<div class="mt-xs">• <strong>' + views.escapeHtml(m.symbol) + ' ' + views.escapeHtml(m.name) + '</strong>：' + views.escapeHtml(m.reason) + '</div>'; }).join('') +
          '<button id="modal-go-dividends" type="button" class="btn btn-secondary btn-sm mt-sm">前往配息追蹤確認</button></div>';
      }
      openModal('系統提醒清單', html || '<p class="muted">目前無異常提醒</p>', function (body) {
        var gs = qs('#modal-go-settings', body);
        var gd = qs('#modal-go-dividends', body);
        if (gs) gs.addEventListener('click', function () { closeModal(); switchTab('settings'); });
        if (gd) gd.addEventListener('click', function () { closeModal(); switchTab('dividends'); });
      });
    });

    qs('#modal-close').addEventListener('click', closeModal);
    qs('#modal-backdrop').addEventListener('click', function (e) {
      if (e.target === qs('#modal-backdrop')) closeModal();
    });

    // 自動恢復 30 天有效登入
    var session = api.getSession();
    if (session && session.token) {
      showAppShell(Boolean(session.isDemo));
      loadBootstrap().catch(function (err) {
        showLoginScreen(err.message);
      });
    } else {
      showLoginScreen('');
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})();
