# Tax-Loss Harvesting & Charitable Giving Planner (2026) — V4

A standalone, embeddable browser-only educational calculator for a qualifying U.S. public charity's donation information site. It models investment capital assets generally; the inputs and calculation engine are not specific to Urbit stars.

## Files

- `tax-giving-widget.html`: one self-contained calculator (HTML, CSS, JavaScript; no dependencies or backend).
- `index.html`: a demonstration page that embeds the calculator in an automatically resizing iframe.

## Try it locally

Unzip the package, then double-click `index.html` to test the embedded version, or open `tax-giving-widget.html` directly. For a realistic test of hosting, from the extracted folder run:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000/.

## Embed on a static website

Upload `tax-giving-widget.html` to your website, then use:

```html
<iframe
  id="tax-giving-embed"
  title="Tax-Loss Harvesting & Charitable Giving Planner"
  src="/tax-giving-widget.html"
  loading="lazy"
  style="width:100%;height:1450px;border:0;border-radius:14px"
></iframe>
<script>
  const calculator = document.getElementById('tax-giving-embed');
  window.addEventListener('message', (event) => {
    if (event.source !== calculator.contentWindow || event.origin !== location.origin) return;
    if (event.data?.type === 'tax-giving-widget-height' && Number.isFinite(event.data.height)) {
      calculator.style.height = Math.max(650, Math.min(10000, Math.ceil(event.data.height) + 12)) + 'px';
    }
  });
</script>
```

The widget posts **only its measured document height**, never financial inputs, to the parent page. If hosting the widget on a different origin, compare `event.origin` with the trusted origin of the hosted widget rather than the parent page's origin.

## New default example

| Input | Default |
|---|---:|
| Filing status | Single |
| Deduction choice | Itemizing |
| Income before capital gains/losses | $85,000 |
| 2026 capital gains — combined, short-term and long-term | $0 |
| Existing ST/LT capital loss carryforwards | $0 |
| Adjusted investment basis | $21,000 |
| Expected sale price | $1,000 |
| Selling fees | $20 |
| Holding period | More than one year |
| Cash gift | 100% of **net sale proceeds = $980** |
| Other qualifying 2026 cash gifts | $0 |
| Other itemized deductions (editable) | $23,000 |
| Forecast future capital gains/losses | $0 each year |
| Forecast length | 10 years |

Illustrative current-year results with the default itemizing assumption: **$20,020 loss**, **$660 from loss harvesting**, approximately **$125 incremental tax savings from making the gift**, approximately **$785 combined 2026 tax savings**. The future forecast is undiscounted and scenario-based.

## UX: always-simple layout with inline advanced drawers

The basic calculator never disappears. There is **no global Simple/Advanced switch**. Four individually expandable sections now sit immediately below the corresponding category:

1. **2026 tax picture:** separate short-term and long-term gains, existing carryforwards, and other itemized deductions.
2. **Investment sale:** selling expenses and holding period, with a compact visible summary of the current assumptions.
3. **Giving:** other cash gifts.
4. **Multi-year outlook:** annual forecast, inflation/income growth assumptions, future gain/loss inputs and CSV export. A compact cumulative forecast summary is always visible.

The standard deduction vs. itemizing selection remains explicit and immediately accessible (this is a different control from the removed advanced-mode switch).

### Donation percentage behavior

The cash gift starts at **100% of net proceeds**, with the 100% shortcut highlighted. Changing **sale price or fees automatically adjusts the gift** while a preset (None, 50%, or 100%) is selected. Typing a custom donation breaks that linkage, preserving the custom value if the sale assumptions change. Re-selecting a percentage restores automatic linkage. Resetting restores all default values and closes the advanced drawers.

## Scope and important limitations

- Estimates U.S. federal individual income tax for recognized capital losses on investment assets and qualifying cash donations to eligible public charities. The donor must verify their asset classification, eligible charity, tax basis and transaction specifics.
- Generally offsets capital gains first, then up to $3,000 ($1,500 married filing separately) of ordinary income per year; separate short-/long-term balances can carry forward without a fixed expiration date.
- Itemizer model uses 2026 0.5%-of-AGI charitable floor, general 60%-of-AGI cash ceiling, and a high-bracket deduction limitation approximation. Non-itemizer model uses the 2026 eligible cash-gift deduction ($1,000, or $2,000 married filing jointly) in addition to the standard deduction. The selected choice controls 2026; future years use the lower projected tax treatment.
- Models a simplified five-year charitable carryforward for amounts over the donation ceiling, omitting special interactions, including some floor-related carryovers. Future tax brackets are **illustrative inflation projections from 2026**, not published law.
- Omits state/local taxes, AMT, tax credits, full capital-gain stacking cases, qualified dividends, detailed NIIT, capital asset nonrecognition/wash-sale/related-party issues, direct in-kind donations, portfolio performance, and a true baseline future sale. It does not simulate detailed filing-level tax returns.
- **Tax savings do not imply that giving increases the donor's after-tax wealth.** The gift's effective current-year after-tax cost shown is donation minus its additional estimated 2026 federal tax reduction; it does not account for other investment cash flows or longer-term consequences.
- Not tax, legal or investment advice; have the tax treatment verified before public deployment or using results to make decisions.

Official sources to review:

- https://www.irs.gov/publications/p505
- https://www.irs.gov/publications/p550
- https://www.irs.gov/newsroom/irs-reminder-permanent-charitable-contribution-deduction-begins-for-returns-filed-next-year-for-taxpayers-who-do-not-itemize

## Privacy and deployment

Financial inputs stay in the browser. The widget has no third-party analytics, network API calls, local storage or sign-up. The parent iframe listens only for a height message; clicking third-party tax reference links still navigates to those websites.

If you'd like to enable a link to your nonprofit's verified donation checkout, edit the empty `CONFIG.donationUrl` near the beginning of the widget's inline JavaScript. Only an `https://` link is accepted by the built-in button logic.

## Visual theme 

This release restyles the interface to match the *visual language* of urbit.org: olive (#5E604C), warm neutrals and charcoal, editorial italic serif headings, small monospace metadata, thin borders, minimal rounded corners, and CSS-drawn halftone/architectural circular shapes. No Urbit-branded assets, paid font files, or external images/fonts are included; all functionality remains local and self-contained.

Reference: https://urbit.org/ and https://withfudge.com/share/urbit.org-design
