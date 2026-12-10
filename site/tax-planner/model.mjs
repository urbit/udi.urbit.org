// Federal 2026 estimates. Scope and references: docs/tax-planner.md.
const STANDARD={single:16100,mfj:32200,mfs:16100,hoh:24150};
const NONITEM={single:1000,mfj:2000,mfs:1000,hoh:1000};
const NIIT_THRESH={single:200000,mfj:250000,mfs:125000,hoh:200000};
const ORD_BRACKETS={
  single:[[12400,.10],[50400,.12],[105700,.22],[201775,.24],[256225,.32],[640600,.35],[Infinity,.37]],
  mfj:[[24800,.10],[100800,.12],[211400,.22],[403550,.24],[512450,.32],[768700,.35],[Infinity,.37]],
  mfs:[[12400,.10],[50400,.12],[105700,.22],[201775,.24],[256225,.32],[384350,.35],[Infinity,.37]],
  hoh:[[17700,.10],[67450,.12],[105700,.22],[201750,.24],[256200,.32],[640600,.35],[Infinity,.37]]
};
// IRS 2026 capital gain rate band thresholds.
const LT_BRACKETS={single:[49450,545500],mfj:[98900,613700],mfs:[49450,306850],hoh:[66200,579600]};
const TOP_THRESH={single:640600,mfj:768700,mfs:384350,hoh:640600};
export const defaults={filing:'single',deductionMode:'itemize',ordinary:85000,st2026:0,lt2026:0,carryST:0,carryLT:0,basis:21000,price:1000,fees:20,term:'lt',donate:980,otherCharity:0,otherItemized:23000,incomeGrowth:.02,inflation:.025,niit:false,horizon:10};

const nonnegative = ['ordinary', 'carryST', 'carryLT', 'basis', 'price', 'fees', 'donate', 'otherCharity', 'otherItemized'];
const labels = {
  ordinary: 'Income', carryST: 'Short-term carryforward', carryLT: 'Long-term carryforward',
  basis: 'Cost basis', price: 'Sale price', fees: 'Selling fees', donate: 'Donation',
  otherCharity: 'Other cash gifts', otherItemized: 'Other itemized deductions',
  st2026: 'Short-term gains or losses', lt2026: 'Long-term gains or losses',
};

export function validateInputs(d, future = {}) {
  const errors = [];
  for (const key of Object.keys(labels)) {
    if (!Number.isFinite(d[key]) || Math.abs(d[key]) > 1e12) {
      errors.push(`${labels[key]} must be a number between −$1 trillion and $1 trillion.`);
    } else if (nonnegative.includes(key) && d[key] < 0) {
      errors.push(`${labels[key]} cannot be negative.`);
    }
  }
  if (!Object.hasOwn(STANDARD, d.filing)) errors.push('Choose a filing status.');
  if (!['standard', 'itemize'].includes(d.deductionMode)) errors.push('Choose a deduction method.');
  if (!['st', 'lt'].includes(d.term)) errors.push('Choose a holding period.');
  if (![5, 10, 15].includes(d.horizon)) errors.push('Choose a forecast length.');
  if (![0, .02, .04, .06].includes(d.incomeGrowth) || ![0, .02, .025, .03].includes(d.inflation)) {
    errors.push('Choose the forecast growth and inflation assumptions.');
  }
  for (let year = 2027; year < 2026 + d.horizon; year++) {
    for (const kind of ['st', 'lt']) {
      const value = future[year]?.[kind] ?? 0;
      if (!Number.isFinite(value) || Math.abs(value) > 1e12) {
        errors.push(`Enter a valid ${year} ${kind === 'st' ? 'short-term' : 'long-term'} gain or loss.`);
      }
    }
  }
  if (d.price < d.fees) errors.push('Selling costs exceed the sale price. Adjust the sale assumptions.');
  else if (d.basis <= d.price - d.fees) {
    errors.push('This sale does not produce a capital loss. Estimates are unavailable because this planner only models sales at a loss.');
  }
  return errors;
}

export function gainNet(stAmount, ltAmount, prevST, prevLT, newLoss, newTerm, ordinaryCap) {
  let st = stAmount - prevST - (newTerm === 'st' ? newLoss : 0);
  let lt = ltAmount - prevLT - (newTerm === 'lt' ? newLoss : 0);
  const gainsBefore = Math.max(0, stAmount) + Math.max(0, ltAmount);
  if (st < 0 && lt > 0) { const offset = Math.min(-st, lt); st += offset; lt -= offset; }
  if (lt < 0 && st > 0) { const offset = Math.min(-lt, st); st -= offset; lt += offset; }
  const stLoss = Math.max(0, -st), ltLoss = Math.max(0, -lt);
  return {
    stGain: Math.max(0, st), ltGain: Math.max(0, lt), stLoss, ltLoss,
    ordinaryLossDed: Math.min(stLoss + ltLoss, ordinaryCap),
    gainOffset: gainsBefore - Math.max(0, st) - Math.max(0, lt),
  };
}

