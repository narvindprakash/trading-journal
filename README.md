# Trading journal

A private journal for trading emotions and behaviour. The page is hosted on GitHub Pages. Entries are saved in a Google Sheet through Apps Script.

- Page: https://narvindprakash.github.io/trading-journal/
- Try it without signing in (nothing is saved): https://narvindprakash.github.io/trading-journal/?demo
- Setup steps: [SETUP.md](SETUP.md)

## Who can see what

The page and this code are public. The entries are not. Every request carries a Google sign-in pass, and the script checks it with Google before it reads or saves anything. Only the email saved in the script's private settings is accepted.

Never put entries, passwords or the allowed email in this repository.

## Files

| File | What it does |
|---|---|
| `index.html`, `style.css`, `app.js` | The page |
| `words.js` | The choices, and the words that pick them in Speak mode |
| `config.js` | The web app link and the sign-in ID |
| `apps-script/Code.gs` | The script to paste into the Google Sheet |

To add or rename a choice, edit `words.js`. Do not use commas in a choice, because the Sheet separates choices with commas.
