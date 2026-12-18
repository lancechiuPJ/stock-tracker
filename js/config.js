(function (root) {
  var APP_CONFIG = {
    // 部署 Google Apps Script Web App 後，可將網址貼在此處，或直接於登入頁「設定 GAS Web App API 網址」儲存
    GAS_API_URL: 'https://script.google.com/macros/s/AKfycbys7a5IsM07EzwdSCTVy-nNfmHWC_2IOBEczde9Tt4T278PcUbU2Khz_uf30np2MgvH/exec',
    APP_VERSION: '2.4',
    STORAGE_KEYS: {
      SESSION: 'stock_app_session_v23',
      API_URL: 'stock_app_api_url_v23',
      DEMO_DATA: 'stock_app_demo_data_v23'
    },
    CURRENCIES: ['TWD', 'USD', 'CNY', 'ZAR'],
    ASSET_CATEGORIES: [
      '台股',
      '台股股票ETF',
      '台股債券ETF',
      '美股ETF',
      '人民幣共同基金',
      '海外債券基金'
    ],
    OP_TYPES: ['買進', '賣出', '現金股利', '股票股利', '入金', '出金']
  };

  root.APP_CONFIG = APP_CONFIG;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = APP_CONFIG;
  }
})(typeof window !== 'undefined' ? window : globalThis);
