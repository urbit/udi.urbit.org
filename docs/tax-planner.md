# Tax-loss harvesting and giving planner

The public route is `/tax-planner/`, linked from `/donate/`. The donation section below the calculator embeds the same Stripe Buy Button as the donation page and links back for other giving options. Calculator inputs are not submitted or used to prefill a payment amount; the donor enters the actual amount separately in Stripe. The year is explicitly **2026**. This is an educational estimate for recognized losses on investment capital assets and qualifying cash gifts to public charities.

## Development and deployment

```bash
go run ./cmd/udi build
node --test scripts/*.test.mjs
node scripts/verify-dist.mjs
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:4173/tax-planner/`. After editing sources, rebuild and refresh. The calculation code needs no API keys, database, package installation, or external JavaScript libraries. The donation embed loads Stripe's Buy Button script and uses UDI's existing public payment configuration. ES modules require HTTP hosting; opening the HTML file directly with `file://` is not supported.

- `site/tax-planner/index.html`: markup, navigation, explanatory copy.
- `site/tax-planner/planner.css`: calculator layout and controls, using the shared `/styles.css` font, palette, header, and footer.
- `site/tax-planner/model.mjs`: calculation model, validation, warnings, CSV serialization.
- `site/tax-planner/planner.mjs`: form events, results, chart, downloads, embed height.
- `scripts/tax-planner*.test.mjs`: model and event-wiring regressions.

The Go build copies the entire calculator directory to `dist/tax-planner/`. Vercel publishes only the committed `dist/` artifact after verifying its file manifest and source parity. Commit both source and regenerated output. Calculator changes do not require a metrics refresh.

## Supported calculation behavior

The three scenarios are holding the investment without a new gift, selling at a loss without a gift, and selling at a loss plus a cash gift. The baseline does not simulate a later sale. Tax reductions are differences in modeled tax liability, not changes in wealth. Future totals are undiscounted.

Short-term and long-term gains are separate visible inputs. Each can be negative. Losses are netted by character, then against the other character. The ordinary capital-loss allowance is $3,000, or $1,500 for married filing separately. Carryover use follows the taxable-income calculation in Publication 550 Worksheet 4-1: the annual allowance does not automatically reduce the carryforward if deductions already eliminate taxable income. Short-term losses are used first. The table shows loss actually used against income; CSV also shows the loss deduction claimed in computing AGI.

The selected deduction method controls 2026. A warning appears when the other method produces lower tax. Future years use the larger modeled deduction, including when both methods produce zero tax. Other itemized deductions remain editable under either choice because they affect later forecast years.

Cash-gift estimates use the 2026 nonitemizer cap ($1,000, or $2,000 jointly), or the itemizer's 0.5% AGI floor and general 60% AGI cash ceiling. The high-income itemized limitation follows the 5.4% approximation in Publication 505 Worksheet 2-6. Other cash gifts count toward the same limits.

Percentage-limit charitable carryovers retain their original contribution year and expire after five succeeding years. Current cash gifts have priority over old carryovers; older carryovers have priority over newer ones. Standard-deduction years consume the amount treated as paid within the annual limit and preserve the excess, rather than dropping the entire balance.

**Charitable carryovers remain an approximation.** This version does not implement all coordination of the new 0.5% floor with percentage-limit carryovers. A visible warning appears when a scenario involves a charitable carryover; the CSV labels the balance approximate. Do not treat those amounts as filing-ready.

The default example has $85,000 income, $23,000 other itemized deductions, $21,000 basis, $1,000 sale proceeds, $20 expenses, and a $980 cash gift. The model produces a $20,020 loss, $660 sale-related tax reduction, $125.40 incremental gift-related reduction, and $785.40 combined 2026 reduction.

## Boundaries and references

Invalid, negative, missing, or nonfinite required amounts and sales that do not produce a loss suppress estimates and CSV export. Negative gains/losses remain valid. Gifts exceeding proceeds are allowed with a warning that other funds are needed. Monetary inputs are limited to $1 trillion in magnitude to reject unreasonable numeric values.

This model omits state/local taxes, AMT, credits, age/blindness/dependent adjustments, qualified dividends, special capital-gain categories, detailed NIIT, net operating losses, in-kind gifts, and changing filing status. Married-filing-separately estimates assume eligibility for the chosen deduction method, including spouse coordination. The optional NIIT estimate includes capital gains only. Recognition, basis, wash-sale, personal-use, and related-party rules must be checked for the actual asset and transaction. Future brackets are illustrative inflation projections from 2026, not published future law.

References checked for this implementation on **2026-12-10**:

- [IRS Publication 550, capital-loss carryover worksheet](https://www.irs.gov/publications/p550)
- [IRS Publication 505 (2026), estimated-tax worksheets and rate schedules](https://www.irs.gov/publications/p505)
- [IRS nonitemizer cash-gift guidance](https://www.irs.gov/newsroom/irs-reminder-permanent-charitable-contribution-deduction-begins-for-returns-filed-next-year-for-taxpayers-who-do-not-itemize)
- [IRS Publication 526, ordering and charitable carryovers](https://www.irs.gov/publications/p526)
- [26 CFR 1.170A-10, standard-deduction years and carryovers](https://www.law.cornell.edu/cfr/text/26/1.170A-10)

## Embedding

The route works directly or in a same-origin iframe. It sends only its content height to its parent, never financial inputs. The receiver must check source and origin.

```html
<iframe id="tax-planner" title="Tax-loss harvesting and giving planner"
  src="/tax-planner/" loading="lazy" style="width:100%;height:1600px;border:0"></iframe>
<script>
  const planner = document.getElementById('tax-planner');
  window.addEventListener('message', event => {
    if (event.source !== planner.contentWindow || event.origin !== location.origin) return;
    if (event.data?.type !== 'tax-giving-widget-height' || !Number.isFinite(event.data.height)) return;
    planner.style.height = Math.max(650, Math.min(20000, Math.ceil(event.data.height) + 12)) + 'px';
  });
</script>
```

For cross-origin hosting, use the exact trusted widget origin in that comparison and update the widget's site navigation URLs. The UDI page uses direct navigation, so embedding is optional.

## Release checks and annual maintenance

Automated tests cover the default result, all filing statuses, tax brackets and capital-gain stacking, low-income carryovers, partial use, ST/LT netting, deduction warnings, gift limits, charitable carryover ordering/expiration, NIIT, invalid input, horizons, CSV, donation presets, custom gifts, and reset. Event tests use a minimal DOM, so browser QA is still required.

Before release, run the repository checks and verify the actual page at desktop, tablet, and phone widths; keyboard focus and labels; warnings and recovery; forecast expansion; CSV download; the embedded donation form; and iframe resizing if used. Confirm calculator values are not submitted or used to prefill Stripe. The donation embed makes its own Stripe requests; payment completion remains a separate Stripe verification task.

Tax-professional review of the supported assumptions, charity eligibility, and remaining approximations is still required before representing the model as reviewed. Automated tests do not provide that sign-off.

For a new tax year, update the rate tables, standard deduction, relevant law, visible dates, forecasts, fixtures, and references together. Do not silently roll this page forward based on the device date. Rebuild `dist/`, verify CI on the review branch, then merge through the normal `master` deployment workflow.
