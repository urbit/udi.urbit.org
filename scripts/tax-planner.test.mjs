import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaults, runModel, gainNet, calcCharity, taxOrd, taxLT, warningsFor, forecastCsv,
} from '../site/tax-planner/model.mjs';

const model = (overrides = {}, future = {}) => runModel({ ...defaults, ...overrides }, future);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < .00001, `${actual} != ${expected}`);

test('default example matches the documented 2026 worksheet', () => {
  const m = model();
  assert.equal(m.loss, 20020);
  assert.equal(m.netProceeds, 980);
  near(m.loss26, 660);
  near(m.gift26, 125.40); // ($980 gift − $410 floor) × 22%.
  near(m.total26, 785.40);
  assert.equal(m.sellgive[0].ltCarry, 17020);
  assert.equal(m.rows.length, 10);
});

test('low taxable income retains losses for later gain offsets', () => {
  const assumptions = { ordinary: 10000, otherItemized: 0, donate: 0, deductionMode: 'standard', incomeGrowth: 0, inflation: 0 };
  const m = model(assumptions);
  assert.equal(m.sellgive[0].net.ordinaryLossDed, 3000);
  assert.equal(m.sellgive[0].net.lossUsed, 0);
  assert.equal(m.horizonCarry, 20020);
  const laterGains = model(assumptions, { 2027: { st: 0, lt: 20020 } });
  assert.equal(laterGains.sellgive[1].net.gainOffset, 20020);
  assert.equal(laterGains.sellgive[1].ltCarry, 0);
});

test('negative taxable income and partial use retain ST/LT character', () => {
  const low = model({ ordinary: 0, donate: 0, otherItemized: 0, deductionMode: 'standard', carryST: 1000 });
  assert.equal(low.sellgive[0].agi, -3000);
  assert.equal(low.sellgive[0].stCarry, 1000);
  assert.equal(low.sellgive[0].ltCarry, 20020);
  const partial = model({ ordinary: 17100, donate: 0, otherItemized: 0, deductionMode: 'standard', carryST: 1500 });
  assert.equal(partial.sellgive[0].net.lossUsed, 1000);
  assert.equal(partial.sellgive[0].stCarry, 500);
  assert.equal(partial.sellgive[0].ltCarry, 20020);
});

test('itemized deductions also protect unused loss carryovers', () => {
  const m = model({ ordinary: 25000, otherItemized: 24000, donate: 0, carryST: 500 });
  assert.equal(m.sellgive[0].net.lossUsed, 1000);
  assert.equal(m.sellgive[0].stCarry, 0);
  assert.equal(m.sellgive[0].ltCarry, 19520);
});

for (const filing of ['single', 'mfj', 'mfs', 'hoh']) {
  test(`${filing}: annual ordinary capital-loss allowance`, () => {
    const expected = filing === 'mfs' ? 1500 : 3000;
    const m = model({ filing, donate: 0 });
    assert.equal(m.sell[0].net.ordinaryLossDed, expected);
    assert.equal(m.sell[0].net.lossUsed, expected);
    assert.equal(m.sell[0].ltCarry, 20020 - expected);
  });
}

test('opposite-term losses offset gains before ordinary income', () => {
  const a = gainNet(10000, -5000, 2000, 1000, 8000, 'lt', 3000);
  assert.equal(a.stGain, 0);
  assert.equal(a.ltGain, 0);
  assert.equal(a.gainOffset, 10000);
  assert.equal(a.ltLoss, 6000);
  assert.equal(a.ordinaryLossDed, 3000);
});

test('short-term and long-term gains yield different tax effects without overwriting either', () => {
  near(model({ st2026: 10000 }).loss26, 2860);
  near(model({ lt2026: 10000 }).loss26, 2160);
  const m = model({ st2026: 10000, lt2026: 10000 });
  assert.equal(m.hold[0].net.stGain, 10000);
  assert.equal(m.hold[0].net.ltGain, 10000);
});

test('ordinary brackets and capital-gain stacking use published 2026 boundaries', () => {
  for (const [status, edge] of [['single', 12400], ['mfj', 24800], ['mfs', 12400], ['hoh', 17700]]) {
    near(taxOrd(edge, status), edge * .1);
    near(taxOrd(edge + 100, status), edge * .1 + 12);
  }
  near(taxLT(49000, 1000, 'single'), 82.5);
  near(taxLT(545000, 1000, 'single'), 175);
});

