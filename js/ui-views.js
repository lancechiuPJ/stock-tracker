(function (root) {
  var cfg = root.APP_CONFIG || (typeof require === 'function' ? require('./config.js') : {});
  var calc = root.StockCalc || (typeof require === 'function' ? require('./calculator.js') : {});

  function escapeHtml(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pnlClass(val) {
    var n = Number(val || 0);
    if (n > 0) return 'text-up';
    if (n < 0) return 'text-down';
    return '';
  }

  function formatSignedMoney(val, currency) {
    var n = Number(val || 0);
    var formatted = calc.formatMoney(Math.abs(n), currency || 'TWD');
    if (n > 0) return '+' + formatted;
    if (n < 0) return '-' + formatted;
    return formatted;
  }

  function formatCashPoolTooltip(poolObj) {
    var p = poolObj || { TWD: 0, USD: 0, CNY: 0, ZAR: 0 };
    return 'TWD ' + calc.formatNumber(p.TWD || 0, 0) +
      ' ｜ USD ' + calc.formatNumber(p.USD || 0, 2) +
      ' ｜ CNY ' + calc.formatNumber(p.CNY || 0, 2) +
      ' ｜ ZAR ' + calc.formatNumber(p.ZAR || 0, 2);
  }

  function isMemberInState(memberName, state) {
    var filterVal = (state && state.selectedMembers !== undefined) ? state.selectedMembers : (state && state.filterMember);
    var set = calc.normalizeMemberFilter(filterVal);
    return calc.isMemberSelected(memberName, set);
  }

  /* ==================== 1. 總覽看板 ==================== */

  function renderDashboard(container, state, portfolio, divMatrix) {
    var sum = portfolio.summary;
    var cash = sum.cashPool;
    var memberRows = portfolio.filteredMemberSummaries || portfolio.memberSummaries || [];
    var memberTotal = portfolio.filteredMemberTotal || {
      initialEquivTwd: 0,
      remainingEquivTwd: 0,
      holdingCostTwd: 0,
      marketValueTwd: 0,
      unrealizedPnlTwd: 0,
      realizedTotalPnlTwd: 0,
      totalPnlInclDivTwd: 0
    };

    var kpiHtml = '<div class="kpi-grid">' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">持股投入總成本</div>' +
        '<div class="kpi-value">' + escapeHtml(calc.formatMoney(sum.totalCostTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub">依成交匯率鎖定台幣成本</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">目前持股總市值</div>' +
        '<div class="kpi-value">' + escapeHtml(calc.formatMoney(sum.totalMarketValueTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub">USD ' + escapeHtml(state.raw.settings.fx.usdTwd) + ' / CNY ' + escapeHtml(state.raw.settings.fx.cnyTwd) + ' / ZAR ' + escapeHtml(state.raw.settings.fx.zarTwd || 1.75) + '</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">未實現損益（含預扣稅費）</div>' +
        '<div class="kpi-value ' + pnlClass(sum.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(sum.unrealizedPnlTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub">已預估賣出手續費與證交稅</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">已實現損益（含已領股利）</div>' +
        '<div class="kpi-value ' + pnlClass(sum.realizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(sum.realizedPnlTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub">價差 ' + escapeHtml(formatSignedMoney(sum.realizedPricePnlTwd, 'TWD')) + ' / 股利 ' + escapeHtml(calc.formatMoney(sum.paidDividendTwd, 'TWD')) + '</div>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<div class="kpi-label">含息總損益與報酬率</div>' +
        '<div class="kpi-value ' + pnlClass(sum.totalPnlInclDivTwd) + '">' + escapeHtml(formatSignedMoney(sum.totalPnlInclDivTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub ' + pnlClass(sum.totalReturnPct) + '">報酬率 ' + escapeHtml(calc.formatPct(sum.totalReturnPct)) + '</div>' +
      '</div>' +
      '<div class="kpi-card" title="' + escapeHtml(formatCashPoolTooltip(cash.remaining)) + '">' +
        '<div class="kpi-label">剩餘可再買入總額（NT$）</div>' +
        '<div class="kpi-value ' + (cash.remainingEquivTwd < 0 ? 'text-warn' : '') + '">' + escapeHtml(calc.formatMoney(cash.remainingEquivTwd, 'TWD')) + '</div>' +
        '<div class="kpi-sub">四幣別折算台幣合計（懸停看原幣明細）</div>' +
      '</div>' +
    '</div>';

    var catListHtml = (portfolio.byCategory || []).map(function (c) {
      return '<div class="row-between" style="font-size:12px;padding:3px 0;border-bottom:1px dashed #f1f5f9;">' +
        '<span>' + escapeHtml(c.label) + '</span>' +
        '<span class="num">' + escapeHtml(calc.formatMoney(c.marketValueTwd, 'TWD')) + ' (' + escapeHtml(c.pctByValue) + '%)</span>' +
      '</div>';
    }).join('') || '<p class="muted">尚無持股資料</p>';

    var regListHtml = (portfolio.byRegion || []).map(function (r) {
      return '<div class="row-between" style="font-size:12px;padding:3px 0;border-bottom:1px dashed #f1f5f9;">' +
        '<span>' + escapeHtml(r.label) + '</span>' +
        '<span class="num">' + escapeHtml(calc.formatMoney(r.marketValueTwd, 'TWD')) + ' (' + escapeHtml(r.pctByValue) + '%)</span>' +
      '</div>';
    }).join('') || '<p class="muted">尚無持股資料</p>';

    var chartsHtml = '<div class="charts-grid">' +
      '<div class="card">' +
        '<h3 class="card-title">📊 資產類別結構</h3>' +
        '<div class="chart-box"><canvas id="chart-category"></canvas></div>' +
        '<div class="mt-sm">' + catListHtml + '</div>' +
      '</div>' +
      '<div class="card">' +
        '<h3 class="card-title">🌏 投資區域分佈</h3>' +
        '<div class="chart-box"><canvas id="chart-region"></canvas></div>' +
        '<div class="mt-sm">' + regListHtml + '</div>' +
      '</div>' +
    '</div>';

    // 成員帳戶分類統計表（僅列已選成員＋合計列，金額統一台幣呈現）
    var memberTableRows = memberRows.map(function (m) {
      var cp = m.cashPool;
      return '<tr>' +
        '<td><strong>' + escapeHtml(m.member) + '</strong></td>' +
        '<td class="num" title="' + escapeHtml(formatCashPoolTooltip(cp.initial)) + '">' + escapeHtml(calc.formatMoney(cp.initialEquivTwd, 'TWD')) + '</td>' +
        '<td class="num" title="' + escapeHtml(formatCashPoolTooltip(cp.remaining)) + '"><strong>' + escapeHtml(calc.formatMoney(cp.remainingEquivTwd, 'TWD')) + '</strong></td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(m.holdingCostTwd, 'TWD')) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(m.marketValueTwd, 'TWD')) + '</td>' +
        '<td class="num ' + pnlClass(m.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(m.unrealizedPnlTwd, 'TWD')) + '</td>' +
        '<td class="num ' + pnlClass(m.realizedTotalPnlTwd) + '">' + escapeHtml(formatSignedMoney(m.realizedTotalPnlTwd, 'TWD')) + '</td>' +
        '<td class="num ' + pnlClass(m.totalPnlInclDivTwd) + '">' + escapeHtml(formatSignedMoney(m.totalPnlInclDivTwd, 'TWD')) + '</td>' +
      '</tr>';
    }).join('');

    var memberTotalRowHtml = memberRows.length > 0
      ? '<tr style="background:#f8fafc;font-weight:700;">' +
          '<td>已選帳戶合計（' + memberRows.length + ' 戶）</td>' +
          '<td class="num">' + escapeHtml(calc.formatMoney(memberTotal.initialEquivTwd, 'TWD')) + '</td>' +
          '<td class="num">' + escapeHtml(calc.formatMoney(memberTotal.remainingEquivTwd, 'TWD')) + '</td>' +
          '<td class="num">' + escapeHtml(calc.formatMoney(memberTotal.holdingCostTwd, 'TWD')) + '</td>' +
          '<td class="num">' + escapeHtml(calc.formatMoney(memberTotal.marketValueTwd, 'TWD')) + '</td>' +
          '<td class="num ' + pnlClass(memberTotal.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(memberTotal.unrealizedPnlTwd, 'TWD')) + '</td>' +
          '<td class="num ' + pnlClass(memberTotal.realizedTotalPnlTwd) + '">' + escapeHtml(formatSignedMoney(memberTotal.realizedTotalPnlTwd, 'TWD')) + '</td>' +
          '<td class="num ' + pnlClass(memberTotal.totalPnlInclDivTwd) + '">' + escapeHtml(formatSignedMoney(memberTotal.totalPnlInclDivTwd, 'TWD')) + '</td>' +
        '</tr>'
      : '';

    var memberMobileCards = memberRows.map(function (m) {
      var cp = m.cashPool;
      return '<div class="m-card">' +
        '<div class="row-between"><strong>' + escapeHtml(m.member) + '</strong>' +
        '<span class="' + pnlClass(m.totalPnlInclDivTwd) + '">含息 ' + escapeHtml(formatSignedMoney(m.totalPnlInclDivTwd, 'TWD')) + '</span></div>' +
        '<div class="m-card-grid">' +
          '<div title="' + escapeHtml(formatCashPoolTooltip(cp.initial)) + '"><span class="m-card-label">原投入現金（NT$）</span>' + escapeHtml(calc.formatMoney(cp.initialEquivTwd, 'TWD')) + '</div>' +
          '<div title="' + escapeHtml(formatCashPoolTooltip(cp.remaining)) + '"><span class="m-card-label">剩餘可買（NT$）</span><strong>' + escapeHtml(calc.formatMoney(cp.remainingEquivTwd, 'TWD')) + '</strong></div>' +
          '<div><span class="m-card-label">持股成本</span>' + escapeHtml(calc.formatMoney(m.holdingCostTwd, 'TWD')) + '</div>' +
          '<div><span class="m-card-label">目前市值</span>' + escapeHtml(calc.formatMoney(m.marketValueTwd, 'TWD')) + '</div>' +
          '<div><span class="m-card-label">未實現損益</span><span class="' + pnlClass(m.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(m.unrealizedPnlTwd, 'TWD')) + '</span></div>' +
          '<div><span class="m-card-label">已實現(含息)</span><span class="' + pnlClass(m.realizedTotalPnlTwd) + '">' + escapeHtml(formatSignedMoney(m.realizedTotalPnlTwd, 'TWD')) + '</span></div>' +
        '</div>' +
      '</div>';
    }).join('');

    var memberCardHtml = '<div class="card">' +
      '<h3 class="card-title">👨‍👩‍👧 成員帳戶分類統計表（統一以台幣 NT$ 呈現，懸停金額可看四幣別明細）</h3>' +
      '<div class="table-wrap responsive-hide-mobile">' +
        '<table class="data-table">' +
          '<thead><tr><th>成員帳戶</th><th class="num">原投入現金(NT$)</th><th class="num">剩餘可再買入(NT$)</th><th class="num">持股成本</th><th class="num">目前市值</th><th class="num">未實現損益</th><th class="num">已實現(含息)</th><th class="num">含息總損益</th></tr></thead>' +
          '<tbody>' + (memberTableRows ? (memberTableRows + memberTotalRowHtml) : '<tr><td colspan="8" class="muted">請勾選至少一個帳戶</td></tr>') + '</tbody>' +
        '</table>' +
      '</div>' +
      '<div class="mobile-cards responsive-show-mobile">' + (memberMobileCards || '<p class="muted">請勾選至少一個帳戶</p>') + '</div>' +
    '</div>';

    // 每月各帳戶可領股息矩陣
    var currentYr = new Date().getFullYear();
    var yearsSet = {};
    yearsSet[String(currentYr)] = true;
    (state.raw.dividends || []).forEach(function (d) {
      var dr = d.payDate || d.exDivDate;
      if (dr && dr.length >= 4) yearsSet[dr.slice(0, 4)] = true;
    });
    var yearOptions = Object.keys(yearsSet).sort().reverse().map(function (y) {
      return '<option value="' + escapeHtml(y) + '"' + (String(state.divMatrixOpts.year) === y ? ' selected' : '') + '>' + escapeHtml(y) + ' 年</option>';
    }).join('');

    var monthHeaders = '';
    for (var mIdx = 1; mIdx <= 12; mIdx++) monthHeaders += '<th class="num">' + mIdx + '月</th>';

    var divRowsHtml = (divMatrix.rows || []).map(function (r) {
      var cells = r.months.map(function (val, idx) {
        var hasItems = r.itemsByMonth[idx] && r.itemsByMonth[idx].length > 0;
        if (hasItems) {
          return '<td class="num cell-clickable" data-div-cell="' + escapeHtml(r.member + '||' + idx) + '">' + escapeHtml(calc.formatNumber(val, 0)) + '</td>';
        }
        return '<td class="num muted">0</td>';
      }).join('');
      return '<tr><td><strong>' + escapeHtml(r.member) + '</strong></td>' + cells + '<td class="num"><strong>' + escapeHtml(calc.formatMoney(r.yearTotal, 'TWD')) + '</strong></td></tr>';
    }).join('');

    var totalCells = (divMatrix.monthlyTotals || []).map(function (v) {
      return '<td class="num"><strong>' + escapeHtml(calc.formatNumber(v, 0)) + '</strong></td>';
    }).join('');

    var divMatrixHtml = '<div class="card">' +
      '<div class="row-between mb-sm">' +
        '<h3 class="card-title" style="margin:0;">💵 每月各帳戶可領股息彙總（NT$）</h3>' +
        '<div class="row-gap">' +
          '<select id="div-matrix-year" class="input-inline">' + yearOptions + '</select>' +
          '<select id="div-matrix-scope" class="input-inline">' +
            '<option value="ALL"' + (state.divMatrixOpts.scope === 'ALL' ? ' selected' : '') + '>全部可領（已入帳＋待入帳）</option>' +
            '<option value="PAID"' + (state.divMatrixOpts.scope === 'PAID' ? ' selected' : '') + '>僅已入帳</option>' +
            '<option value="PENDING"' + (state.divMatrixOpts.scope === 'PENDING' ? ' selected' : '') + '>僅待入帳</option>' +
          '</select>' +
          '<select id="div-matrix-basis" class="input-inline">' +
            '<option value="PAY_DATE"' + (state.divMatrixOpts.dateBasis === 'PAY_DATE' ? ' selected' : '') + '>依發放日月份</option>' +
            '<option value="EX_DIV_DATE"' + (state.divMatrixOpts.dateBasis === 'EX_DIV_DATE' ? ' selected' : '') + '>依除息日月份</option>' +
          '</select>' +
        '</div>' +
      '</div>' +
      '<div class="chart-box mb-md"><canvas id="chart-dividends"></canvas></div>' +
      '<div class="table-wrap">' +
        '<table class="data-table">' +
          '<thead><tr><th>帳戶</th>' + monthHeaders + '<th class="num">全年合計</th></tr></thead>' +
          '<tbody>' +
            divRowsHtml +
            '<tr style="background:#f8fafc;"><td><strong>全帳戶合計</strong></td>' + totalCells + '<td class="num text-up"><strong>' + escapeHtml(calc.formatMoney(divMatrix.grandTotal, 'TWD')) + '</strong></td></tr>' +
          '</tbody>' +
        '</table>' +
      '</div>' +
      '<p class="hint-text mt-xs">💡 點擊表格中有金額的月份儲存格，可展開該月各檔配息明細。</p>' +
    '</div>';

    container.innerHTML = kpiHtml + chartsHtml + memberCardHtml + divMatrixHtml;
  }

  /* ==================== 2. 持股盈虧 ==================== */

  function renderHoldings(container, state, portfolio) {
    var search = String(state.holdingsSearch || '').trim().toLowerCase();
    var sortBy = state.holdingsSort || 'value';
    var list = (portfolio.holdings || []).filter(function (h) {
      if (!search) return true;
      return h.symbol.toLowerCase().indexOf(search) !== -1 || h.name.toLowerCase().indexOf(search) !== -1;
    });

    list.sort(function (a, b) {
      if (sortBy === 'unrealized') return b.unrealizedPnlTwd - a.unrealizedPnlTwd;
      if (sortBy === 'returnPct') return b.totalReturnPct - a.totalReturnPct;
      if (sortBy === 'weight') return b.weightByValuePct - a.weightByValuePct;
      return b.marketValueTwd - a.marketValueTwd;
    });

    var toolbar = '<div class="card mb-md">' +
      '<div class="row-between">' +
        '<h3 class="card-title" style="margin:0;">💼 持股與盈虧明細（加權平均成本）</h3>' +
        '<div class="row-gap">' +
          '<input id="holdings-search" class="input-inline" type="search" placeholder="搜尋代號或名稱..." value="' + escapeHtml(state.holdingsSearch || '') + '" />' +
          '<select id="holdings-sort" class="input-inline">' +
            '<option value="value"' + (sortBy === 'value' ? ' selected' : '') + '>依市值由高到低</option>' +
            '<option value="unrealized"' + (sortBy === 'unrealized' ? ' selected' : '') + '>依未實現損益</option>' +
            '<option value="returnPct"' + (sortBy === 'returnPct' ? ' selected' : '') + '>依含息報酬率</option>' +
            '<option value="weight"' + (sortBy === 'weight' ? ' selected' : '') + '>依持股比重</option>' +
          '</select>' +
        '</div>' +
      '</div>' +
    '</div>';

    var tableRows = list.map(function (h) {
      var errBadge = h.fetchStatus === '抓取失敗－請手動更新'
        ? ' <span class="badge badge-danger">現價抓取失敗</span>' : '';
      var breakEvenBadge = h.isBreakEven ? ' <span class="badge badge-success">已回本</span>' : '';
      return '<tr>' +
        '<td><strong>' + escapeHtml(h.symbol) + '</strong> ' + escapeHtml(h.name) + errBadge + '<div class="hint-text">' + escapeHtml(h.assetCategory) + ' · ' + escapeHtml(h.currency) + '</div></td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(h.shares, 2)) + '</td>' +
        '<td class="num">' + escapeHtml(h.weightByValuePct) + '%</td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(h.avgCostExDivTwd, 'TWD')) + '<div class="hint-text">原幣 ' + escapeHtml(calc.formatNumber(h.avgCostOriginal, 2)) + '</div></td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(h.avgCostInclDivTwd, 'TWD')) + breakEvenBadge + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(h.currentPrice, 2)) + ' ' + escapeHtml(h.currency) + '</td>' +
        '<td class="num"><strong>' + escapeHtml(calc.formatMoney(h.marketValueTwd, 'TWD')) + '</strong></td>' +
        '<td class="num ' + pnlClass(h.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(h.unrealizedPnlTwd, 'TWD')) + '<div class="hint-text">' + escapeHtml(calc.formatPct(h.unrealizedReturnPct)) + '</div></td>' +
        '<td class="num ' + pnlClass(h.realizedTotalPnlTwd) + '">' + escapeHtml(formatSignedMoney(h.realizedTotalPnlTwd, 'TWD')) + '</td>' +
        '<td class="num ' + pnlClass(h.totalPnlInclDivTwd) + '"><strong>' + escapeHtml(formatSignedMoney(h.totalPnlInclDivTwd, 'TWD')) + '</strong><div class="hint-text">' + escapeHtml(calc.formatPct(h.totalReturnPct)) + '</div></td>' +
      '</tr>';
    }).join('');

    var mobileCards = list.map(function (h) {
      var errBadge = h.fetchStatus === '抓取失敗－請手動更新'
        ? ' <span class="badge badge-danger">現價失敗</span>' : '';
      var breakEvenBadge = h.isBreakEven ? ' <span class="badge badge-success">已回本</span>' : '';
      return '<div class="m-card">' +
        '<div class="row-between"><div><strong>' + escapeHtml(h.symbol) + ' ' + escapeHtml(h.name) + '</strong>' + errBadge + '</div>' +
        '<span class="' + pnlClass(h.totalPnlInclDivTwd) + '">' + escapeHtml(formatSignedMoney(h.totalPnlInclDivTwd, 'TWD')) + ' (' + escapeHtml(calc.formatPct(h.totalReturnPct)) + ')</span></div>' +
        '<div class="m-card-grid">' +
          '<div><span class="m-card-label">持有股數（比重 ' + escapeHtml(h.weightByValuePct) + '%）</span>' + escapeHtml(calc.formatNumber(h.shares, 2)) + '</div>' +
          '<div><span class="m-card-label">現價 / 市值(NT$)</span>' + escapeHtml(calc.formatNumber(h.currentPrice, 2)) + ' ' + escapeHtml(h.currency) + ' / ' + escapeHtml(calc.formatMoney(h.marketValueTwd, 'TWD')) + '</div>' +
          '<div><span class="m-card-label">不含息均價</span>' + escapeHtml(calc.formatMoney(h.avgCostExDivTwd, 'TWD')) + '</div>' +
          '<div><span class="m-card-label">含息均價</span>' + escapeHtml(calc.formatMoney(h.avgCostInclDivTwd, 'TWD')) + breakEvenBadge + '</div>' +
          '<div><span class="m-card-label">未實現損益</span><span class="' + pnlClass(h.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(h.unrealizedPnlTwd, 'TWD')) + '</span></div>' +
          '<div><span class="m-card-label">已實現(含股利)</span><span class="' + pnlClass(h.realizedTotalPnlTwd) + '">' + escapeHtml(formatSignedMoney(h.realizedTotalPnlTwd, 'TWD')) + '</span></div>' +
        '</div>' +
      '</div>';
    }).join('');

    container.innerHTML = toolbar +
      '<div class="card">' +
        '<div class="table-wrap responsive-hide-mobile">' +
          '<table class="data-table">' +
            '<thead><tr><th>標的</th><th class="num">股數</th><th class="num">比重</th><th class="num">不含息均價</th><th class="num">含息均價</th><th class="num">最新現價</th><th class="num">市值(NT$)</th><th class="num">未實現損益</th><th class="num">已實現(含息)</th><th class="num">含息總損益</th></tr></thead>' +
            '<tbody>' + (tableRows || '<tr><td colspan="10" class="muted">目前無符合條件之持股</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="mobile-cards responsive-show-mobile">' + (mobileCards || '<p class="muted">目前無符合條件之持股</p>') + '</div>' +
      '</div>';
  }

  /* ==================== 3. 交易流水 ==================== */

  function renderTransactions(container, state) {
    var settings = state.raw.settings;
    var quotes = state.raw.quotes || [];
    var activeAccounts = (settings.accounts || []).filter(function (a) { return a.status !== '停用'; });
    var memberOptions = (activeAccounts.length > 0 ? activeAccounts : settings.accounts).map(function (a) {
      return '<option value="' + escapeHtml(a.name) + '">' + escapeHtml(a.name) + '</option>';
    }).join('');

    var opOptions = (cfg.OP_TYPES || []).map(function (op) {
      return '<option value="' + escapeHtml(op) + '">' + escapeHtml(op) + '</option>';
    }).join('');

    var catOptions = (cfg.ASSET_CATEGORIES || []).concat(['現金']).map(function (c) {
      return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
    }).join('');

    var curOptions = (cfg.CURRENCIES || []).map(function (c) {
      return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>';
    }).join('');

    var datalistOpts = quotes.map(function (q) {
      return '<option value="' + escapeHtml(q.symbol) + '">' + escapeHtml(q.name) + ' (' + escapeHtml(q.assetCategory) + ')</option>';
    }).join('');

    var today = new Date().toISOString().slice(0, 10);

    var formHtml = '<div class="card mb-md">' +
      '<div class="row-between mb-sm">' +
        '<h3 id="tx-form-title" class="card-title" style="margin:0;">📝 新增交易／現金流水</h3>' +
        '<button id="btn-cancel-tx-edit" type="button" class="btn btn-ghost btn-xs hidden">取消編輯</button>' +
      '</div>' +
      '<form id="tx-form" class="stack-md">' +
        '<input id="tx-id" type="hidden" value="" />' +
        '<div class="form-grid">' +
          '<div class="field"><label for="tx-date">交易日期</label><input id="tx-date" type="date" value="' + today + '" required /></div>' +
          '<div class="field"><label for="tx-member">成員帳戶</label><select id="tx-member" required>' + memberOptions + '</select></div>' +
          '<div class="field"><label for="tx-op">操作類型</label><select id="tx-op" required>' + opOptions + '</select></div>' +
          '<div class="field"><label for="tx-symbol">標的代號</label><input id="tx-symbol" list="symbol-datalist" placeholder="例：2330 / 0050 / VOO" required /><datalist id="symbol-datalist">' + datalistOpts + '</datalist></div>' +
          '<div class="field"><label for="tx-name">標的名稱</label><input id="tx-name" type="text" placeholder="自動帶入或自填" /></div>' +
          '<div class="field"><label for="tx-category">資產類別</label><select id="tx-category">' + catOptions + '</select></div>' +
          '<div class="field"><label for="tx-currency">交易幣別</label><select id="tx-currency">' + curOptions + '</select></div>' +
          '<div class="field"><label for="tx-fx">交易匯率（對台幣）</label><input id="tx-fx" type="number" step="0.0001" min="0.0001" value="1" required /></div>' +
          '<div id="tx-shares-wrap" class="field"><label for="tx-shares">股數／單位數</label><input id="tx-shares" type="number" step="0.0001" min="0" value="1000" required /></div>' +
          '<div class="field"><label id="tx-price-label" for="tx-price">成交單價（原幣）</label><input id="tx-price" type="number" step="0.0001" min="0" value="0" required /></div>' +
          '<div class="field"><label for="tx-note">備註</label><input id="tx-note" type="text" placeholder="選填" /></div>' +
        '</div>' +
        '<div id="tx-preview-box" class="alert-box alert-info">請輸入股數與單價，系統將自動依資產類別試算手續費與證交稅。</div>' +
        '<details id="tx-fee-details" class="fee-tweak-details">' +
          '<summary>🔧 展開微調手續費與證交稅（已依參數自動帶入）</summary>' +
          '<div class="form-grid mt-sm">' +
            '<div class="field"><label for="tx-fee">手續費（原幣）</label><input id="tx-fee" type="number" step="0.01" min="0" value="0" /></div>' +
            '<div class="field"><label for="tx-tax">證交稅（原幣）</label><input id="tx-tax" type="number" step="0.01" min="0" value="0" /></div>' +
          '</div>' +
        '</details>' +
        '<div class="row-gap">' +
          '<button id="btn-save-tx" type="submit" class="btn btn-primary">💾 儲存交易紀錄</button>' +
        '</div>' +
      '</form>' +
    '</div>';

    // 流水明細清單
    var search = String(state.txSearch || '').trim().toLowerCase();
    var opFilter = state.txOpFilter || 'ALL';
    var txs = (state.raw.transactions || []).filter(function (t) {
      if (!isMemberInState(t.member, state)) return false;
      if (opFilter !== 'ALL' && t.opType !== opFilter) return false;
      if (search) {
        var hay = (t.symbol + ' ' + t.name + ' ' + t.note).toLowerCase();
        if (hay.indexOf(search) === -1) return false;
      }
      return true;
    }).slice().sort(function (a, b) {
      return String(b.tradeDate).localeCompare(String(a.tradeDate));
    });

    var opFilterOpts = '<option value="ALL">全部操作類型</option>' + (cfg.OP_TYPES || []).map(function (o) {
      return '<option value="' + escapeHtml(o) + '"' + (opFilter === o ? ' selected' : '') + '>' + escapeHtml(o) + '</option>';
    }).join('');

    var txRows = txs.map(function (t) {
      var tags = '';
      if (t.dcaPlanId) tags += ' <span class="badge badge-info">定期定額</span>';
      if (t.divId) tags += ' <span class="badge badge-success">配息同步</span>';
      return '<tr>' +
        '<td>' + escapeHtml(t.tradeDate) + '</td>' +
        '<td>' + escapeHtml(t.member) + '</td>' +
        '<td><strong>' + escapeHtml(t.symbol) + '</strong> ' + escapeHtml(t.name) + tags + '</td>' +
        '<td>' + escapeHtml(t.opType) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(t.shares, 2)) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(t.unitPrice, 2)) + ' ' + escapeHtml(t.currency) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(t.feeOriginal + t.taxOriginal, 2)) + '</td>' +
        '<td class="num ' + pnlClass(t.netTwd) + '"><strong>' + escapeHtml(formatSignedMoney(t.netTwd, 'TWD')) + '</strong><div class="hint-text">' + escapeHtml(formatSignedMoney(t.netOriginal, t.currency)) + '</div></td>' +
        '<td><div class="row-gap">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-tx-edit="' + escapeHtml(t.txId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-tx-delete="' + escapeHtml(t.txId) + '">刪除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    var txMobileCards = txs.map(function (t) {
      return '<div class="m-card">' +
        '<div class="row-between"><strong>' + escapeHtml(t.tradeDate) + ' · ' + escapeHtml(t.member) + ' · ' + escapeHtml(t.opType) + '</strong>' +
        '<span class="' + pnlClass(t.netTwd) + '">' + escapeHtml(formatSignedMoney(t.netTwd, 'TWD')) + '</span></div>' +
        '<div class="mt-xs"><strong>' + escapeHtml(t.symbol) + ' ' + escapeHtml(t.name) + '</strong></div>' +
        '<div class="m-card-grid">' +
          '<div><span class="m-card-label">股數 / 單價</span>' + escapeHtml(calc.formatNumber(t.shares, 2)) + ' × ' + escapeHtml(calc.formatNumber(t.unitPrice, 2)) + ' ' + escapeHtml(t.currency) + '</div>' +
          '<div><span class="m-card-label">手續費＋稅</span>' + escapeHtml(calc.formatNumber(t.feeOriginal + t.taxOriginal, 2)) + ' ' + escapeHtml(t.currency) + '</div>' +
        '</div>' +
        '<div class="row-gap mt-sm">' +
          '<button type="button" class="btn btn-secondary btn-xs" data-tx-edit="' + escapeHtml(t.txId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-tx-delete="' + escapeHtml(t.txId) + '">刪除</button>' +
        '</div>' +
      '</div>';
    }).join('');

    var listHtml = '<div class="card">' +
      '<div class="row-between mb-sm">' +
        '<h3 class="card-title" style="margin:0;">📜 交易流水明細（共 ' + txs.length + ' 筆）</h3>' +
        '<div class="row-gap">' +
          '<input id="tx-search" class="input-inline" type="search" placeholder="搜尋代號/名稱/備註..." value="' + escapeHtml(state.txSearch || '') + '" />' +
          '<select id="tx-op-filter" class="input-inline">' + opFilterOpts + '</select>' +
        '</div>' +
      '</div>' +
      '<div class="table-wrap responsive-hide-mobile">' +
        '<table class="data-table">' +
          '<thead><tr><th>日期</th><th>成員</th><th>標的</th><th>類型</th><th class="num">股數</th><th class="num">單價</th><th class="num">稅費</th><th class="num">淨收付(NT$)</th><th>操作</th></tr></thead>' +
          '<tbody>' + (txRows || '<tr><td colspan="9" class="muted">尚無符合條件之交易紀錄</td></tr>') + '</tbody>' +
        '</table>' +
      '</div>' +
      '<div class="mobile-cards responsive-show-mobile">' + (txMobileCards || '<p class="muted">尚無符合條件之交易紀錄</p>') + '</div>' +
    '</div>';

    container.innerHTML = formHtml + listHtml;
  }

  /* ==================== 4. 定期定額 ==================== */

  function renderDca(container, state, dcaList) {
    var duePlans = dcaList.filter(function (p) { return p.isDueThisMonth; });
    var dueHtml = '';
    if (duePlans.length > 0) {
      var dueItems = duePlans.map(function (p) {
        return '<div class="row-between" style="padding:8px 0;border-bottom:1px dashed #fde68a;">' +
          '<div><strong>' + escapeHtml(p.member) + '</strong> · ' + escapeHtml(p.symbol) + ' ' + escapeHtml(p.name) +
          ' <span class="badge badge-warn">每月 ' + escapeHtml(p.dayOfMonth) + ' 日</span> · 每期 ' + escapeHtml(calc.formatMoney(p.amountOriginal, p.currency)) + '</div>' +
          '<button type="button" class="btn btn-primary btn-sm" data-dca-confirm="' + escapeHtml(p.planId) + '">✅ 一鍵確認當期扣款</button>' +
        '</div>';
      }).join('');
      dueHtml = '<div class="card mb-md" style="border-color:#fcd34d;background:#fffbeb;">' +
        '<h3 class="card-title" style="color:#92400e;">⏰ 本月待確認定期定額扣款（' + duePlans.length + ' 筆）</h3>' +
        dueItems +
      '</div>';
    }

    var rowsHtml = dcaList.map(function (p) {
      var statusBadge = p.enabled === '啟用'
        ? '<span class="badge badge-success">啟用中</span>'
        : '<span class="badge badge-neutral">已暫停</span>';
      return '<tr>' +
        '<td>' + statusBadge + '</td>' +
        '<td>' + escapeHtml(p.member) + '</td>' +
        '<td><strong>' + escapeHtml(p.symbol) + '</strong> ' + escapeHtml(p.name) + '<div class="hint-text">每月 ' + escapeHtml(p.dayOfMonth) + ' 日 · 每期 ' + escapeHtml(calc.formatMoney(p.amountOriginal, p.currency)) + '</div></td>' +
        '<td class="num">' + escapeHtml(p.executionCount) + ' 次<div class="hint-text">最近 ' + escapeHtml(p.lastConfirmedYm || '-') + '</div></td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(p.totalInvestedTwd, 'TWD')) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(p.totalShares, 2)) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(p.avgCostTwd, 'TWD')) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(p.marketValueTwd, 'TWD')) + '</td>' +
        '<td class="num ' + pnlClass(p.unrealizedPnlTwd) + '"><strong>' + escapeHtml(formatSignedMoney(p.unrealizedPnlTwd, 'TWD')) + '</strong><div class="hint-text">' + escapeHtml(calc.formatPct(p.returnPct)) + '</div></td>' +
        '<td><div class="row-gap">' +
          '<button type="button" class="btn btn-primary btn-xs" data-dca-confirm="' + escapeHtml(p.planId) + '">確認扣款</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-dca-toggle="' + escapeHtml(p.planId) + '">' + (p.enabled === '啟用' ? '暫停' : '啟用') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-dca-edit="' + escapeHtml(p.planId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-dca-delete="' + escapeHtml(p.planId) + '">刪除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    var mobileCards = dcaList.map(function (p) {
      return '<div class="m-card">' +
        '<div class="row-between"><strong>' + escapeHtml(p.member) + ' · ' + escapeHtml(p.symbol) + ' ' + escapeHtml(p.name) + '</strong>' +
        '<span class="' + pnlClass(p.unrealizedPnlTwd) + '">' + escapeHtml(formatSignedMoney(p.unrealizedPnlTwd, 'TWD')) + ' (' + escapeHtml(calc.formatPct(p.returnPct)) + ')</span></div>' +
        '<div class="m-card-grid">' +
          '<div><span class="m-card-label">排程</span>每月 ' + escapeHtml(p.dayOfMonth) + ' 日 / ' + escapeHtml(calc.formatMoney(p.amountOriginal, p.currency)) + '</div>' +
          '<div><span class="m-card-label">累計投入 / 現值</span>' + escapeHtml(calc.formatMoney(p.totalInvestedTwd, 'TWD')) + ' / ' + escapeHtml(calc.formatMoney(p.marketValueTwd, 'TWD')) + '</div>' +
        '</div>' +
        '<div class="row-gap mt-sm">' +
          '<button type="button" class="btn btn-primary btn-xs" data-dca-confirm="' + escapeHtml(p.planId) + '">確認扣款</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-dca-toggle="' + escapeHtml(p.planId) + '">' + (p.enabled === '啟用' ? '暫停' : '啟用') + '</button>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-dca-edit="' + escapeHtml(p.planId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-dca-delete="' + escapeHtml(p.planId) + '">刪除</button>' +
        '</div>' +
      '</div>';
    }).join('');

    container.innerHTML = dueHtml +
      '<div class="card">' +
        '<div class="row-between mb-sm">' +
          '<h3 class="card-title" style="margin:0;">🗓️ 定期定額排程與累計盈虧</h3>' +
          '<button id="btn-add-dca" type="button" class="btn btn-primary btn-sm">＋ 新增定期定額計畫</button>' +
        '</div>' +
        '<div class="table-wrap responsive-hide-mobile">' +
          '<table class="data-table">' +
            '<thead><tr><th>狀態</th><th>成員</th><th>標的與排程</th><th class="num">累計期數</th><th class="num">累計投入</th><th class="num">累計股數</th><th class="num">均價(NT$)</th><th class="num">目前現值</th><th class="num">定期定額盈虧</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="10" class="muted">尚未建立定期定額計畫</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="mobile-cards responsive-show-mobile">' + (mobileCards || '<p class="muted">尚未建立定期定額計畫</p>') + '</div>' +
      '</div>';
  }

  /* ==================== 5. 配息追蹤 ==================== */

  function renderDividends(container, state) {
    var missing = (state.alerts && state.alerts.missingAnnouncements) ? state.alerts.missingAnnouncements : [];
    var missingHtml = '';
    if (missing.length > 0) {
      var missingItems = missing.map(function (m) {
        return '<div class="row-between" style="padding:5px 0;border-bottom:1px dashed #fde68a;">' +
          '<span><strong>' + escapeHtml(m.symbol) + ' ' + escapeHtml(m.name) + '</strong>：' + escapeHtml(m.reason) + '</span>' +
          '<button type="button" class="btn btn-secondary btn-xs" data-div-quick-add="' + escapeHtml(m.symbol) + '">手動填寫配息</button>' +
        '</div>';
      }).join('');
      missingHtml = '<div class="alert-box alert-warn mb-md">' +
        '<strong>⚠️ 查無公開除息公告提醒（' + missing.length + ' 檔）</strong>' +
        '<div class="mt-xs">' + missingItems + '</div>' +
      '</div>';
    }

    var statusFilter = state.divStatusFilter || 'ALL';
    var divs = (state.raw.dividends || []).filter(function (d) {
      if (!isMemberInState(d.member, state)) return false;
      if (statusFilter !== 'ALL' && d.status !== statusFilter) return false;
      return true;
    }).slice().sort(function (a, b) {
      return String(b.exDivDate || b.payDate).localeCompare(String(a.exDivDate || a.payDate));
    });

    var rowsHtml = divs.map(function (d) {
      var isPaid = d.status === '已入帳';
      var statusBadge = isPaid
        ? '<span class="badge badge-success">已入帳</span>'
        : '<span class="badge badge-warn">待入帳</span>';
      var ratioVal = d.div54cRatio !== undefined ? d.div54cRatio : (d.currency === 'TWD' ? 100 : 0);
      var taxCell = Number(d.nhiFeeTwd || 0) > 0
        ? '<span class="text-warn">健保 NT$' + escapeHtml(calc.formatNumber(d.nhiFeeTwd, 0)) + '</span>'
        : (Number(d.foreignTaxOriginal || 0) > 0
          ? '<span class="text-warn">海外稅 ' + escapeHtml(calc.formatNumber(d.foreignTaxOriginal, 2)) + ' ' + escapeHtml(d.currency) + '</span>'
          : '<span class="muted">0</span>');
      var nhiBadge = d.nhiHint ? '<div class="hint-text text-warn">' + escapeHtml(d.nhiHint) + '</div>' : '';
      return '<tr>' +
        '<td>' + escapeHtml(d.member) + '</td>' +
        '<td><strong>' + escapeHtml(d.symbol) + '</strong> ' + escapeHtml(d.name) + '<div class="hint-text">' + escapeHtml(d.stage || '') + '</div></td>' +
        '<td>' + escapeHtml(d.exDivDate) + '</td>' +
        '<td>' + escapeHtml(d.payDate || '-') + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(d.eligibleShares, 2)) + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(d.dpsOriginal, 4)) + ' ' + escapeHtml(d.currency) + '</td>' +
        '<td class="num">' + escapeHtml(ratioVal) + '%</td>' +
        '<td class="num">' + escapeHtml(calc.formatNumber(d.wireFeeTwd, 0)) + '</td>' +
        '<td class="num">' + taxCell + '</td>' +
        '<td class="num">' + escapeHtml(calc.formatMoney(d.grossOriginal, d.currency)) + nhiBadge + '</td>' +
        '<td class="num"><strong>' + escapeHtml(calc.formatMoney(d.actualNetTwd, 'TWD')) + '</strong><div class="hint-text">' + escapeHtml(calc.formatMoney(d.actualNetOriginal, d.currency)) + '</div></td>' +
        '<td>' + statusBadge + '</td>' +
        '<td><div class="row-gap">' +
          (!isPaid ? '<button type="button" class="btn btn-success btn-xs" data-div-confirm="' + escapeHtml(d.divId) + '">確認入帳</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-div-edit="' + escapeHtml(d.divId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-div-delete="' + escapeHtml(d.divId) + '">刪除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    var mobileCards = divs.map(function (d) {
      var isPaid = d.status === '已入帳';
      var ratioVal = d.div54cRatio !== undefined ? d.div54cRatio : (d.currency === 'TWD' ? 100 : 0);
      return '<div class="m-card">' +
        '<div class="row-between"><strong>' + escapeHtml(d.member) + ' · ' + escapeHtml(d.symbol) + ' ' + escapeHtml(d.name) + '</strong>' +
        (isPaid ? '<span class="badge badge-success">已入帳</span>' : '<span class="badge badge-warn">待入帳</span>') + '</div>' +
        '<div class="m-card-grid">' +
          '<div><span class="m-card-label">除息日 / 發放日</span>' + escapeHtml(d.exDivDate) + ' / ' + escapeHtml(d.payDate || '-') + '</div>' +
          '<div><span class="m-card-label">股數 × 配息（54C ' + escapeHtml(ratioVal) + '%）</span>' + escapeHtml(calc.formatNumber(d.eligibleShares, 2)) + ' × ' + escapeHtml(calc.formatNumber(d.dpsOriginal, 4)) + '</div>' +
          '<div><span class="m-card-label">實領金額</span><strong>' + escapeHtml(calc.formatMoney(d.actualNetTwd, 'TWD')) + '</strong></div>' +
          '<div><span class="m-card-label">匯費 / 健保與稅</span>NT$' + escapeHtml(d.wireFeeTwd) + (Number(d.nhiFeeTwd || 0) > 0 ? ' · 健保NT$' + escapeHtml(d.nhiFeeTwd) : '') + (Number(d.foreignTaxOriginal || 0) > 0 ? ' · 預扣' + escapeHtml(d.foreignTaxOriginal) : '') + '</div>' +
        '</div>' +
        '<div class="row-gap mt-sm">' +
          (!isPaid ? '<button type="button" class="btn btn-success btn-xs" data-div-confirm="' + escapeHtml(d.divId) + '">確認入帳</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-xs" data-div-edit="' + escapeHtml(d.divId) + '">編輯</button>' +
          '<button type="button" class="btn btn-danger btn-xs" data-div-delete="' + escapeHtml(d.divId) + '">刪除</button>' +
        '</div>' +
      '</div>';
    }).join('');

    container.innerHTML = missingHtml +
      '<div class="card">' +
        '<div class="row-between mb-sm">' +
          '<h3 class="card-title" style="margin:0;">💰 配息與領息追蹤（除息日 &lt; 交易日）</h3>' +
          '<div class="row-gap">' +
            '<select id="div-status-filter" class="input-inline">' +
              '<option value="ALL"' + (statusFilter === 'ALL' ? ' selected' : '') + '>全部狀態</option>' +
              '<option value="待入帳"' + (statusFilter === '待入帳' ? ' selected' : '') + '>僅待入帳</option>' +
              '<option value="已入帳"' + (statusFilter === '已入帳' ? ' selected' : '') + '>僅已入帳</option>' +
            '</select>' +
            '<button id="btn-sync-dividends" type="button" class="btn btn-secondary btn-sm">🔄 一鍵更新除息公告</button>' +
            '<button id="btn-add-dividend" type="button" class="btn btn-primary btn-sm">＋ 手動新增配息</button>' +
          '</div>' +
        '</div>' +
        '<div class="table-wrap responsive-hide-mobile">' +
          '<table class="data-table">' +
            '<thead><tr><th>成員</th><th>標的</th><th>除息日</th><th>發放日</th><th class="num">除息前股數</th><th class="num">每股配息</th><th class="num">54C比例</th><th class="num">匯費</th><th class="num">健保/海外稅</th><th class="num">預估總額</th><th class="num">實領金額</th><th>狀態</th><th>操作</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="13" class="muted">尚無配息追蹤紀錄</td></tr>') + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="mobile-cards responsive-show-mobile">' + (mobileCards || '<p class="muted">尚無配息追蹤紀錄</p>') + '</div>' +
      '</div>';
  }

  /* ==================== 6. 現價與設定 ==================== */

  function renderSettings(container, state) {
    var settings = state.raw.settings;
    var quotes = state.raw.quotes || [];

    var quoteRows = quotes.map(function (q) {
      var isErr = q.fetchStatus === '抓取失敗－請手動更新';
      var isLocked = q.fetchStatus === '手動鎖定';
      var statusBadge = isErr
        ? '<span class="badge badge-danger">' + escapeHtml(q.fetchStatus) + '</span>'
        : (isLocked ? '<span class="badge badge-warn">手動鎖定</span>' : '<span class="badge badge-success">' + escapeHtml(q.fetchStatus || '待同步') + '</span>');

      return '<tr class="' + (isErr ? 'row-error' : '') + '" data-quote-row="' + escapeHtml(q.symbol) + '">' +
        '<td><strong>' + escapeHtml(q.symbol) + '</strong> ' + escapeHtml(q.name) + '<div class="hint-text">' + escapeHtml(q.assetCategory) + ' · ' + escapeHtml(q.currency) + '</div></td>' +
        '<td>' + escapeHtml(q.market) + '</td>' +
        '<td><input type="text" class="input-inline" data-q-source="' + escapeHtml(q.symbol) + '" value="' + escapeHtml(q.fundSource || '') + '" placeholder="貼 AnueFund 網址或基金代碼" /></td>' +
        '<td class="num"><input type="number" step="0.0001" class="input-inline" style="width:110px;text-align:right;" data-q-price="' + escapeHtml(q.symbol) + '" value="' + escapeHtml(q.price) + '" /></td>' +
        '<td>' + statusBadge + '<div class="hint-text">' + escapeHtml(q.updatedAt || '-') + '</div></td>' +
        '<td><div class="row-gap">' +
          '<button type="button" class="btn btn-primary btn-xs" data-quote-save="' + escapeHtml(q.symbol) + '">💾 儲存手動價</button>' +
          (isLocked ? '<button type="button" class="btn btn-secondary btn-xs" data-quote-unlock="' + escapeHtml(q.symbol) + '">恢復自動</button>' : '') +
          '<button type="button" class="btn btn-danger btn-xs" data-quote-delete="' + escapeHtml(q.symbol) + '">刪除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    var quotesCard = '<div class="card mb-md">' +
      '<div class="row-between mb-sm">' +
        '<h3 class="card-title" style="margin:0;">📈 標的現價與基金爬蟲來源設定</h3>' +
        '<div class="row-gap">' +
          '<button id="btn-settings-sync-market" type="button" class="btn btn-secondary btn-sm">🔄 立即同步現價</button>' +
          '<button id="btn-add-quote" type="button" class="btn btn-primary btn-sm">＋ 新增標的現價</button>' +
        '</div>' +
      '</div>' +
      '<div class="table-wrap">' +
        '<table class="data-table">' +
          '<thead><tr><th>標的</th><th>市場別</th><th>基金代碼／查詢來源</th><th class="num">最新現價（原幣）</th><th>抓取狀態</th><th>操作</th></tr></thead>' +
          '<tbody>' + (quoteRows || '<tr><td colspan="6" class="muted">尚無標的</td></tr>') + '</tbody>' +
        '</table>' +
      '</div>' +
    '</div>';

    var fxCard = '<div class="card mb-md">' +
      '<h3 class="card-title">💱 即時匯率設定（GAS 自動更新／手動覆寫）</h3>' +
      '<form id="fx-form" class="form-grid">' +
        '<div class="field"><label for="fx-usd">USD / TWD 匯率</label><input id="fx-usd" type="number" step="0.0001" value="' + escapeHtml(settings.fx.usdTwd) + '" required /></div>' +
        '<div class="field"><label for="fx-cny">CNY / TWD 匯率</label><input id="fx-cny" type="number" step="0.0001" value="' + escapeHtml(settings.fx.cnyTwd) + '" required /></div>' +
        '<div class="field"><label for="fx-zar">ZAR / TWD 南非幣匯率</label><input id="fx-zar" type="number" step="0.0001" value="' + escapeHtml(settings.fx.zarTwd || 1.75) + '" required /></div>' +
        '<div class="field"><label>最後更新</label><input type="text" value="' + escapeHtml(settings.fx.updatedAt || '尚未同步') + '" disabled /></div>' +
        '<div class="field" style="justify-content:flex-end;"><button id="btn-save-fx" type="submit" class="btn btn-primary">💾 儲存匯率</button></div>' +
      '</form>' +
    '</div>';

    var accountRows = (settings.accounts || []).map(function (a, idx) {
      return '<tr data-acc-row="' + idx + '">' +
        '<td><input type="hidden" data-acc-id="' + idx + '" value="' + escapeHtml(a.id) + '" />' +
        '<input type="text" class="input-inline" data-acc-name="' + idx + '" value="' + escapeHtml(a.name) + '" required /></td>' +
        '<td><select class="input-inline" data-acc-status="' + idx + '"><option value="啟用"' + (a.status !== '停用' ? ' selected' : '') + '>啟用</option><option value="停用"' + (a.status === '停用' ? ' selected' : '') + '>停用</option></select></td>' +
        '<td><input type="number" step="1" class="input-inline" data-acc-twd="' + idx + '" value="' + escapeHtml(a.initialCashTwd || 0) + '" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-usd="' + idx + '" value="' + escapeHtml(a.initialCashUsd || 0) + '" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-cny="' + idx + '" value="' + escapeHtml(a.initialCashCny || 0) + '" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" data-acc-zar="' + idx + '" value="' + escapeHtml(a.initialCashZar || 0) + '" /></td>' +
        '<td><input type="text" class="input-inline" data-acc-note="' + idx + '" value="' + escapeHtml(a.note || '') + '" /></td>' +
      '</tr>';
    }).join('');

    var accountsCard = '<div class="card mb-md">' +
      '<div class="row-between mb-sm">' +
        '<h3 class="card-title" style="margin:0;">👨‍👩‍👧 成員帳戶與四幣別原投入現金</h3>' +
        '<button id="btn-add-account" type="button" class="btn btn-secondary btn-sm">＋ 新增其它帳戶</button>' +
      '</div>' +
      '<form id="accounts-form">' +
        '<div class="table-wrap">' +
          '<table class="data-table">' +
            '<thead><tr><th>帳戶名稱</th><th>狀態</th><th>原投入現金 (TWD)</th><th>原投入現金 (USD)</th><th>原投入現金 (CNY)</th><th>原投入現金 (ZAR)</th><th>備註</th></tr></thead>' +
            '<tbody>' + accountRows + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="mt-sm"><button id="btn-save-accounts" type="submit" class="btn btn-primary">💾 儲存帳戶與現金池設定</button></div>' +
      '</form>' +
    '</div>';

    var feeRows = (settings.feeRules || []).map(function (r, idx) {
      return '<tr data-fee-row="' + idx + '">' +
        '<td><strong>' + escapeHtml(r.category) + '</strong><input type="hidden" data-fee-cat="' + idx + '" value="' + escapeHtml(r.category) + '" /></td>' +
        '<td><input type="number" step="0.000001" class="input-inline" style="width:95px;" data-fee-buy="' + idx + '" value="' + escapeHtml(r.buyFeeRate) + '" /></td>' +
        '<td><input type="number" step="0.000001" class="input-inline" style="width:95px;" data-fee-sell="' + idx + '" value="' + escapeHtml(r.sellFeeRate) + '" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" style="width:70px;" data-fee-disc="' + idx + '" value="' + escapeHtml(r.discount) + '" /></td>' +
        '<td><input type="number" step="0.01" class="input-inline" style="width:70px;" data-fee-min="' + idx + '" value="' + escapeHtml(r.minFee) + '" /></td>' +
        '<td><input type="number" step="0.0001" class="input-inline" style="width:85px;" data-fee-tax="' + idx + '" value="' + escapeHtml(r.sellTaxRate) + '" /></td>' +
        '<td><input type="text" class="input-inline" style="width:95px;" data-fee-reg="' + idx + '" value="' + escapeHtml(r.region || '') + '" /></td>' +
      '</tr>';
    }).join('');

    var feesCard = '<div class="card">' +
      '<h3 class="card-title">🧾 各資產類別預設費率與配息參數</h3>' +
      '<form id="fee-rules-form" class="stack-md">' +
        '<div class="table-wrap">' +
          '<table class="data-table">' +
            '<thead><tr><th>資產類別</th><th>買進費率</th><th>賣出費率</th><th>折數</th><th>低消</th><th>賣出證交稅率</th><th>投資區域</th></tr></thead>' +
            '<tbody>' + feeRows + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="form-grid">' +
          '<div class="field"><label for="param-wire-fee">預設跨行匯費（NT$）</label><input id="param-wire-fee" type="number" step="1" value="' + escapeHtml(settings.divParams.wireFeeTwd) + '" /></div>' +
          '<div class="field"><label for="param-nhi-threshold">二代健保門檻（NT$）</label><input id="param-nhi-threshold" type="number" step="100" value="' + escapeHtml(settings.divParams.nhiThresholdTwd) + '" /></div>' +
          '<div class="field"><label for="param-nhi-rate">二代健保費率</label><input id="param-nhi-rate" type="number" step="0.0001" value="' + escapeHtml(settings.divParams.nhiRate) + '" /></div>' +
          '<div class="field"><label for="param-us-tax">美股配息預扣稅率（0.3＝30%）</label><input id="param-us-tax" type="number" step="0.01" min="0" max="1" value="' + escapeHtml(settings.divParams.usWithholdingTaxRate !== undefined ? settings.divParams.usWithholdingTaxRate : 0.3) + '" /></div>' +
        '</div>' +
        '<div><button id="btn-save-fees" type="submit" class="btn btn-primary">💾 儲存費率與配息參數</button></div>' +
      '</form>' +
    '</div>';

    container.innerHTML = quotesCard + fxCard + accountsCard + feesCard;
  }

  var StockViews = {
    escapeHtml: escapeHtml,
    pnlClass: pnlClass,
    formatSignedMoney: formatSignedMoney,
    renderDashboard: renderDashboard,
    renderHoldings: renderHoldings,
    renderTransactions: renderTransactions,
    renderDca: renderDca,
    renderDividends: renderDividends,
    renderSettings: renderSettings
  };

  root.StockViews = StockViews;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = StockViews;
  }
})(typeof window !== 'undefined' ? window : globalThis);
