// What the deleted conversations had cost, so "Harcama geçmişi" and today's total stay right after a transcript is gone.
// Only sums: [{ day, model, project, tokens, output, cost }] per day, model and project. No chat text, no ids.
const fs = require('fs');
const { writeFileAtomic } = require('./atomic');

const KEEP_DAYS = 180; // the page shows 90 at most
const DAY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/; // as collector.js writes it

const isSum = (n) => Number.isFinite(n) && n >= 0;
const valid = (r) => !!r && typeof r === 'object' && DAY.test(r.day) && typeof r.model === 'string' && typeof r.project === 'string' && [r.tokens, r.output, r.cost].every(isSum);
const time = (day) => {
  const [, y, m, d] = DAY.exec(day);
  return new Date(+y, m - 1, +d).getTime();
};

class SpendLog {
  constructor(file) {
    this.file = file;
    this.rows = [];
    try {
      const list = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (Array.isArray(list)) this.rows = list.filter(valid);
    } catch {}
  }

  add(rows, now = Date.now()) {
    const sums = new Map();
    for (const r of [...this.rows, ...rows]) {
      if (!valid(r) || now - time(r.day) > KEEP_DAYS * 86400_000) continue;
      const key = JSON.stringify([r.day, r.model, r.project]);
      const sum = sums.get(key) || { day: r.day, model: r.model, project: r.project, tokens: 0, output: 0, cost: 0 };
      for (const k of ['tokens', 'output', 'cost']) sum[k] += r[k];
      sums.set(key, sum);
    }
    this.rows = [...sums.values()];
    writeFileAtomic(this.file, JSON.stringify(this.rows), { json: true });
  }
}

module.exports = { SpendLog };