export function taxOrd(amount, status, index = 1) {
  let remaining = Math.max(0, amount), last = 0, tax = 0;
  for (const [edge, rate] of ORD_BRACKETS[status]) {
    const upper = edge * index, part = Math.min(remaining, upper - last);
    if (part > 0) { tax += part * rate; remaining -= part; }
    last = upper;
    if (remaining <= 0) break;
  }
  return tax;
}

export function taxLT(ordinaryTaxable, ltTaxable, status, index = 1) {
  const [zero, mid] = LT_BRACKETS[status].map(value => value * index);
  const end = ordinaryTaxable + ltTaxable;
  const atMid = Math.max(0, Math.min(end, mid) - Math.max(ordinaryTaxable, zero));
  const atHigh = Math.max(0, end - Math.max(ordinaryTaxable, mid));
  return atMid * .15 + atHigh * .20;
}

function projectedTax(agi, net, status, year, deduction, niit, inflation) {
  const index = (1 + inflation) ** (year - 2026);
  const taxable = Math.max(0, agi - deduction);
  const ltTaxable = Math.min(net.ltGain, taxable);
  const ordinaryTaxable = taxable - ltTaxable;
  const regular = taxOrd(ordinaryTaxable, status, index) + taxLT(ordinaryTaxable, ltTaxable, status, index);
  // Optional simplified NIIT includes capital gains only, not other investment income.
  const niitAmount = niit ? .038 * Math.min(net.stGain + net.ltGain, Math.max(0, agi - NIIT_THRESH[status])) : 0;
  return regular + niitAmount;
}

export function calcCharity(agi, otherItemized, year, status, cash, carryList, niit, net, inflation, mode) {
  const index = (1 + inflation) ** (year - 2026);
  const eligibleCash = Math.max(0, cash);
  const carry = carryList.filter(c => year > c.year && year - c.year <= 5 && c.amount > .001)
    .map(c => ({ ...c })).sort((a, b) => a.year - b.year);
  const limit = .6 * Math.max(0, agi), floor = .005 * Math.max(0, agi);
  const usedCurrent = Math.min(limit, eligibleCash);
  let capacity = limit - usedCurrent, usedCarry = 0;
  const nextCarry = [];
  // Current cash gifts have priority, then oldest carryovers (Pub. 526).
  for (const c of carry) {
    const used = Math.min(capacity, c.amount);
    capacity -= used;
    usedCarry += used;
    if (c.amount - used > .001 && year - c.year < 5) nextCarry.push({ year: c.year, amount: c.amount - used });
  }
  if (eligibleCash - usedCurrent > .001) nextCarry.push({ year, amount: eligibleCash - usedCurrent });
  // This cash-only forecast omits floor-related carryover coordination. Surface
  // that limitation whenever a percentage-limit carryover is involved.
  const eligibleItemizedChar = Math.max(0, usedCurrent + usedCarry - floor);
  const itemizedTotal = otherItemized + eligibleItemizedChar;
  // Pub. 505 (2026), Worksheet 2-6; excluded adjustments are documented.
  const reduction = .054 * Math.min(itemizedTotal, Math.max(0, agi - TOP_THRESH[status] * index));
  const actualItemized = Math.max(0, itemizedTotal - reduction);
  const standardAndGift = STANDARD[status] * index + Math.min(eligibleCash, NONITEM[status]);
  const taxItem = projectedTax(agi, net, status, year, actualItemized, niit, inflation);
  const taxStandard = projectedTax(agi, net, status, year, standardAndGift, niit, inflation);
  // On equal tax, prefer the larger deduction so unused capital losses are retained.
  const itemizes = mode === 'auto' ? actualItemized > standardAndGift : mode === 'itemize';
  // 26 CFR 1.170A-10: standard-deduction years still consume the amount treated
  // as paid within the annual limit; they do not erase the entire excess balance.
  return {
    tax: itemizes ? taxItem : taxStandard, taxItem, taxStandard, itemizes,
    chosenDed: itemizes ? actualItemized : standardAndGift,
    charityCarry: nextCarry, eligibleItemizedChar, contributionCap: limit, floor,
    carryoverApproximation: carry.length > 0 || nextCarry.length > 0,
  };
}

