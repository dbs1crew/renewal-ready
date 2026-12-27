# Renewal Ready

A free tracker for cyber insurance renewals. It turns the insurer's questionnaire into a checklist, links each answer to dated proof, and turns gaps into a risk register.

It runs in your browser. There is no account, server, tracking or network connection, so your security answers stay on your device.

**[Try it live](https://dbs1crew.github.io/renewal-ready/)**

## Why

A "Yes" on an insurance application is only as good as the proof behind it. Renewal Ready counts an answer as done only when current proof supports it, and warns you when that proof will expire before the renewal date.

## Features

- 24 starter questions on common insurer topics, or import your own from a CSV
- Several clients or companies in one place
- Proof items with a date, a storage location and a valid period
- A risk register with scoring, response, owner, residual risk and indicators
- An answer pack to share, kept separate from the internal risk report
- Next-year renewals that keep your proof but make you confirm every answer again

## Use it

Download the project and open `index.html` in a browser. There is nothing to install or build.

To host it with GitHub Pages, open the repository's **Settings > Pages**, choose **Deploy from a branch**, then select `main` and `/ (root)`. The page is public, but each visitor's data stays in their own browser.

**Export a backup often.** Clearing your browser's site data deletes everything. Data does not sync between devices.

## Import an insurer's questions

Save a CSV with a `question` column. The `ref`, `category` and `proof` columns are optional. See [`samples/insurer-questions.csv`](samples/insurer-questions.csv).

## How answers are counted

| Status | Meaning |
| --- | --- |
| Backed by proof | "Yes" with at least one proof item that is still valid today |
| Needs proof | "Yes" without valid proof, or "Not applicable" without a reason |
| Gap | "No" or "Partly" |
| Not answered | Still to do |

The percentage is the number backed by proof, divided by all questions that apply. Risk scores are likelihood times impact: Low 1-4, Moderate 5-9, High 10-16, Critical 17-25.

## Limits

This tool checks your records. It does not test your controls, predict an insurer's decision, or give legal or insurance advice. The starter questions are not any insurer's form, so always answer the insurer's exact wording.

## Development

The app is plain HTML, CSS and JavaScript with no dependencies. The tests need Node.js 22 or later:

```
npm test
```

| File | Purpose |
| --- | --- |
| `js/controls.js` | Starter questions |
| `js/model.js` | Status, scoring, roll-forward and backup rules |
| `js/exchange.js` | CSV import and exports |
| `js/app.js` | Screens and browser storage |

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Not affiliated with or endorsed by any insurer.