test('standard-deduction comparison is available and produces a warning', () => {
  const d = { ...defaults, otherItemized: 0 };
  const m = runModel(d);
  near(m.sellgive[0].taxStandard, 8994.40);
  assert.ok(warningsFor(d, m).some(w => w.includes('standard deduction could reduce')));
  const standard = model({ deductionMode: 'standard', otherItemized: 23000 });
  assert.ok(warningsFor({ ...defaults, deductionMode: 'standard' }, standard).some(w => w.includes('Itemizing could reduce')));
});

test('nonitemizer gift caps include other cash gifts and filing status', () => {
  near(model({ deductionMode: 'standard', donate: 1000, otherCharity: 1000 }).gift26, 0);
  near(model({ filing: 'mfj', ordinary: 150000, deductionMode: 'standard', donate: 1000, otherCharity: 1000 }).gift26, 220);
  near(model({ deductionMode: 'standard', donate: 10000 }).gift26, 220);
});

test('itemizer floor considers total cash gifts', () => {
  near(model({ donate: 400 }).gift26, 0);
  near(model({ donate: 980, otherCharity: 1000 }).gift26, 215.6);
  near(model({ donate: 0 }).gift26, 0);
});

function charity({ agi = 10000, year = 2027, cash = 0, carry = [], mode = 'standard' } = {}) {
  return calcCharity(agi, 0, year, 'single', cash, carry, false, { stGain: 0, ltGain: 0 }, 0, mode);
}

test('standard-deduction years preserve excess charity carry but consume the annual capacity', () => {
  const result = charity({ carry: [{ year: 2026, amount: 20000 }] });
  assert.equal(result.itemizes, false);
  assert.deepEqual(result.charityCarry, [{ year: 2026, amount: 14000 }]);
  const contributionYear = charity({ year: 2026, cash: 20000 });
  assert.deepEqual(contributionYear.charityCarry, [{ year: 2026, amount: 14000 }]);
});

test('charity carry uses oldest first, current cash first, and expires after five succeeding years', () => {
  const result = charity({ year: 2029, cash: 1000, carry: [{ year: 2028, amount: 5000 }, { year: 2026, amount: 8000 }] });
  assert.deepEqual(result.charityCarry, [{ year: 2026, amount: 3000 }, { year: 2028, amount: 5000 }]);
  const last = charity({ year: 2031, carry: [{ year: 2026, amount: 20000 }], mode: 'itemize' });
  assert.equal(last.eligibleItemizedChar, 5950);
  assert.deepEqual(last.charityCarry, []);
  const expired = charity({ year: 2032, carry: [{ year: 2026, amount: 20000 }], mode: 'itemize' });
  assert.equal(expired.eligibleItemizedChar, 0);
});

test('percentage-limit carryover approximations are disclosed in the visible warning', () => {
  const d = { ...defaults, donate: 100000 };
  assert.ok(warningsFor(d, runModel(d)).some(w => w.includes('floor-related carryovers')));
});

test('invalid input cannot produce a model or exportable estimates', () => {
  for (const overrides of [{ basis: 500 }, { price: 10 }, { basis: 980 }, { donate: -1 }, { ordinary: NaN }, { price: Infinity }, { horizon: 0 }]) {
    assert.throws(() => model(overrides), RangeError);
  }
  assert.throws(() => model({}, { 2027: { st: NaN, lt: 0 } }), RangeError);
});

test('NIIT is opt-in and uses the selected filing threshold', () => {
  const assumptions = { ordinary: 220000, st2026: 10000, donate: 0 };
  const regular = model(assumptions), niit = model({ ...assumptions, niit: true });
  near(niit.loss26 - regular.loss26, 380);
});

test('forecast horizons and CSV preserve carryover and separate claimed from used losses', () => {
  for (const horizon of [5, 10, 15]) {
    const m = model({ horizon, ordinary: 10000, donate: 0, otherItemized: 0, deductionMode: 'standard' });
    assert.equal(m.rows.length, horizon);
    assert.equal(m.yearEnd, 2025 + horizon);
    const lines = forecastCsv(m).split('\r\n');
    assert.equal(lines.length, horizon + 1);
    assert.ok(lines[0].includes('Capital loss used against income'));
    assert.ok(lines[1].includes('"3000","0","0","20020"'));
    assert.ok(!/NaN|Infinity|undefined/.test(lines.join('\n')));
  }
});
