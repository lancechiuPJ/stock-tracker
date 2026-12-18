(function (root) {
  var cfg = root.APP_CONFIG || (typeof require === 'function' ? require('./config.js') : {});
  var calc = root.StockCalc || (typeof require === 'function' ? require('./calculator.js') : null);
  var inFlightLocks = new Set();
  var onUnauthorizedCb = null;
  var demoIdSeq = 0;

  function nextDemoId_(prefix) {
    demoIdSeq += 1;
    return prefix + Date.now() + '_' + demoIdSeq + '_' + Math.floor(Math.random() * 1000);
  }

  function getStorage(type) {
    try {
      return type === 'local' ? root.localStorage : root.sessionStorage;
    } catch (err) {
      return null;
    }
  }

  function getApiUrl() {
    var ls = getStorage('local');
    var saved = ls ? ls.getItem(cfg.STORAGE_KEYS.API_URL) : '';
    return String(saved || cfg.GAS_API_URL || '').trim();
  }

  function setApiUrl(url) {
    var clean = String(url || '').trim();
    var ls = getStorage('local');
    if (ls) {
      if (clean) ls.setItem(cfg.STORAGE_KEYS.API_URL, clean);
      else ls.removeItem(cfg.STORAGE_KEYS.API_URL);
    }
    return clean;
  }

  function saveSession(token, expiresAt, remember30Days, isDemo) {
    var payload = JSON.stringify({
      token: token || '',
      expiresAt: expiresAt || (Date.now() + 30 * 24 * 60 * 60 * 1000),
      isDemo: Boolean(isDemo)
    });
    clearSession(true);
    var target = remember30Days ? getStorage('local') : getStorage('session');
    if (target) target.setItem(cfg.STORAGE_KEYS.SESSION, payload);
  }

  function getSession() {
    var keys = [getStorage('local'), getStorage('session')];
    for (var i = 0; i < keys.length; i++) {
      var st = keys[i];
      if (!st) continue;
      var raw = st.getItem(cfg.STORAGE_KEYS.SESSION);
      if (!raw) continue;
      try {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.expiresAt && parsed.expiresAt > Date.now()) {
          return parsed;
        }
      } catch (err) {
        // ignore corrupted session
      }
      st.removeItem(cfg.STORAGE_KEYS.SESSION);
    }
    return null;
  }

  function clearSession(keepDemoData) {
    var ls = getStorage('local');
    var ss = getStorage('session');
    if (ls) ls.removeItem(cfg.STORAGE_KEYS.SESSION);
    if (ss) ss.removeItem(cfg.STORAGE_KEYS.SESSION);
    if (!keepDemoData && ls) {
      ls.removeItem(cfg.STORAGE_KEYS.DEMO_DATA);
    }
  }

  function setUnauthorizedHandler(fn) {
    onUnauthorizedCb = typeof fn === 'function' ? fn : null;
  }

  /**
   * 防連點防呆鎖：鎖定按鈕、顯示「儲存中...」並阻擋同鍵重入
   */
  async function withButtonLock(btnEl, loadingText, asyncFn) {
    var key = btnEl || loadingText || 'global_lock';
    if (inFlightLocks.has(key)) {
      return null;
    }
    inFlightLocks.add(key);

    var prevDisabled = false;
    var prevText = '';
    if (btnEl) {
      prevDisabled = btnEl.disabled;
      prevText = btnEl.textContent;
      btnEl.disabled = true;
      btnEl.classList.add('is-loading');
      btnEl.textContent = loadingText || '儲存中...';
    }

    try {
      return await asyncFn();
    } finally {
      inFlightLocks.delete(key);
      if (btnEl) {
        btnEl.disabled = prevDisabled;
        btnEl.classList.remove('is-loading');
        btnEl.textContent = prevText;
      }
    }
  }

  async function login(password, remember30Days) {
    var apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('尚未設定 GAS Web App API 網址，請展開下方設定或點擊「體驗示範資料」。');
    }
    var res = await postRaw_(apiUrl, { action: 'login', password: String(password || '').trim() });
    if (!res.ok) {
      throw new Error(res.error || '登入失敗');
    }
    saveSession(res.token, res.expiresAt, remember30Days, false);
    return res;
  }

  function enterDemoMode() {
    var store = createDefaultDemoStore_();
    saveDemoStore_(store);
    saveSession('DEMO_TOKEN', Date.now() + 7 * 24 * 60 * 60 * 1000, false, true);
    return store;
  }

  async function post(action, payload) {
    var session = getSession();
    if (session && session.isDemo) {
      return handleDemoAction_(action, payload);
    }
    var apiUrl = getApiUrl();
    if (!apiUrl) {
      throw new Error('尚未設定 GAS Web App API 網址');
    }
    if (!session || !session.token) {
      if (onUnauthorizedCb) onUnauthorizedCb('請先輸入家庭密碼登入');
      throw new Error('尚未登入或登入已過期');
    }

    var res = await postRaw_(apiUrl, {
      action: action,
      token: session.token,
      payload: payload || {}
    });

    if (!res.ok) {
      if (res.code === 'UNAUTHORIZED') {
        clearSession(true);
        if (onUnauthorizedCb) onUnauthorizedCb(res.error || '登入已過期，請重新登入');
      }
      throw new Error(res.error || '操作失敗');
    }
    return res;
  }

  async function postRaw_(url, bodyObj) {
    var resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(bodyObj)
    });
    if (!resp.ok) {
      throw new Error('伺服器連線異常（HTTP ' + resp.status + '）');
    }
    return await resp.json();
  }

  /* ==================== 示範模式本機模擬後端 ==================== */

  function getDemoFx_(currency, settings) {
    if (!currency || currency === 'TWD') return 1;
    var fx = (settings && settings.fx) ? settings.fx : {};
    if (currency === 'USD') return Number(fx.usdTwd || 32.5);
    if (currency === 'CNY') return Number(fx.cnyTwd || 4.48);
    if (currency === 'ZAR') return Number(fx.zarTwd || 1.75);
    return 1;
  }

  function getDemoStore_() {
    var ls = getStorage('local');
    var raw = ls ? ls.getItem(cfg.STORAGE_KEYS.DEMO_DATA) : '';
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (err) {
        // fallback
      }
    }
    var fresh = createDefaultDemoStore_();
    saveDemoStore_(fresh);
    return fresh;
  }

  function saveDemoStore_(store) {
    var ls = getStorage('local');
    if (ls) ls.setItem(cfg.STORAGE_KEYS.DEMO_DATA, JSON.stringify(store));
  }

  function createDefaultDemoStore_() {
    var now = new Date();
    var yyyy = String(now.getFullYear());
    var mm = String(now.getMonth() + 1).padStart(2, '0');
    var prevYm = now.getMonth() === 0
      ? (now.getFullYear() - 1) + '-12'
      : yyyy + '-' + String(now.getMonth()).padStart(2, '0');

    return {
      ok: true,
      serverTime: yyyy + '-' + mm + '-16 18:00:00',
      settings: {
        fx: { usdTwd: 32.5, cnyTwd: 4.48, zarTwd: 1.75, updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        divParams: { wireFeeTwd: 10, nhiThresholdTwd: 20000, nhiRate: 0.0211, usWithholdingTaxRate: 0.3 },
        feeRules: [
          { category: '台股', buyFeeRate: 0.001425, sellFeeRate: 0.001425, discount: 0.3, minFee: 1, sellTaxRate: 0.003, region: '台灣' },
          { category: '台股股票ETF', buyFeeRate: 0.001425, sellFeeRate: 0.001425, discount: 0.3, minFee: 1, sellTaxRate: 0.001, region: '台灣' },
          { category: '台股債券ETF', buyFeeRate: 0.001425, sellFeeRate: 0.001425, discount: 0.3, minFee: 1, sellTaxRate: 0, region: '台灣' },
          { category: '美股ETF', buyFeeRate: 0, sellFeeRate: 0, discount: 1, minFee: 0, sellTaxRate: 0, region: '美國' },
          { category: '人民幣共同基金', buyFeeRate: 0, sellFeeRate: 0, discount: 1, minFee: 0, sellTaxRate: 0, region: '中國與海外' },
          { category: '海外債券基金', buyFeeRate: 0, sellFeeRate: 0, discount: 1, minFee: 0, sellTaxRate: 0, region: '海外債券' }
        ],
        accounts: [
          { id: 'ACC_1', name: '老公', status: '啟用', initialCashTwd: 800000, initialCashUsd: 5000, initialCashCny: 20000, initialCashZar: 30000, note: '主力台股＋美股＋南非幣基金' },
          { id: 'ACC_2', name: '老婆', status: '啟用', initialCashTwd: 500000, initialCashUsd: 2000, initialCashCny: 0, initialCashZar: 0, note: '高股息＋債券ETF' }
        ]
      },
      quotes: [
        { symbol: '2330', name: '台積電', assetCategory: '台股', currency: 'TWD', market: 'TWSE', fundSource: '', price: 1050, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: '0050', name: '元大台灣50', assetCategory: '台股股票ETF', currency: 'TWD', market: 'TWSE', fundSource: '', price: 196.5, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: '0056', name: '元大高股息', assetCategory: '台股股票ETF', currency: 'TWD', market: 'TWSE', fundSource: '', price: 37.8, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: '00679B', name: '元大美債20年', assetCategory: '台股債券ETF', currency: 'TWD', market: 'TPEX', fundSource: '', price: 30.4, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: 'VOO', name: 'Vanguard S&P 500', assetCategory: '美股ETF', currency: 'USD', market: 'US', fundSource: '', price: 545, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: 'B15293', name: '富蘭克林坦伯頓-新興國家固定收益南非幣避險A(Mdis)H1', assetCategory: '海外債券基金', currency: 'ZAR', market: 'FUND', fundSource: 'https://www.anuefund.com/fund/detail/B15293', price: 85.4, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: 'CN_FUND', name: '中國精選人民幣基金', assetCategory: '人民幣共同基金', currency: 'CNY', market: 'FUND', fundSource: 'B09,005', price: 18.6, fetchStatus: '成功', updatedAt: yyyy + '-' + mm + '-16 15:00:00' },
        { symbol: 'US_BOND', name: '全球非投資等級債基金', assetCategory: '海外債券基金', currency: 'USD', market: 'FUND', fundSource: 'https://example.com/nav', price: 12.45, fetchStatus: '抓取失敗－請手動更新', updatedAt: yyyy + '-' + mm + '-16 15:00:00' }
      ],
      transactions: [
        { txId: 'TX_DEMO_1', tradeDate: yyyy + '-01-10', member: '老公', symbol: '2330', name: '台積電', assetCategory: '台股', currency: 'TWD', opType: '買進', shares: 300, unitPrice: 920, fxRate: 1, amountOriginal: 276000, feeOriginal: 117, taxOriginal: 0, netOriginal: -276117, netTwd: -276117, dcaPlanId: '', divId: '', note: '長線布局' },
        { txId: 'TX_DEMO_2', tradeDate: yyyy + '-02-05', member: '老公', symbol: '0050', name: '元大台灣50', assetCategory: '台股股票ETF', currency: 'TWD', opType: '買進', shares: 1000, unitPrice: 182, fxRate: 1, amountOriginal: 182000, feeOriginal: 77, taxOriginal: 0, netOriginal: -182077, netTwd: -182077, dcaPlanId: 'DCA_DEMO_1', divId: '', note: '定期定額扣款' },
        { txId: 'TX_DEMO_3', tradeDate: yyyy + '-03-12', member: '老公', symbol: 'VOO', name: 'Vanguard S&P 500', assetCategory: '美股ETF', currency: 'USD', opType: '買進', shares: 6, unitPrice: 495, fxRate: 31.8, amountOriginal: 2970, feeOriginal: 0, taxOriginal: 0, netOriginal: -2970, netTwd: -94446, dcaPlanId: '', divId: '', note: '海外券商' },
        { txId: 'TX_DEMO_4', tradeDate: yyyy + '-03-20', member: '老公', symbol: 'CN_FUND', name: '中國精選人民幣基金', assetCategory: '人民幣共同基金', currency: 'CNY', opType: '買進', shares: 800, unitPrice: 17.5, fxRate: 4.42, amountOriginal: 14000, feeOriginal: 0, taxOriginal: 0, netOriginal: -14000, netTwd: -61880, dcaPlanId: '', divId: '', note: '人民幣配置' },
        { txId: 'TX_DEMO_4B', tradeDate: yyyy + '-04-01', member: '老公', symbol: 'B15293', name: '富蘭克林坦伯頓-新興國家固定收益南非幣避險A(Mdis)H1', assetCategory: '海外債券基金', currency: 'ZAR', opType: '買進', shares: 250, unitPrice: 82.0, fxRate: 1.72, amountOriginal: 20500, feeOriginal: 0, taxOriginal: 0, netOriginal: -20500, netTwd: -35260, dcaPlanId: '', divId: '', note: '南非幣月配基金' },
        { txId: 'TX_DEMO_5', tradeDate: yyyy + '-02-05', member: '老婆', symbol: '0056', name: '元大高股息', assetCategory: '台股股票ETF', currency: 'TWD', opType: '買進', shares: 4000, unitPrice: 36.2, fxRate: 1, amountOriginal: 144800, feeOriginal: 61, taxOriginal: 0, netOriginal: -144861, netTwd: -144861, dcaPlanId: 'DCA_DEMO_2', divId: '', note: '存股領息' },
        { txId: 'TX_DEMO_6', tradeDate: yyyy + '-04-08', member: '老婆', symbol: '00679B', name: '元大美債20年', assetCategory: '台股債券ETF', currency: 'TWD', opType: '買進', shares: 3000, unitPrice: 29.8, fxRate: 1, amountOriginal: 89400, feeOriginal: 38, taxOriginal: 0, netOriginal: -89438, netTwd: -89438, dcaPlanId: '', divId: '', note: '上櫃債券ETF' },
        { txId: 'TX_DEMO_7', tradeDate: yyyy + '-04-15', member: '老婆', symbol: 'US_BOND', name: '全球非投資等級債基金', assetCategory: '海外債券基金', currency: 'USD', opType: '買進', shares: 100, unitPrice: 12.2, fxRate: 32.1, amountOriginal: 1220, feeOriginal: 0, taxOriginal: 0, netOriginal: -1220, netTwd: -39162, dcaPlanId: '', divId: '', note: '月配債券基金' },
        { txId: 'TX_DEMO_8', tradeDate: yyyy + '-08-09', member: '老公', symbol: '0050', name: '元大台灣50', assetCategory: '台股股票ETF', currency: 'TWD', opType: '現金股利', shares: 1000, unitPrice: 2.2, fxRate: 1, amountOriginal: 2200, feeOriginal: 10, taxOriginal: 0, netOriginal: 2190, netTwd: 2190, dcaPlanId: '', divId: 'DIV_DEMO_1', note: '由配息追蹤自動入帳' },
        { txId: 'TX_DEMO_9', tradeDate: yyyy + '-08-15', member: '老婆', symbol: '0056', name: '元大高股息', assetCategory: '台股股票ETF', currency: 'TWD', opType: '現金股利', shares: 4000, unitPrice: 1.07, fxRate: 1, amountOriginal: 4280, feeOriginal: 10, taxOriginal: 0, netOriginal: 4270, netTwd: 4270, dcaPlanId: '', divId: 'DIV_DEMO_2', note: '由配息追蹤自動入帳' }
      ],
      dividends: [
        { divId: 'DIV_DEMO_1', member: '老公', symbol: '0050', name: '元大台灣50', currency: 'TWD', exDivDate: yyyy + '-07-16', payDate: yyyy + '-08-09', stage: '第二階段確定', dpsOriginal: 2.2, eligibleShares: 1000, wireFeeTwd: 10, grossOriginal: 2200, nhiHint: '', actualNetOriginal: 2190, actualNetTwd: 2190, status: '已入帳', syncedTxId: 'TX_DEMO_8', noticeMsg: '自動抓取公開公告', div54cRatio: 65, nhiFeeTwd: 0, foreignTaxOriginal: 0 },
        { divId: 'DIV_DEMO_2', member: '老婆', symbol: '0056', name: '元大高股息', currency: 'TWD', exDivDate: yyyy + '-07-18', payDate: yyyy + '-08-15', stage: '第二階段確定', dpsOriginal: 1.07, eligibleShares: 4000, wireFeeTwd: 10, grossOriginal: 4280, nhiHint: '', actualNetOriginal: 4270, actualNetTwd: 4270, status: '已入帳', syncedTxId: 'TX_DEMO_9', noticeMsg: '自動抓取公開公告', div54cRatio: 40, nhiFeeTwd: 0, foreignTaxOriginal: 0 },
        { divId: 'DIV_DEMO_3', member: '老婆', symbol: '00679B', name: '元大美債20年', currency: 'TWD', exDivDate: yyyy + '-11-18', payDate: yyyy + '-12-22', stage: '第一階段預估', dpsOriginal: 0.35, eligibleShares: 3000, wireFeeTwd: 10, grossOriginal: 1050, nhiHint: '', actualNetOriginal: 1040, actualNetTwd: 1040, status: '待入帳', syncedTxId: '', noticeMsg: '待發放入帳', div54cRatio: 0, nhiFeeTwd: 0, foreignTaxOriginal: 0 }
      ],
      dcaPlans: [
        { planId: 'DCA_DEMO_1', enabled: '啟用', member: '老公', symbol: '0050', name: '元大台灣50', assetCategory: '台股股票ETF', currency: 'TWD', dayOfMonth: 5, amountOriginal: 10000, lastConfirmedYm: prevYm, note: '每月5號扣款' },
        { planId: 'DCA_DEMO_2', enabled: '啟用', member: '老婆', symbol: '0056', name: '元大高股息', assetCategory: '台股股票ETF', currency: 'TWD', dayOfMonth: 20, amountOriginal: 8000, lastConfirmedYm: yyyy + '-' + mm, note: '每月20號扣款' }
      ]
    };
  }

  function handleDemoAction_(action, payload) {
    var store = getDemoStore_();
    var p = payload || {};

    if (action === 'getBootstrap') {
      return Object.assign({ ok: true }, store);
    }

    if (action === 'saveTransaction') {
      var op = p.opType || '買進';
      var cur = p.currency || 'TWD';
      var fx = cur === 'TWD' ? 1 : Number(p.fxRate || getDemoFx_(cur, store.settings));
      var shares = Number(p.shares || 0);
      var unitPrice = Number(p.unitPrice || 0);
      var amt = Math.round(shares * unitPrice * 10000) / 10000;
      if ((op === '入金' || op === '出金') && amt === 0 && p.amountOriginal) {
        shares = 1;
        unitPrice = Math.abs(Number(p.amountOriginal));
        amt = unitPrice;
      }
      var fee = (op === '股票股利' || op === '入金' || op === '出金') ? 0 : Number(p.feeOriginal || 0);
      var tax = (op === '股票股利' || op === '入金' || op === '出金') ? 0 : Number(p.taxOriginal || 0);
      var netOrig = 0;
      if (op === '買進') netOrig = -(amt + fee + tax);
      else if (op === '賣出' || op === '現金股利') netOrig = amt - fee - tax;
      else if (op === '入金') netOrig = Math.abs(amt);
      else if (op === '出金') netOrig = -Math.abs(amt);

      var tx = {
        txId: p.txId || nextDemoId_('TX_DEMO_'),
        tradeDate: p.tradeDate || new Date().toISOString().slice(0, 10),
        member: p.member || '老公',
        symbol: p.symbol || (op === '入金' || op === '出金' ? 'CASH' : ''),
        name: p.name || '',
        assetCategory: p.assetCategory || (op === '入金' || op === '出金' ? '現金' : '台股'),
        currency: cur,
        opType: op,
        shares: shares,
        unitPrice: unitPrice,
        fxRate: fx,
        amountOriginal: amt,
        feeOriginal: fee,
        taxOriginal: tax,
        netOriginal: Math.round(netOrig * 100) / 100,
        netTwd: Math.round(netOrig * fx * 100) / 100,
        dcaPlanId: p.dcaPlanId || '',
        divId: p.divId || '',
        note: p.note || ''
      };
      var idx = store.transactions.findIndex(function (x) { return x.txId === tx.txId; });
      if (idx >= 0) store.transactions[idx] = tx;
      else store.transactions.push(tx);
      saveDemoStore_(store);
      return { ok: true, transaction: tx };
    }

    if (action === 'deleteTransaction') {
      var targetTx = store.transactions.find(function (x) { return x.txId === p.txId; });
      store.transactions = store.transactions.filter(function (x) { return x.txId !== p.txId; });
      if (targetTx && targetTx.divId) {
        var dv = store.dividends.find(function (d) { return d.divId === targetTx.divId; });
        if (dv) {
          dv.status = '待入帳';
          dv.syncedTxId = '';
        }
      }
      saveDemoStore_(store);
      return { ok: true };
    }

    if (action === 'saveDividend' || action === 'confirmDividendPaid') {
      var divObj = action === 'confirmDividendPaid'
        ? store.dividends.find(function (d) { return d.divId === p.divId; })
        : Object.assign({ divId: p.divId || nextDemoId_('DIV_DEMO_'), syncedTxId: '' }, p);
      if (!divObj) throw new Error('找不到配息資料');
      var divCur = divObj.currency || 'TWD';
      var isTwDiv = divCur === 'TWD';
      var fxR = divCur === 'TWD' ? 1 : Number(p.actualFxRate || p.fxRate || getDemoFx_(divCur, store.settings));

      if (action === 'confirmDividendPaid') {
        if (p.wireFeeTwd !== undefined) divObj.wireFeeTwd = Number(p.wireFeeTwd);
        if (p.div54cRatio !== undefined) divObj.div54cRatio = Number(p.div54cRatio);
        if (p.nhiFeeTwd !== undefined) divObj.nhiFeeTwd = Number(p.nhiFeeTwd);
        if (p.foreignTaxOriginal !== undefined) divObj.foreignTaxOriginal = Number(p.foreignTaxOriginal);
        if (p.actualNetOriginal !== undefined) {
          divObj.actualNetOriginal = Number(p.actualNetOriginal);
        } else {
          divObj.actualNetOriginal = Math.max(0, Math.round((Number(divObj.grossOriginal || 0) - (Number(divObj.wireFeeTwd || 0) / fxR) - (Number(divObj.nhiFeeTwd || 0) / fxR) - Number(divObj.foreignTaxOriginal || 0)) * 100) / 100);
        }
        divObj.actualNetTwd = Math.round(divObj.actualNetOriginal * fxR * 100) / 100;
        divObj.status = '已入帳';
      } else {
        divObj.grossOriginal = Math.round(Number(divObj.dpsOriginal || 0) * Number(divObj.eligibleShares || 0) * 10000) / 10000;
        divObj.div54cRatio = p.div54cRatio !== undefined ? Number(p.div54cRatio) : (isTwDiv ? 100 : 0);
        var div54cTwd = divObj.grossOriginal * fxR * (divObj.div54cRatio / 100);
        var nhiThres = Number((store.settings.divParams && store.settings.divParams.nhiThresholdTwd) || 20000);
        var nhiRate = Number((store.settings.divParams && store.settings.divParams.nhiRate) || 0.0211);
        divObj.nhiFeeTwd = p.nhiFeeTwd !== undefined ? Number(p.nhiFeeTwd) : (isTwDiv && div54cTwd >= nhiThres ? Math.round(div54cTwd * nhiRate) : 0);
        divObj.foreignTaxOriginal = p.foreignTaxOriginal !== undefined ? Number(p.foreignTaxOriginal) : 0;
        divObj.nhiHint = divObj.nhiFeeTwd > 0 ? ('54C股利所得 NT$' + Math.round(div54cTwd) + '，自動扣二代健保 NT$' + divObj.nhiFeeTwd) : '';
        divObj.actualNetOriginal = p.actualNetOriginal !== undefined
          ? Number(p.actualNetOriginal)
          : Math.max(0, Math.round((divObj.grossOriginal - Number(divObj.wireFeeTwd || 0) / fxR - (divObj.nhiFeeTwd / fxR) - divObj.foreignTaxOriginal) * 100) / 100);
        divObj.actualNetTwd = Math.round(divObj.actualNetOriginal * fxR * 100) / 100;
        var dIdx = store.dividends.findIndex(function (d) { return d.divId === divObj.divId; });
        if (dIdx >= 0) store.dividends[dIdx] = divObj;
        else store.dividends.push(divObj);
      }

      if (divObj.status === '已入帳') {
        var existingTx = store.transactions.find(function (t) { return t.divId === divObj.divId; });
        var txId = existingTx ? existingTx.txId : nextDemoId_('TX_DIV_');
        var syncTx = {
          txId: txId,
          tradeDate: divObj.payDate || new Date().toISOString().slice(0, 10),
          member: divObj.member,
          symbol: divObj.symbol,
          name: divObj.name,
          assetCategory: '台股股票ETF',
          currency: divObj.currency,
          opType: '現金股利',
          shares: divObj.eligibleShares,
          unitPrice: divObj.dpsOriginal,
          fxRate: fxR,
          amountOriginal: divObj.grossOriginal,
          feeOriginal: Math.round((Number(divObj.wireFeeTwd || 0) / fxR) * 100) / 100,
          taxOriginal: Math.round(((Number(divObj.nhiFeeTwd || 0) / fxR) + Number(divObj.foreignTaxOriginal || 0)) * 100) / 100,
          netOriginal: divObj.actualNetOriginal,
          netTwd: divObj.actualNetTwd,
          dcaPlanId: '',
          divId: divObj.divId,
          note: '由配息追蹤自動入帳'
        };
        if (existingTx) Object.assign(existingTx, syncTx);
        else store.transactions.push(syncTx);
        divObj.syncedTxId = txId;
      }
      saveDemoStore_(store);
      return { ok: true, dividend: divObj };
    }

    if (action === 'deleteDividend') {
      store.dividends = store.dividends.filter(function (d) { return d.divId !== p.divId; });
      saveDemoStore_(store);
      return { ok: true };
    }

    if (action === 'saveDcaPlan') {
      var plan = Object.assign({ planId: p.planId || nextDemoId_('DCA_DEMO_'), enabled: '啟用', lastConfirmedYm: '' }, p);
      var pIdx = store.dcaPlans.findIndex(function (x) { return x.planId === plan.planId; });
      if (pIdx >= 0) store.dcaPlans[pIdx] = plan;
      else store.dcaPlans.push(plan);
      saveDemoStore_(store);
      return { ok: true, dcaPlan: plan };
    }

    if (action === 'deleteDcaPlan') {
      store.dcaPlans = store.dcaPlans.filter(function (x) { return x.planId !== p.planId; });
      saveDemoStore_(store);
      return { ok: true };
    }

    if (action === 'confirmDcaExecution') {
      var targetPlan = store.dcaPlans.find(function (x) { return x.planId === p.planId; });
      if (!targetPlan) throw new Error('找不到定期定額計畫');
      var txRes = handleDemoAction_('saveTransaction', {
        tradeDate: p.tradeDate,
        member: targetPlan.member,
        symbol: targetPlan.symbol,
        name: targetPlan.name,
        assetCategory: targetPlan.assetCategory,
        currency: targetPlan.currency,
        opType: '買進',
        shares: p.shares,
        unitPrice: p.unitPrice,
        fxRate: p.fxRate,
        feeOriginal: p.feeOriginal,
        taxOriginal: p.taxOriginal,
        dcaPlanId: targetPlan.planId,
        note: p.note || ('定期定額扣款（' + p.yearMonth + '）')
      });
      store = getDemoStore_();
      var refreshedPlan = store.dcaPlans.find(function (x) { return x.planId === p.planId; });
      if (refreshedPlan) refreshedPlan.lastConfirmedYm = p.yearMonth;
      saveDemoStore_(store);
      return { ok: true, transaction: txRes.transaction, lastConfirmedYm: p.yearMonth };
    }

    if (action === 'saveSettings') {
      store.settings = Object.assign({}, store.settings, p);
      saveDemoStore_(store);
      return { ok: true, settings: store.settings };
    }

    if (action === 'saveQuote') {
      var qIdx = store.quotes.findIndex(function (q) { return q.symbol === p.symbol; });
      var qObj = Object.assign({ fetchStatus: '手動鎖定', updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') }, p);
      if (qIdx >= 0) store.quotes[qIdx] = Object.assign({}, store.quotes[qIdx], qObj);
      else store.quotes.push(qObj);
      saveDemoStore_(store);
      return { ok: true, quote: qObj };
    }

    if (action === 'deleteQuote') {
      store.quotes = store.quotes.filter(function (q) { return q.symbol !== p.symbol; });
      saveDemoStore_(store);
      return { ok: true };
    }

    if (action === 'syncMarketData') {
      var failed = store.quotes.filter(function (q) { return q.fetchStatus === '抓取失敗－請手動更新'; });
      return {
        ok: true,
        fx: store.settings.fx,
        updatedCount: store.quotes.length - failed.length,
        failed: failed.map(function (q) {
          return { symbol: q.symbol, name: q.name, reason: '示範模式模擬爬蟲失敗，請於現價頁手動更新' };
        }),
        quotes: store.quotes
      };
    }

    if (action === 'syncDividends') {
      return {
        ok: true,
        upsertedCount: 0,
        autoPaidCount: 0,
        missingAnnouncements: [
          { symbol: 'VOO', name: 'Vanguard S&P 500', reason: '海外／基金標的查無台股公開公告，請手動確認/填寫' },
          { symbol: 'CN_FUND', name: '中國精選人民幣基金', reason: '海外／基金標的查無台股公開公告，請手動確認/填寫' }
        ],
        dividends: store.dividends,
        transactions: store.transactions
      };
    }

    return { ok: true };
  }

  var StockApi = {
    getApiUrl: getApiUrl,
    setApiUrl: setApiUrl,
    saveSession: saveSession,
    getSession: getSession,
    clearSession: clearSession,
    setUnauthorizedHandler: setUnauthorizedHandler,
    withButtonLock: withButtonLock,
    login: login,
    enterDemoMode: enterDemoMode,
    post: post
  };

  root.StockApi = StockApi;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = StockApi;
  }
})(typeof window !== 'undefined' ? window : globalThis);
