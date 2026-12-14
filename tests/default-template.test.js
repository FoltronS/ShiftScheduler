const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const context = vm.createContext({ Math });
vm.runInContext(fs.readFileSync(path.join(root, 'data.js'), 'utf8'), context, { filename: 'data.js' });
const run = code => vm.runInContext(code, context);
run('SHIFTS = DEFAULT_SHIFTS.map(s => ({ ...s })); rebuildMaps();');
const csv = fs.readFileSync(path.join(root, 'template.csv'), 'utf8');
context.csv = csv;
const initial = run('_parseDefaultTemplate(csv)');
const expectedEmployees = csv.trim().split(/\r?\n/).slice(1).map(line => line.split(',').slice(0, 2));
assert.deepEqual(Array.from(initial.employees, e => [e.eid, e.name]), expectedEmployees);
const sample = run("_parseDefaultTemplate('UID,name,1/1/2027,1/2/2027\\n9,Sample,Patrol/8-16,-')");
assert.equal(sample.schedule[sample.employees[0].id]['2027-01-01'], 'day');
assert.equal(sample.schedule[sample.employees[0].id]['2027-01-02'], 'off');

const stored = new Map([
  ['ss_templates', JSON.stringify([{ id: '_default', name: 'Default' }])],
  ['ss_current_tpl', '_default'],
  ['ss_emp__default', JSON.stringify(initial.employees)],
  ['ss_sch__default', JSON.stringify(initial.schedule)],
  ['ss_mon__default', JSON.stringify({ y: 2027, m: 1 })],
]);
context.localStorage = {
  getItem: key => stored.has(key) ? stored.get(key) : null,
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: key => stored.delete(key),
};
run('load()');
const now = new Date();
assert.equal(run('curYear'), now.getFullYear());
assert.equal(run('curMonth'), now.getMonth() + 1);
assert.equal(run('employees.length'), expectedEmployees.length);
run("employees[0].name = 'Edited locally'; SHIFTS[0].lbl = 'Custom shift'; save(); load();");
assert.equal(run('employees[0].name'), 'Edited locally');
assert.equal(run('SHIFTS[0].lbl'), 'Custom shift');
assert.equal(run('curYear'), now.getFullYear());
assert.equal(run('curMonth'), now.getMonth() + 1);
context.fetch = async (url, options) => {
  assert.equal(url, 'template.csv');
  assert.equal(options.cache, 'no-store');
  return { ok: true, text: async () => csv };
};
(async () => {
  const fetched = await run('loadDefaultTemplate()');
  assert.equal(fetched.employees.length, expectedEmployees.length);
  console.log('Default template is fetched from template.csv and parses correctly.');
})().catch(error => { console.error(error); process.exitCode = 1; });