export function runScenario(d, kind, loss, future = {}) {
  const output = [];
  let stCarry = d.carryST, ltCarry = d.carryLT, charCarry = [];
  for (let year = 2026; year < 2026 + d.horizon; year++) {
    const offset = year - 2026;
    const ordinary = d.ordinary * (1 + d.incomeGrowth) ** offset;
    const st = offset === 0 ? d.st2026 : (future[year]?.st ?? 0);
    const lt = offset === 0 ? d.lt2026 : (future[year]?.lt ?? 0);
    const newLoss = offset === 0 && kind !== 'hold' ? loss : 0;
    const net = gainNet(st, lt, stCarry, ltCarry, newLoss, d.term, d.filing === 'mfs' ? 1500 : 3000);
    // Keep negative AGI for the carryover worksheet; tax and donation limits
    // independently clamp their bases at zero where required.
    const agi = ordinary + net.stGain + net.ltGain - net.ordinaryLossDed;
    const gift = offset === 0 && kind === 'sellgive' ? d.donate : 0;
    const otherGift = offset === 0 ? d.otherCharity : 0;
    const otherItemized = d.otherItemized * (1 + d.inflation) ** offset;
    const deductions = calcCharity(agi, otherItemized, year, d.filing, gift + otherGift,
      charCarry, d.niit, net, d.inflation, offset === 0 ? d.deductionMode : 'auto');
    // Pub. 550 Worksheet 4-1: taxable income BEFORE clamping to zero, plus the
    // Schedule D loss allowance, determines how much reduces the carryover.
    net.lossUsed = Math.min(net.ordinaryLossDed, Math.max(0, agi - deductions.chosenDed + net.ordinaryLossDed));
    const stUsed = Math.min(net.stLoss, net.lossUsed);
    stCarry = net.stLoss - stUsed;
    ltCarry = net.ltLoss - (net.lossUsed - stUsed);
    charCarry = deductions.charityCarry;
    output.push({
      year, net, agi, stCarry, ltCarry, charCarry: charCarry.reduce((sum, c) => sum + c.amount, 0),
      tax: deductions.tax, taxItem: deductions.taxItem, taxStandard: deductions.taxStandard,
      itemizes: deductions.itemizes, gift, carryoverApproximation: deductions.carryoverApproximation,
    });
  }
  return output;
}

export function runModel(d, future = {}) {
  const errors = validateInputs(d, future);
  if (errors.length) throw new RangeError(errors.join(' '));
  const netProceeds = d.price - d.fees, loss = d.basis - netProceeds;
  const hold = runScenario(d, 'hold', loss, future);
  const sell = runScenario(d, 'sell', loss, future);
  const sellgive = runScenario(d, 'sellgive', loss, future);
  const rows = hold.map((h, i) => ({
    year: h.year, hold: h, sell: sell[i], give: sellgive[i],
    lossSavings: h.tax - sell[i].tax, giftSavings: sell[i].tax - sellgive[i].tax,
    totalSavings: h.tax - sellgive[i].tax, carry: sellgive[i].stCarry + sellgive[i].ltCarry,
  }));
  const total = key => rows.reduce((sum, row) => sum + row[key], 0);
  return {
    rows, hold, sell, sellgive, loss, netProceeds,
    loss26: rows[0].lossSavings, gift26: rows[0].giftSavings, total26: rows[0].totalSavings,
    horizonSaved: total('totalSavings'), horizonGift: total('giftSavings'), horizonLoss: total('lossSavings'),
    horizonCarry: rows.at(-1).carry, yearEnd: rows.at(-1).year,
  };
}

export function warningsFor(d, model) {
  const warnings = [];
  if (d.donate > model.netProceeds) warnings.push('The cash gift exceeds the net sale proceeds and assumes you add other funds.');
  if (d.deductionMode === 'itemize' && model.sellgive[0].tax > model.sellgive[0].taxStandard + .01) {
    warnings.push('Taking the standard deduction could reduce tax more than itemizing. Try switching the deduction choice.');
  }
  if (d.deductionMode === 'standard' && model.sellgive[0].tax > model.sellgive[0].taxItem + .01) {
    warnings.push('Itemizing could reduce tax more than the standard deduction. Review your other itemized deductions and try switching the deduction choice.');
  }
  if ([...model.hold, ...model.sell, ...model.sellgive].some(row => row.carryoverApproximation)) {
    warnings.push('Charitable carryovers are approximate: this forecast omits some 2026 floor-related carryovers. Have a tax professional verify these amounts.');
  }
  if (d.filing === 'mfs') warnings.push('Married filing separately: coordinate deduction choices with your spouse. This calculator assumes you are eligible for the selected method.');
  return warnings;
}

export function forecastCsv(model) {
  const fields = ['Year', 'Baseline AGI', 'Harvest + donate AGI', 'Harvest gain offsets',
    'Capital loss deduction claimed', 'Capital loss used against income', 'Short-term loss carry',
    'Long-term loss carry', 'Charitable deduction carry (approximate)', 'Loss tax savings vs baseline',
    'Gift tax savings after selling', 'Combined tax savings vs baseline'];
  const rows = [fields, ...model.rows.map(r => [r.year, r.hold.agi, r.give.agi, r.give.net.gainOffset,
    r.give.net.ordinaryLossDed, r.give.net.lossUsed, r.give.stCarry, r.give.ltCarry, r.give.charCarry,
    r.lossSavings, r.giftSavings, r.totalSavings])];
  return rows.map(row => row.map(value => '"' + String(typeof value === 'number' ? Math.round(value * 100) / 100 : value)
    .replace(/"/g, '""') + '"').join(',')).join('\r\n');
}
