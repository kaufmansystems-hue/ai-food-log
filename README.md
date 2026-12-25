# AI Food Log

A phone-first PWA for fast food logging and daily macro tracking. Local-first (IndexedDB via Dexie), with a Cloudflare Worker (`/worker`) that holds all API keys and proxies AI / food-database / recipe calls.

## Setup

Requires Node 20+.

```sh
npm install
npm run dev        # app at http://localhost:5173
npm run build      # typecheck + production build (outputs dist/)
npm run preview    # serve the production build (use this to test the PWA / offline)
```

### Worker

```sh
cp worker/.dev.vars.example worker/.dev.vars   # edit APP_SECRET; keep MOCK_AI=true to run without keys
cp .env.example .env                           # optional: worker URL / secret for the app (or use Settings)
npm run worker:dev                             # http://localhost:8787
```

Files holding real secrets (`.env`, `worker/.dev.vars`) are git-ignored; commit only the `*.example` files.
In the app, open **Settings** and enter the Worker URL and the same `APP_SECRET` (unless you set them in `.env`).

Worker config (`worker/wrangler.toml` + secrets):

| Name | Purpose |
| --- | --- |
| `APP_SECRET` | shared secret, required in the `X-App-Secret` header |
| `APP_ORIGIN` | allowed browser origin(s), comma-separated (CORS) |
| `ANTHROPIC_API_KEY` | AI calls (text parse, label, meal photo, recipe fallback) |
| `USDA_API_KEY` | USDA FoodData Central search |
| `MODEL` | Anthropic model, default `claude-sonnet-5-5` |
| `MOCK_AI` | `true` = fake but realistic responses from every endpoint |

Recipe import only fetches sites listed in [worker/src/allowedSites.ts](worker/src/allowedSites.ts).

Deploy with `npx wrangler deploy --config worker/wrangler.toml` (set `APP_ORIGIN` to your app's URL first).

## How to test each feature

Start both servers with mock mode on: `npm run worker:dev` and `npm run dev`, open http://localhost:5173 (your `worker/.dev.vars` must allow it in `APP_ORIGIN`, as `.dev.vars.example` does), and set the Worker URL / secret in **Settings** if you did not use `.env`.
Open Food Facts lookups (barcode, search) use the real public API; USDA results are fake in mock mode.

- **Text log** – on the Log tab type `two eggs, toast with butter, black coffee` and press ➤. A pulsing "Estimating…" row appears instantly, then is replaced by four items. Tap any item to change its grams. Type `ban` to see autocomplete.
- **Barcode** – tap ▥. On a phone, allow the camera and point at a product barcode; the phone vibrates on detection and a sheet shows the product with a serving picker and a Log button. On a desktop without a camera, type digits (e.g. `3017620422003`) in the box at the bottom. An unknown code (e.g. `0000000000000`) leads to the label flow.
- **Label photo** – scan/enter an unknown barcode, tap "Photograph label", choose any image. In mock mode you get a fake granola-bar label; confirm/edit the values, save, and then log it. Scanning the same barcode again finds the saved food.
- **Meal photo** – tap 📷, choose any image. Mock mode returns chicken, rice and salad, each marked with an amber **EST** badge.
- **Recipe import** – tap 🍲, paste any `https://` link from an approved site (e.g. `https://www.allrecipes.com/recipe/1/chili/`; mock mode returns a beef chili), check the preview and "Save & log 1 serving". Then type `1 serving of chili` and press ➤: it logs instantly. A link from any other site shows a "not on the approved list" message.
- **Offline reload** – `npm run build && npm run preview`, open http://localhost:4173 once (this installs the service worker), log something, then stop the servers or tick *Offline* in DevTools → Network and reload. The app still opens on the Log tab with all your data; AI/lookup features show a friendly failure, and manual food entry still works.

## Secrets

Secrets live only in `worker/.dev.vars` (local) or Wrangler secrets (deployed). `.env` and `.dev.vars` are git-ignored. The frontend never sees API keys.

## Tests

`npm test` runs everything on made-up data with a pretend AI, and needs no keys. Run it before every push: GitHub only publishes.

## License

All rights reserved. You may read this code, but not reuse or sell it. See [LICENSE](LICENSE).
