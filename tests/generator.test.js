const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let seed = 0x87654321;
const seededMath = Object.create(Math);
seededMath.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const context = vm.createContext({
  console, Date, Math: seededMath, setTimeout,
  requestAnimationFrame: cb => cb(),
});
for (const name of ['data.js', 'validation.js', 'generator.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context, { filename: name });
}
const run = code => vm.runInContext(code, context);
run(`
  SHIFTS = DEFAULT_SHIFTS.map(s => ({ ...s })); rebuildMaps();
  employees = Array.from({ length: 6 }, (_, i) => ({ id: 'e' + i }));
  schedule = {};
  _setGenLoading = () => {};
  undoPush = () => {};
  save = () => {};
  render = () => {};
  showToast = message => { globalThis.lastToast = message; };
`);

(async () => {
  for (const [count, year, month, days] of [[6, 2026, 12, 31], [5, 2027, 1, 31], [4, 2026, 12, 31], [4, 2027, 1, 31], [4, 2027, 2, 28], [3, 2027, 1, 31]]) {
    run(`employees = Array.from({ length: ${count} }, (_, i) => ({ id: 'e' + i })); schedule = {};`);
    context.lastToast = '';
    await run(`_runGenerator(${year}, ${month}, ${days}, employees)`);
    assert.match(context.lastToast, /排班已生成/, `${count} workers should generate a schedule`);
    for (const emp of run('employees')) {
      const result = run(`_getViolations('${emp.id}', ${year}, ${month})`);
      assert.equal(result.reasons.length, 0, `${emp.id} has employee-rule violations`);
      const counts = run(`['night', 'day', 'evening'].map(s =>
        Array.from({ length: ${days} }, (_, i) => getShift('${emp.id}', ds(${year}, ${month}, i + 1)))
          .filter(shift => shift === s).length)`);
      if (count >= 4) assert.ok(Math.max(...counts) - Math.min(...counts) <= 3,
        `${count} workers: ${emp.id} has an uneven shift mix: ${counts}`);
    }
    for (let d = 1; d <= days; d++) {
      context.day = d;
      const working = run(`employees.filter(e => { const s = getShift(e.id, ds(${year}, ${month}, day)); return s && s !== 'off'; }).length`);
      if (count === 4) assert.ok(working >= 2, `${year}-${month}-${d} must have at least two workers`);
      const dayCheck = run(`_getDayViolations(${year}, ${month}, day)`);
      assert.equal(dayCheck.violations.length, Math.max(0, 3 - working),
        `${count} workers: ${year}-${month}-${d} should flag every uncovered shift`);
      assert.equal(run(`_getDayViolations(${year}, ${month}, day, true).hasViol`), false,
        `${count} workers: ${year}-${month}-${d} violates available-worker priority`);
      assert.equal(run(`employees.every(e => !!getShift(e.id, ds(${year}, ${month}, day)))`), true);
    }
    const shiftTotals = run(`['night', 'day', 'evening'].map(s =>
      employees.reduce((sum, e) => sum + Array.from({ length: ${days} }, (_, i) =>
        getShift(e.id, ds(${year}, ${month}, i + 1)) === s ? 1 : 0).reduce((a, b) => a + b, 0), 0))`);
    if (count >= 5) assert.ok(Math.max(...shiftTotals) - Math.min(...shiftTotals) <= 1,
      `${count}-worker shift totals should be nearly equal: ${shiftTotals}`);
    if (count === 4) {
      const shortDays = run(`Array.from({ length: ${days} }, (_, i) => i + 1).filter(d =>
        employees.filter(e => { const s = getShift(e.id, ds(${year}, ${month}, d)); return s && s !== 'off'; }).length === 2)`);
      assert.ok(shortDays.length > 0, 'four-worker test should include a two-worker day');
      for (const d of shortDays) {
        context.day = d;
        assert.equal(run(`employees.filter(e => getShift(e.id, ds(${year}, ${month}, day)) === 'day').length`), 1);
        assert.equal(run(`employees.filter(e => getShift(e.id, ds(${year}, ${month}, day)) === 'evening').length`), 1);
      }
      assert.equal(shortDays.length, 4 * 8 - days,
        'only the mathematically unavoidable days should need shortage priority');
      for (const d of shortDays) {
        context.day = d;
        assert.equal(run(`_getDayViolations(${year}, ${month}, day).coverageWarning`), true);
      }
      assert.match(context.lastToast, new RegExp(`${shortDays.length} 天有未覆盖班次`));
      if (days === 31) assert.ok(Math.max(...shiftTotals) - Math.min(...shiftTotals) <= 1,
        `four-worker shift totals should be nearly equal: ${shiftTotals}`);
    }
  }
  // Different randomized starts must still find the four unavoidable shortage
  // days in February, without trading amber warnings for red violations.
  for (const startSeed of [0x12345678, 0xfedcba98]) {
    seed = startSeed;
    run(`employees = Array.from({ length: 4 }, (_, i) => ({ id: 'e' + i })); schedule = {};`);
    context.lastToast = '';
    await run('_runGenerator(2027, 2, 28, employees)');
    assert.match(context.lastToast, /\u5df2\u751f\u6210/, `seed ${startSeed} should generate a schedule`);
    const coverage = run(`Array.from({ length: 28 }, (_, i) => _getDayViolations(2027, 2, i + 1))`);
    assert.equal(coverage.filter(day => day.coverageWarning).length, 4,
      `seed ${startSeed} should minimize amber days`);
    assert.equal(coverage.filter(day => day.hasViol && !day.coverageWarning).length, 0,
      `seed ${startSeed} must not produce red days`);
  }
  for (const startSeed of [0x12345678, 0xfedcba98, 0x10203040, 0x2468ace0]) {
    seed = startSeed;
    run(`employees = Array.from({ length: 4 }, (_, i) => ({ id: 'e' + i })); schedule = {};`);
    context.lastToast = '';
    await run('_runGenerator(2027, 1, 31, employees)');
    assert.match(context.lastToast, /\u5df2\u751f\u6210/, `seed ${startSeed} should generate a schedule`);
    const coverage = run(`Array.from({ length: 31 }, (_, i) => _getDayViolations(2027, 1, i + 1))`);
    assert.equal(coverage.filter(day => day.hasViol && !day.coverageWarning).length, 0,
      `seed ${startSeed} must not produce red days`);
    assert.equal(coverage.filter(day => day.coverageWarning).length, 1,
      `seed ${startSeed} should minimize amber days`);
  }
  for (const startSeed of [0x34567890, 0x789abcde, 0x10203040, 0xfedcba98, 0x2468ace0]) {
    seed = startSeed;
    run(`employees = Array.from({ length: 4 }, (_, i) => ({ id: 'e' + i })); schedule = {};`);
    for (const [year, month, days] of [[2026, 12, 31], [2027, 1, 31], [2027, 2, 28]]) {
      context.lastToast = '';
      await run(`_runGenerator(${year}, ${month}, ${days}, employees)`);
      assert.match(context.lastToast, /\u5df2\u751f\u6210/, `${year}-${month} should generate after the prior month`);
      const coverage = run(`Array.from({ length: ${days} }, (_, i) => _getDayViolations(${year}, ${month}, i + 1))`);
      assert.equal(coverage.filter(day => day.hasViol && !day.coverageWarning).length, 0,
        `${year}-${month} must not produce red days`);
      assert.equal(coverage.filter(day => day.coverageWarning).length, 32 - days,
        `${year}-${month} should minimize amber days after the prior month`);
    }
  }
  console.log('Full-month generator and validation checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
