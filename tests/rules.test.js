const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
let seed = 0x12345678;
const seededMath = Object.create(Math);
seededMath.random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const context = vm.createContext({ console, Date, Math: seededMath, setTimeout, requestAnimationFrame: cb => cb() });
for (const name of ['data.js', 'validation.js', 'generator.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), context, { filename: name });
}
const run = code => vm.runInContext(code, context);
run('SHIFTS = DEFAULT_SHIFTS.map(s => ({ ...s })); rebuildMaps(); employees = Array.from({ length: 5 }, (_, i) => ({ id: `e${i}` })); schedule = {};');

function checkRestPattern(offDays) {
  run('schedule = { e0: {} };');
  for (const day of offDays) {
    context.day = day;
    run("schedule.e0[ds(2026, 12, day)] = 'off'");
  }
  const result = run('_getViolations("e0", 2026, 12)');
  assert.equal(result.rowViol, false);
  assert.equal(result.reasons.some(r => r.rule === 4), false);
}

checkRestPattern([1, 5, 9, 13, 17, 21, 25, 29]); // no adjacent rest days
checkRestPattern([1, 2, 6, 7, 11, 16, 21, 26]); // two separate pairs

run('schedule = Object.fromEntries(employees.map(e => [e.id, {}]));');
assert.equal(run('_getDayViolations(2026, 12, 1).hasViol'), true); // no worker assigned
run("employees.forEach(e => { schedule[e.id][ds(2026, 12, 1)] = 'off'; });");
assert.equal(run('_getDayViolations(2026, 12, 1).violations.length'), 3); // all shifts uncovered
run('schedule = Object.fromEntries(employees.map(e => [e.id, {}]));');
run("schedule.e0[ds(2026, 12, 1)] = 'night'; schedule.e1[ds(2026, 12, 1)] = 'night'; schedule.e2[ds(2026, 12, 1)] = 'day'; schedule.e3[ds(2026, 12, 1)] = 'evening'; schedule.e4[ds(2026, 12, 1)] = 'evening';");
assert.equal(run('_getDayViolations(2026, 12, 1).hasViol'), false); // Tuesday, two night workers

run('schedule = Object.fromEntries(employees.map(e => [e.id, {}]));');
run("schedule.e0[ds(2026, 12, 1)] = 'day'; schedule.e1[ds(2026, 12, 1)] = 'evening';");
assert.equal(run('_getDayViolations(2026, 12, 1).violations[0].sid'), 'night'); // shortage is visible
assert.equal(run('_getDayViolations(2026, 12, 1).coverageWarning'), false); // five workers can cover all shifts
assert.equal(run('_getDayViolations(2026, 12, 1, true).hasViol'), false); // generator accepts priority coverage
run('employees = employees.slice(0, 4);');
assert.equal(run('_getDayViolations(2026, 12, 1).coverageWarning'), true); // four-worker shortage
run("delete schedule.e1[ds(2026, 12, 1)];");
assert.equal(run('_getDayViolations(2026, 12, 1).coverageWarning'), false); // one worker is avoidable
run("schedule.e1[ds(2026, 12, 1)] = 'evening';");
run("schedule.e0[ds(2026, 12, 1)] = 'night';");
assert.equal(run('_getDayViolations(2026, 12, 1).coverageWarning'), false); // wrong priority is avoidable
run("schedule.e0[ds(2026, 12, 1)] = 'day';");
run("schedule.e1[ds(2026, 12, 1)] = 'night';");
assert.equal(run('_getDayViolations(2026, 12, 1).violations[0].sid'), 'evening');
run("delete schedule.e0[ds(2026, 12, 1)];");
assert.equal(run('_getDayViolations(2026, 12, 1).violations[0].sid'), 'day');

run('_buildDOW(2026, 12, 31, 5)');
let zeroPairs = false;
let multiplePairs = false;
for (let i = 0; i < 200; i++) {
  const days = run('_genOffDays(2026, 12, 31, null, 0)');
  assert.ok(days);
  assert.equal(days.size, 8);
  let pairs = 0;
  for (let d = 1; d < 31; d++) if (days.has(d) && days.has(d + 1)) pairs++;
  zeroPairs ||= pairs === 0;
  multiplePairs ||= pairs > 1;
}
assert.ok(zeroPairs, 'generator can produce a month without a two-day rest block');
assert.ok(multiplePairs, 'generator can produce multiple two-day rest blocks');

console.log('Rule validation and rest-day generation checks passed.');
