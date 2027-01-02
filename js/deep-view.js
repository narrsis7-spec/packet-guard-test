(function (PG) {
  'use strict';
  // 적 위에만 먹물을 얹는다. 예고선과 적 탄은 위쪽 층에서 그린다.
  PG.View.prototype.krakenInk = function (e) {
    if (!e || e.type !== 'kraken_boss' || !(e.inkT > 0)) return;
    var alpha = Math.min(1, e.inkT / .15);
    this.R.disc(1, e.inkX, e.inkY, 170, .01, .02, .05, .48 * alpha);
    this.R.ring(1, e.inkX, e.inkY, 168, 5, .74, .42, 1.15, .7 * alpha);
    this.R.ring(1, e.inkX, e.inkY, 157, 12, .45, .18, .8, .28 * alpha);
  };
})(globalThis.PG = globalThis.PG || {});
