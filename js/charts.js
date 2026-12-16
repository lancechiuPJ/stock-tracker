(function (root) {
  var calc = root.StockCalc || (typeof require === 'function' ? require('./calculator.js') : null);
  var instances = {};

  var PALETTE = [
    '#2563eb', '#0f766e', '#d97706', '#dc2626',
    '#7c3aed', '#0891b2', '#be185d', '#4f46e5'
  ];

  function destroyChart(canvasId) {
    if (instances[canvasId]) {
      try {
        instances[canvasId].destroy();
      } catch (err) {
        // ignore destroy errors
      }
      delete instances[canvasId];
    }
  }

  function destroyAll() {
    Object.keys(instances).forEach(destroyChart);
  }

  function getCanvasCtx(canvasId) {
    if (typeof Chart === 'undefined' || typeof document === 'undefined') return null;
    var el = document.getElementById(canvasId);
    if (!el || typeof el.getContext !== 'function') return null;
    return el.getContext('2d');
  }

  function renderDoughnut(canvasId, items) {
    destroyChart(canvasId);
    var ctx = getCanvasCtx(canvasId);
    if (!ctx) return;

    var list = (items || []).filter(function (it) { return Number(it.marketValueTwd || 0) > 0; });
    if (list.length === 0) {
      return;
    }

    var total = list.reduce(function (sum, it) { return sum + Number(it.marketValueTwd || 0); }, 0);
    instances[canvasId] = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: list.map(function (it) { return it.label; }),
        datasets: [{
          data: list.map(function (it) { return it.marketValueTwd; }),
          backgroundColor: list.map(function (_, idx) { return PALETTE[idx % PALETTE.length]; }),
          borderWidth: 2,
          borderColor: '#ffffff'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 } } },
          tooltip: {
            callbacks: {
              label: function (context) {
                var val = Number(context.raw || 0);
                var pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
                var moneyStr = calc ? calc.formatMoney(val, 'TWD') : ('NT$' + val.toLocaleString());
                return context.label + ': ' + moneyStr + ' (' + pct + '%)';
              }
            }
          }
        }
      }
    });
  }

  function renderCategoryChart(canvasId, byCategory) {
    renderDoughnut(canvasId, byCategory);
  }

  function renderRegionChart(canvasId, byRegion) {
    renderDoughnut(canvasId, byRegion);
  }

  function renderMonthlyDividendChart(canvasId, matrix) {
    destroyChart(canvasId);
    var ctx = getCanvasCtx(canvasId);
    if (!ctx || !matrix || !Array.isArray(matrix.rows)) return;

    var labels = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    var datasets = matrix.rows.map(function (row, idx) {
      return {
        label: row.member,
        data: row.months,
        backgroundColor: PALETTE[idx % PALETTE.length],
        borderRadius: 4
      };
    });

    instances[canvasId] = new Chart(ctx, {
      type: 'bar',
      data: { labels: labels, datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true },
          y: {
            stacked: true,
            beginAtZero: true,
            ticks: {
              callback: function (value) {
                return 'NT$' + Number(value).toLocaleString();
              }
            }
          }
        },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12 } },
          tooltip: {
            callbacks: {
              label: function (context) {
                var val = Number(context.raw || 0);
                var moneyStr = calc ? calc.formatMoney(val, 'TWD') : ('NT$' + val.toLocaleString());
                return context.dataset.label + ': ' + moneyStr;
              }
            }
          }
        }
      }
    });
  }

  var StockCharts = {
    renderCategoryChart: renderCategoryChart,
    renderRegionChart: renderRegionChart,
    renderMonthlyDividendChart: renderMonthlyDividendChart,
    destroyAll: destroyAll
  };

  root.StockCharts = StockCharts;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = StockCharts;
  }
})(typeof window !== 'undefined' ? window : globalThis);
