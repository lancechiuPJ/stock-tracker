(function (root) {
  function roundNum(val, digits) {
    var d = typeof digits === 'number' ? digits : 2;
    var n = Number(val);
    if (!isFinite(n)) return 0;
    var factor = Math.pow(10, d);
    return Math.round((n + Number.EPSILON) * factor) / factor;
  }

  function toNum(val, fallback) {
    var def = arguments.length >= 2 ? fallback : 0;
    if (val === null || val === undefined || val === '') return def;
    var n = Number(String(val).replace(/,/g, '').trim());
    return isFinite(n) ? n : def;
  }

  function getFeeRule(assetCategory, settings) {
    var rules = (settings && Array.isArray(settings.feeRules)) ? settings.feeRules : [];
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].category === assetCategory) return rules[i];
    }
    return { category: assetCategory || '其他', buyFeeRate: 0, sellFeeRate: 0, discount: 1, minFee: 0, sellTaxRate: 0, region: '其他' };
  }

  function getLatestFx(currency, settings) {
    if (!currency || currency === 'TWD') return 1;
    var fx = (settings && settings.fx) ? settings.fx : {};
    if (currency === 'USD') return toNum(fx.usdTwd, 32.5);
    if (currency === 'CNY') return toNum(fx.cnyTwd, 4.45);
    if (currency === 'ZAR') return toNum(fx.zarTwd, 1.75);
    return 1;
  }

  function normalizeMemberFilter(filterMembers) {
    if (filterMembers === null || filterMembers === undefined || filterMembers === 'ALL') {
      return null;
    }
    if (Array.isArray(filterMembers)) {
      if (filterMembers.indexOf('ALL') !== -1) return null;
      var map = {};
      for (var i = 0; i < filterMembers.length; i++) {
        var name = String(filterMembers[i] || '').trim();
        if (name) map[name] = true;
      }
      return map;
    }
    var single = String(filterMembers).trim();
    if (!single || single === 'ALL') return null;
    var out = {};
    out[single] = true;
    return out;
  }

  function isMemberSelected(memberName, filterSet) {
    if (!filterSet) return true;
    return Boolean(filterSet[String(memberName || '').trim()]);
  }

  /**
   * 依資產類別參數自動計算手續費與證交稅
   */
  function calcFeeAndTax(params, settings) {
    var opType = params.opType || '買進';
    var amountOriginal = Math.max(0, toNum(params.amountOriginal, 0));
    var currency = params.currency || 'TWD';
    var assetCategory = params.assetCategory || '台股';

    if (opType !== '買進' && opType !== '賣出') {
      return { feeOriginal: 0, taxOriginal: 0 };
    }

    var rule = getFeeRule(assetCategory, settings);
    var rate = opType === '買進' ? toNum(rule.buyFeeRate, 0) : toNum(rule.sellFeeRate, 0);
    var discount = toNum(rule.discount, 1);
    var minFee = toNum(rule.minFee, 0);
    var sellTaxRate = toNum(rule.sellTaxRate, 0);

    var rawFee = amountOriginal * rate * discount;
    var feeOriginal = 0;
    if (amountOriginal > 0 && rate > 0) {
      if (currency === 'TWD') {
        feeOriginal = Math.max(minFee, Math.floor(rawFee));
      } else {
        feeOriginal = Math.max(minFee, roundNum(rawFee, 2));
      }
    }

    var taxOriginal = 0;
    if (opType === '賣出' && amountOriginal > 0 && sellTaxRate > 0) {
      taxOriginal = currency === 'TWD'
        ? Math.floor(amountOriginal * sellTaxRate)
        : roundNum(amountOriginal * sellTaxRate, 2);
    }

    return { feeOriginal: feeOriginal, taxOriginal: taxOriginal };
  }

  /**
   * 核心投資組合計算：分帳戶獨立加權平均成本、雙軌匯率、含息成本、分幣別現金池
   */
  function computePortfolio(data, filterMembers) {
    var filterSet = normalizeMemberFilter(filterMembers);
    var settings = (data && data.settings) ? data.settings : {};
    var transactions = (data && Array.isArray(data.transactions)) ? data.transactions : [];
    var quotes = (data && Array.isArray(data.quotes)) ? data.quotes : [];
    var accounts = Array.isArray(settings.accounts) ? settings.accounts : [];

    var quoteMap = {};
    for (var q = 0; q < quotes.length; q++) {
      quoteMap[quotes[q].symbol] = quotes[q];
    }

    // 初始化各帳戶四幣別現金池
    var cashPools = {};
    var memberOrder = [];
    function ensurePool(memberName) {
      if (!memberName) return null;
      if (!cashPools[memberName]) {
        memberOrder.push(memberName);
        cashPools[memberName] = {
          member: memberName,
          initial: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
          deposit: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
          withdraw: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
          netTx: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
          remaining: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
          initialEquivTwd: 0,
          remainingEquivTwd: 0
        };
      }
      return cashPools[memberName];
    }

    for (var a = 0; a < accounts.length; a++) {
      var acc = accounts[a];
      var p = ensurePool(acc.name);
      if (p) {
        p.initial.TWD = toNum(acc.initialCashTwd, 0);
        p.initial.USD = toNum(acc.initialCashUsd, 0);
        p.initial.CNY = toNum(acc.initialCashCny, 0);
        p.initial.ZAR = toNum(acc.initialCashZar, 0);
      }
    }

    // 依交易日期升冪排序（保留原始索引穩定排序）
    var indexedTxs = transactions.map(function (tx, idx) { return { tx: tx, idx: idx }; });
    indexedTxs.sort(function (a, b) {
      var da = String(a.tx.tradeDate || '');
      var db = String(b.tx.tradeDate || '');
      if (da !== db) return da.localeCompare(db);
      return a.idx - b.idx;
    });

    // 以 (member, symbol) 獨立計算加權平均成本
    var accountLots = {};
    for (var i = 0; i < indexedTxs.length; i++) {
      var tx = indexedTxs[i].tx;
      var member = String(tx.member || '').trim();
      var pool = ensurePool(member);
      var cur = tx.currency || 'TWD';
      var op = tx.opType || '買進';
      var netOrig = toNum(tx.netOriginal, 0);
      var netTwd = toNum(tx.netTwd, 0);

      if (pool) {
        if (pool.initial[cur] === undefined) {
          pool.initial[cur] = 0;
          pool.deposit[cur] = 0;
          pool.withdraw[cur] = 0;
          pool.netTx[cur] = 0;
          pool.remaining[cur] = 0;
        }
        if (op === '入金') {
          pool.deposit[cur] += Math.abs(netOrig);
        } else if (op === '出金') {
          pool.withdraw[cur] += Math.abs(netOrig);
        } else {
          pool.netTx[cur] += netOrig;
        }
      }

      if (op === '入金' || op === '出金' || !tx.symbol || tx.symbol === 'CASH' || tx.assetCategory === '現金') {
        continue;
      }

      var lotKey = member + '||' + tx.symbol;
      if (!accountLots[lotKey]) {
        var qMeta = quoteMap[tx.symbol];
        accountLots[lotKey] = {
          member: member,
          symbol: tx.symbol,
          name: tx.name || (qMeta ? qMeta.name : ''),
          assetCategory: tx.assetCategory || (qMeta ? qMeta.assetCategory : '台股'),
          currency: cur,
          shares: 0,
          costTwd: 0,
          costOriginal: 0,
          realizedPricePnlTwd: 0,
          paidDividendTwd: 0,
          paidDividendOriginal: 0
        };
      }

      var lot = accountLots[lotKey];
      var shares = toNum(tx.shares, 0);

      if (op === '買進') {
        lot.shares += shares;
        lot.costTwd += Math.abs(netTwd);
        lot.costOriginal += Math.abs(netOrig);
      } else if (op === '股票股利') {
        lot.shares += shares;
      } else if (op === '賣出') {
        var sellShares = Math.min(shares, lot.shares);
        var avgCostTwd = lot.shares > 0 ? lot.costTwd / lot.shares : 0;
        var avgCostOrig = lot.shares > 0 ? lot.costOriginal / lot.shares : 0;
        var reducedTwd = avgCostTwd * sellShares;
        var reducedOrig = avgCostOrig * sellShares;
        lot.shares = roundNum(lot.shares - sellShares, 6);
        lot.costTwd = Math.max(0, lot.costTwd - reducedTwd);
        lot.costOriginal = Math.max(0, lot.costOriginal - reducedOrig);
        lot.realizedPricePnlTwd += (netTwd - reducedTwd);
      } else if (op === '現金股利') {
        lot.paidDividendTwd += netTwd;
        lot.paidDividendOriginal += netOrig;
      }
    }

    // 結算每個成員的現金池與持股總計
    var memberSummaryMap = {};
    for (var m = 0; m < memberOrder.length; m++) {
      var mName = memberOrder[m];
      var cp = cashPools[mName];
      ['TWD', 'USD', 'CNY', 'ZAR'].forEach(function (c) {
        cp.remaining[c] = roundNum(cp.initial[c] + cp.deposit[c] - cp.withdraw[c] + cp.netTx[c], c === 'TWD' ? 0 : 2);
      });
      cp.initialEquivTwd = roundNum(
        cp.initial.TWD +
        cp.initial.USD * getLatestFx('USD', settings) +
        cp.initial.CNY * getLatestFx('CNY', settings) +
        cp.initial.ZAR * getLatestFx('ZAR', settings),
        0
      );
      cp.remainingEquivTwd = roundNum(
        cp.remaining.TWD +
        cp.remaining.USD * getLatestFx('USD', settings) +
        cp.remaining.CNY * getLatestFx('CNY', settings) +
        cp.remaining.ZAR * getLatestFx('ZAR', settings),
        0
      );
      memberSummaryMap[mName] = {
        member: mName,
        cashPool: cp,
        holdingCostTwd: 0,
        marketValueTwd: 0,
        unrealizedPnlTwd: 0,
        realizedPricePnlTwd: 0,
        paidDividendTwd: 0,
        realizedTotalPnlTwd: 0,
        totalPnlInclDivTwd: 0
      };
    }

    // 先計算每個 (member, symbol) 的現值與未實現損益，並彙總至 memberSummaryMap
    var lotKeys = Object.keys(accountLots);
    var mergedHoldingsMap = {};
    var filteredRealizedPricePnlTwd = 0;
    var filteredPaidDividendTwd = 0;

    for (var lk = 0; lk < lotKeys.length; lk++) {
      var item = accountLots[lotKeys[lk]];
      var qInfo = quoteMap[item.symbol];
      var currentPrice = qInfo ? toNum(qInfo.price, 0) : 0;
      var fxLatest = getLatestFx(item.currency, settings);
      var mvOrig = item.shares * currentPrice;
      var mvTwd = mvOrig * fxLatest;
      var sellEst = item.shares > 0
        ? calcFeeAndTax({ opType: '賣出', amountOriginal: mvOrig, currency: item.currency, assetCategory: item.assetCategory }, settings)
        : { feeOriginal: 0, taxOriginal: 0 };
      var estSellCostTwd = (sellEst.feeOriginal + sellEst.taxOriginal) * fxLatest;
      var unrealTwd = item.shares > 0 ? (mvTwd - estSellCostTwd - item.costTwd) : 0;

      var ms = memberSummaryMap[item.member];
      if (ms) {
        if (item.shares > 0) {
          ms.holdingCostTwd += item.costTwd;
          ms.marketValueTwd += mvTwd;
          ms.unrealizedPnlTwd += unrealTwd;
        }
        ms.realizedPricePnlTwd += item.realizedPricePnlTwd;
        ms.paidDividendTwd += item.paidDividendTwd;
      }

      if (isMemberSelected(item.member, filterSet)) {
        filteredRealizedPricePnlTwd += item.realizedPricePnlTwd;
        filteredPaidDividendTwd += item.paidDividendTwd;

        if (item.shares > 0) {
          if (!mergedHoldingsMap[item.symbol]) {
            mergedHoldingsMap[item.symbol] = {
              symbol: item.symbol,
              name: item.name,
              assetCategory: item.assetCategory,
              currency: item.currency,
              shares: 0,
              costTwd: 0,
              costOriginal: 0,
              realizedPricePnlTwd: 0,
              paidDividendTwd: 0,
              paidDividendOriginal: 0
            };
          }
          var mh = mergedHoldingsMap[item.symbol];
          mh.shares += item.shares;
          mh.costTwd += item.costTwd;
          mh.costOriginal += item.costOriginal;
          mh.realizedPricePnlTwd += item.realizedPricePnlTwd;
          mh.paidDividendTwd += item.paidDividendTwd;
          mh.paidDividendOriginal += item.paidDividendOriginal;
        }
      }
    }

    var memberSummaries = memberOrder.map(function (name) {
      var s = memberSummaryMap[name];
      s.holdingCostTwd = roundNum(s.holdingCostTwd, 0);
      s.marketValueTwd = roundNum(s.marketValueTwd, 0);
      s.unrealizedPnlTwd = roundNum(s.unrealizedPnlTwd, 0);
      s.realizedPricePnlTwd = roundNum(s.realizedPricePnlTwd, 0);
      s.paidDividendTwd = roundNum(s.paidDividendTwd, 0);
      s.realizedTotalPnlTwd = roundNum(s.realizedPricePnlTwd + s.paidDividendTwd, 0);
      s.totalPnlInclDivTwd = roundNum(s.unrealizedPnlTwd + s.realizedTotalPnlTwd, 0);
      return s;
    });

    // 建立最終顯示的持股明細陣列（含全體合併均價）
    var holdings = [];
    var totalCostTwd = 0;
    var totalMarketValueTwd = 0;
    var totalUnrealizedPnlTwd = 0;

    var hSymbols = Object.keys(mergedHoldingsMap);
    for (var hs = 0; hs < hSymbols.length; hs++) {
      var mItem = mergedHoldingsMap[hSymbols[hs]];
      if (mItem.shares <= 0) continue;

      var qData = quoteMap[mItem.symbol];
      var price = qData ? toNum(qData.price, 0) : 0;
      var fxRateLatest = getLatestFx(mItem.currency, settings);
      var mvOriginal = mItem.shares * price;
      var mvTwdVal = mvOriginal * fxRateLatest;
      var estCosts = calcFeeAndTax({
        opType: '賣出',
        amountOriginal: mvOriginal,
        currency: mItem.currency,
        assetCategory: mItem.assetCategory
      }, settings);
      var estCostsTwd = (estCosts.feeOriginal + estCosts.taxOriginal) * fxRateLatest;
      var unrealizedTwd = mvTwdVal - estCostsTwd - mItem.costTwd;
      var realizedTotal = mItem.realizedPricePnlTwd + mItem.paidDividendTwd;
      var totalInclDiv = unrealizedTwd + realizedTotal;

      var avgCostOrig = mItem.costOriginal / mItem.shares;
      var avgCostExDiv = mItem.costTwd / mItem.shares;
      var avgCostInclDiv = (mItem.costTwd - mItem.paidDividendTwd) / mItem.shares;

      totalCostTwd += mItem.costTwd;
      totalMarketValueTwd += mvTwdVal;
      totalUnrealizedPnlTwd += unrealizedTwd;

      holdings.push({
        symbol: mItem.symbol,
        name: mItem.name,
        assetCategory: mItem.assetCategory,
        currency: mItem.currency,
        market: qData ? qData.market : '',
        fetchStatus: qData ? qData.fetchStatus : '',
        shares: roundNum(mItem.shares, 4),
        currentPrice: price,
        fxLatest: fxRateLatest,
        avgCostOriginal: roundNum(avgCostOrig, 4),
        avgCostExDivTwd: roundNum(avgCostExDiv, 2),
        avgCostInclDivTwd: roundNum(avgCostInclDiv, 2),
        isBreakEven: avgCostInclDiv <= 0,
        costTwd: roundNum(mItem.costTwd, 0),
        costOriginal: roundNum(mItem.costOriginal, 2),
        marketValueOriginal: roundNum(mvOriginal, 2),
        marketValueTwd: roundNum(mvTwdVal, 0),
        estSellCostsTwd: roundNum(estCostsTwd, 0),
        unrealizedPnlTwd: roundNum(unrealizedTwd, 0),
        realizedPricePnlTwd: roundNum(mItem.realizedPricePnlTwd, 0),
        paidDividendTwd: roundNum(mItem.paidDividendTwd, 0),
        realizedTotalPnlTwd: roundNum(realizedTotal, 0),
        totalPnlInclDivTwd: roundNum(totalInclDiv, 0),
        unrealizedReturnPct: mItem.costTwd > 0 ? roundNum((unrealizedTwd / mItem.costTwd) * 100, 2) : 0,
        totalReturnPct: mItem.costTwd > 0 ? roundNum((totalInclDiv / mItem.costTwd) * 100, 2) : 0,
        weightByValuePct: 0,
        weightByCostPct: 0
      });
    }

    // 計算比重與結構圖表資料
    var categoryMap = {};
    var regionMap = {};
    for (var hi = 0; hi < holdings.length; hi++) {
      var hd = holdings[hi];
      hd.weightByValuePct = totalMarketValueTwd > 0 ? roundNum((hd.marketValueTwd / totalMarketValueTwd) * 100, 2) : 0;
      hd.weightByCostPct = totalCostTwd > 0 ? roundNum((hd.costTwd / totalCostTwd) * 100, 2) : 0;

      if (!categoryMap[hd.assetCategory]) {
        categoryMap[hd.assetCategory] = { label: hd.assetCategory, marketValueTwd: 0, costTwd: 0 };
      }
      categoryMap[hd.assetCategory].marketValueTwd += hd.marketValueTwd;
      categoryMap[hd.assetCategory].costTwd += hd.costTwd;

      var region = getFeeRule(hd.assetCategory, settings).region || '其他';
      if (!regionMap[region]) {
        regionMap[region] = { label: region, marketValueTwd: 0, costTwd: 0 };
      }
      regionMap[region].marketValueTwd += hd.marketValueTwd;
      regionMap[region].costTwd += hd.costTwd;
    }

    var byCategory = Object.keys(categoryMap).map(function (k) {
      var it = categoryMap[k];
      return {
        label: it.label,
        marketValueTwd: roundNum(it.marketValueTwd, 0),
        costTwd: roundNum(it.costTwd, 0),
        pctByValue: totalMarketValueTwd > 0 ? roundNum((it.marketValueTwd / totalMarketValueTwd) * 100, 2) : 0
      };
    });

    var byRegion = Object.keys(regionMap).map(function (k) {
      var it = regionMap[k];
      return {
        label: it.label,
        marketValueTwd: roundNum(it.marketValueTwd, 0),
        costTwd: roundNum(it.costTwd, 0),
        pctByValue: totalMarketValueTwd > 0 ? roundNum((it.marketValueTwd / totalMarketValueTwd) * 100, 2) : 0
      };
    });

    // 篩選後的現金池合計與已選成員明細／合計列
    var filteredCash = {
      initial: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
      initialEquivTwd: 0,
      remaining: { TWD: 0, USD: 0, CNY: 0, ZAR: 0 },
      remainingEquivTwd: 0
    };
    var filteredMemberSummaries = [];
    var filteredMemberTotal = {
      initialEquivTwd: 0,
      remainingEquivTwd: 0,
      holdingCostTwd: 0,
      marketValueTwd: 0,
      unrealizedPnlTwd: 0,
      realizedTotalPnlTwd: 0,
      totalPnlInclDivTwd: 0
    };

    for (var msIdx = 0; msIdx < memberSummaries.length; msIdx++) {
      var mSum = memberSummaries[msIdx];
      if (!isMemberSelected(mSum.member, filterSet)) continue;
      filteredMemberSummaries.push(mSum);
      ['TWD', 'USD', 'CNY', 'ZAR'].forEach(function (c) {
        filteredCash.initial[c] += mSum.cashPool.initial[c];
        filteredCash.remaining[c] += mSum.cashPool.remaining[c];
      });
      filteredCash.initialEquivTwd += mSum.cashPool.initialEquivTwd;
      filteredCash.remainingEquivTwd += mSum.cashPool.remainingEquivTwd;

      filteredMemberTotal.initialEquivTwd += mSum.cashPool.initialEquivTwd;
      filteredMemberTotal.remainingEquivTwd += mSum.cashPool.remainingEquivTwd;
      filteredMemberTotal.holdingCostTwd += mSum.holdingCostTwd;
      filteredMemberTotal.marketValueTwd += mSum.marketValueTwd;
      filteredMemberTotal.unrealizedPnlTwd += mSum.unrealizedPnlTwd;
      filteredMemberTotal.realizedTotalPnlTwd += mSum.realizedTotalPnlTwd;
      filteredMemberTotal.totalPnlInclDivTwd += mSum.totalPnlInclDivTwd;
    }
    ['TWD', 'USD', 'CNY', 'ZAR'].forEach(function (c) {
      filteredCash.initial[c] = roundNum(filteredCash.initial[c], c === 'TWD' ? 0 : 2);
      filteredCash.remaining[c] = roundNum(filteredCash.remaining[c], c === 'TWD' ? 0 : 2);
    });
    filteredCash.initialEquivTwd = roundNum(filteredCash.initialEquivTwd, 0);
    filteredCash.remainingEquivTwd = roundNum(filteredCash.remainingEquivTwd, 0);

    var realizedTotalAll = filteredRealizedPricePnlTwd + filteredPaidDividendTwd;
    var totalPnlInclDivAll = totalUnrealizedPnlTwd + realizedTotalAll;

    return {
      filterMember: filterMembers || 'ALL',
      holdings: holdings,
      summary: {
        totalCostTwd: roundNum(totalCostTwd, 0),
        totalMarketValueTwd: roundNum(totalMarketValueTwd, 0),
        unrealizedPnlTwd: roundNum(totalUnrealizedPnlTwd, 0),
        realizedPricePnlTwd: roundNum(filteredRealizedPricePnlTwd, 0),
        paidDividendTwd: roundNum(filteredPaidDividendTwd, 0),
        realizedPnlTwd: roundNum(realizedTotalAll, 0),
        totalPnlInclDivTwd: roundNum(totalPnlInclDivAll, 0),
        totalReturnPct: totalCostTwd > 0 ? roundNum((totalPnlInclDivAll / totalCostTwd) * 100, 2) : 0,
        cashPool: filteredCash
      },
      memberSummaries: memberSummaries,
      filteredMemberSummaries: filteredMemberSummaries,
      filteredMemberTotal: filteredMemberTotal,
      byCategory: byCategory,
      byRegion: byRegion
    };
  }

  /**
   * 定期定額計畫累計投入與獨立盈虧統計
   */
  function computeDcaPerformance(data, filterMembers, currentYm) {
    var filterSet = normalizeMemberFilter(filterMembers);
    var plans = (data && Array.isArray(data.dcaPlans)) ? data.dcaPlans : [];
    var txs = (data && Array.isArray(data.transactions)) ? data.transactions : [];
    var quotes = (data && Array.isArray(data.quotes)) ? data.quotes : [];
    var settings = (data && data.settings) ? data.settings : {};
    var ym = currentYm || new Date().toISOString().slice(0, 7);

    var quoteMap = {};
    for (var q = 0; q < quotes.length; q++) quoteMap[quotes[q].symbol] = quotes[q];

    return plans
      .filter(function (p) { return isMemberSelected(p.member, filterSet); })
      .map(function (p) {
        var linked = txs.filter(function (t) {
          return t.dcaPlanId === p.planId && (t.opType === '買進' || t.opType === '股票股利');
        });
        var totalInvestedOrig = 0;
        var totalInvestedTwd = 0;
        var totalShares = 0;
        for (var i = 0; i < linked.length; i++) {
          totalShares += toNum(linked[i].shares, 0);
          if (linked[i].opType === '買進') {
            totalInvestedOrig += Math.abs(toNum(linked[i].netOriginal, 0));
            totalInvestedTwd += Math.abs(toNum(linked[i].netTwd, 0));
          }
        }
        var qInfo = quoteMap[p.symbol];
        var currentPrice = qInfo ? toNum(qInfo.price, 0) : 0;
        var fxLatest = getLatestFx(p.currency, settings);
        var marketValueOrig = totalShares * currentPrice;
        var marketValueTwd = marketValueOrig * fxLatest;
        var pnlTwd = marketValueTwd - totalInvestedTwd;

        return Object.assign({}, p, {
          executionCount: linked.length,
          totalShares: roundNum(totalShares, 4),
          totalInvestedOriginal: roundNum(totalInvestedOrig, 2),
          totalInvestedTwd: roundNum(totalInvestedTwd, 0),
          avgCostOriginal: totalShares > 0 ? roundNum(totalInvestedOrig / totalShares, 4) : 0,
          avgCostTwd: totalShares > 0 ? roundNum(totalInvestedTwd / totalShares, 2) : 0,
          currentPrice: currentPrice,
          marketValueOriginal: roundNum(marketValueOrig, 2),
          marketValueTwd: roundNum(marketValueTwd, 0),
          unrealizedPnlTwd: roundNum(pnlTwd, 0),
          returnPct: totalInvestedTwd > 0 ? roundNum((pnlTwd / totalInvestedTwd) * 100, 2) : 0,
          isDueThisMonth: p.enabled === '啟用' && p.lastConfirmedYm !== ym
        });
      });
  }

  /**
   * 每月各帳戶可領股息矩陣（支援年度、口徑 ALL/PAID/PENDING、日期基準 PAY_DATE/EX_DIV_DATE）
   */
  function computeMonthlyDividendMatrix(dividends, accounts, options) {
    var opts = options || {};
    var year = String(opts.year || new Date().getFullYear());
    var scope = opts.scope || 'ALL';
    var dateBasis = opts.dateBasis || 'PAY_DATE';
    var memberFilterSet = normalizeMemberFilter(opts.memberFilter);

    var divs = Array.isArray(dividends) ? dividends : [];
    var accs = Array.isArray(accounts) ? accounts : [];

    var memberNames = [];
    var memberSet = {};
    function addMember(name) {
      if (!name || memberSet[name]) return;
      if (!isMemberSelected(name, memberFilterSet)) return;
      memberSet[name] = true;
      memberNames.push(name);
    }

    for (var a = 0; a < accs.length; a++) addMember(accs[a].name);
    for (var d = 0; d < divs.length; d++) addMember(divs[d].member);

    var matrixMap = {};
    for (var m = 0; m < memberNames.length; m++) {
      var itemsArr = [];
      for (var mi = 0; mi < 12; mi++) itemsArr.push([]);
      matrixMap[memberNames[m]] = {
        member: memberNames[m],
        months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        yearTotal: 0,
        itemsByMonth: itemsArr
      };
    }

    for (var i = 0; i < divs.length; i++) {
      var dv = divs[i];
      if (!isMemberSelected(dv.member, memberFilterSet)) continue;
      if (scope === 'PAID' && dv.status !== '已入帳') continue;
      if (scope === 'PENDING' && dv.status !== '待入帳') continue;

      var dateStr = dateBasis === 'EX_DIV_DATE'
        ? (dv.exDivDate || dv.payDate)
        : (dv.payDate || dv.exDivDate);
      if (!dateStr || String(dateStr).slice(0, 4) !== year) continue;

      var monthIdx = parseInt(String(dateStr).slice(5, 7), 10) - 1;
      if (monthIdx < 0 || monthIdx > 11) continue;

      var row = matrixMap[dv.member];
      if (!row) continue;
      var amt = toNum(dv.actualNetTwd, 0);
      row.months[monthIdx] = roundNum(row.months[monthIdx] + amt, 0);
      row.yearTotal = roundNum(row.yearTotal + amt, 0);
      row.itemsByMonth[monthIdx].push(dv);
    }

    var monthlyTotals = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    var grandTotal = 0;
    var rows = memberNames.map(function (name) {
      var r = matrixMap[name];
      for (var mo = 0; mo < 12; mo++) {
        monthlyTotals[mo] = roundNum(monthlyTotals[mo] + r.months[mo], 0);
      }
      grandTotal = roundNum(grandTotal + r.yearTotal, 0);
      return r;
    });

    return {
      year: year,
      scope: scope,
      dateBasis: dateBasis,
      rows: rows,
      monthlyTotals: monthlyTotals,
      grandTotal: grandTotal
    };
  }

  /* ==================== 金額與百分比格式化 ==================== */

  function formatNumber(val, decimals) {
    var d = typeof decimals === 'number' ? decimals : 0;
    var n = toNum(val, 0);
    return n.toLocaleString('zh-TW', {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    });
  }

  function formatMoney(val, currency) {
    var c = currency || 'TWD';
    var n = toNum(val, 0);
    var decimals = c === 'TWD' ? 0 : 2;
    var prefix = c === 'TWD' ? 'NT$' : (c === 'USD' ? 'US$' : (c === 'CNY' ? 'CN¥' : (c === 'ZAR' ? 'ZAR ' : c + ' ')));
    var sign = n < 0 ? '-' : '';
    return sign + prefix + formatNumber(Math.abs(n), decimals);
  }

  function formatPct(val) {
    var n = toNum(val, 0);
    var sign = n > 0 ? '+' : '';
    return sign + formatNumber(n, 2) + '%';
  }

  var StockCalc = {
    roundNum: roundNum,
    toNum: toNum,
    normalizeMemberFilter: normalizeMemberFilter,
    isMemberSelected: isMemberSelected,
    getFeeRule: getFeeRule,
    getLatestFx: getLatestFx,
    calcFeeAndTax: calcFeeAndTax,
    computePortfolio: computePortfolio,
    computeDcaPerformance: computeDcaPerformance,
    computeMonthlyDividendMatrix: computeMonthlyDividendMatrix,
    formatNumber: formatNumber,
    formatMoney: formatMoney,
    formatPct: formatPct
  };

  root.StockCalc = StockCalc;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = StockCalc;
  }
})(typeof window !== 'undefined' ? window : globalThis);
