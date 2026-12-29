// The "live tracking" readout.
const ROWS = 10;

export class Panel {
  constructor(root) {
    this.stats = root.querySelector('[data-stats]');
    this.counts = root.querySelector('[data-counts]');
    this.log = root.querySelector('[data-log]');
  }

  add(what, result, color = '#8d98a5') {
    const row = document.createElement('li');
    const a = document.createElement('span'), b = document.createElement('span');
    a.textContent = `> ${what}`; a.style.color = color;
    b.textContent = `→ ${result}`;
    row.append(a, b);
    this.log.append(row);
    while (this.log.children.length > ROWS) this.log.firstChild.remove();
  }

  status({ fps, ms, hands, strings }) {
    this.stats.textContent = fps ? `${fps} fps  ${ms} ms` : 'mouse';
    this.counts.textContent = `hands ${hands}   points ${hands * 21}   strings ${strings}`;
  }
}
