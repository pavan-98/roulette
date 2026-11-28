# 🎰 Tara Roulette

Mobile-first multiplayer roulette for casino nights with friends. One person hosts the table and deals; everyone else joins on their phone with a 6-character code or a QR scan.

![Roulette Preview](https://res.cloudinary.com/kalispel/image/upload/f_auto,q_auto/v1714690433/Craft%20Images/Roulette_header_2750x1600_jsg1ap.jpg)

## Features

**Players**
- Join with a code, a link, or a QR code. Your seat and balance survive reloads, network switches and phone sleep.
- A full felt layout built for phones: tap a number for a straight bet, or tap near a line or corner for split, street, corner and six-line bets.
- Chip rack with custom values, plus undo, clear, repeat last round and double.
- A wheel and ball that land at the same moment on every screen, with a round timer, recent results, hot and cold numbers, and a leaderboard.
- Sound, vibration and a win celebration, all optional. Respects reduced motion.

**Dealer**
- Add chips and cash players out, with notes. Every movement is recorded in a ledger you can export as CSV.
- A live heatmap shows where the money is. The exposure panel shows the house result for every number, plus worst and best case.
- Table settings:
  - Payout preset: **House rules** (a number pays 3×, even-money bets pay 2×), **Classic** (35:1 with every bet type), or **Custom** per bet type, with the house edge shown.
  - Limits: smallest chip, maximum per spot and per round.
  - Optional round timer that spins automatically.
  - Seats, a lock on new joins, and removing players.
- End the game to show everyone a settle-up summary: bought in, cashed out, final holdings and result.

**Everyone**
- **Provably fair spins.** Each round's result is fixed by a secret seed whose SHA-256 is published before betting. The seed is revealed after the spin, and every device re-checks it under Stats → Fairness.
- **Big-screen spectator mode** for a TV or laptop: `/r/CODE?watch`.
- **Solo practice mode** that runs entirely in the browser and works offline (installable PWA).

## Rules

| Bet | House rules | Classic |
|---|---|---|
| Straight (1 number) | 2:1 (₹100 → ₹300) | 35:1 |
| Split (2) | – | 17:1 |
| Street (3) / trio | – | 11:1 |
| Corner (4) / first four | – | 8:1 |
| Six line (6) | – | 5:1 |
| Dozen, column | – | 2:1 |
| Red/black, odd/even, 1–18/19–36 | 1:1 (₹100 → ₹200) | 1:1 |

Zero loses every outside bet. The dealer can switch presets or set custom payouts between rounds.

## Architecture

```
 phones / laptops                              one Durable Object per table
┌───────────────┐   WebSocket (JSON, v2)   ┌──────────────────────────────────┐
│ Player  (PWA) │◄────────────────────────►│ Room (shared/room.ts)            │
│ Dealer        │◄────────────────────────►│  · validates every command       │
│ Spectator     │◄────────────────────────►│  · betting → closed → spinning   │
└───────────────┘                          │    → result state machine        │
                                           │  · balances, ledger, history     │
 Solo: the same Room runs in the browser   │  · commit–reveal fair RNG        │
                                           │ persisted to DO storage, alarms  │
                                           └──────────────────────────────────┘
```

- **`shared/`** is pure TypeScript used by every side:
  - `engine.ts`: bet definitions, validation and payouts.
  - `fair.ts` and `crypto.ts`: commit–reveal spins.
  - `protocol.ts`: message types and strict parsing.
  - `room.ts`: the authoritative table.
- **`server/worker.ts`** is the Cloudflare Worker and Durable Object host. It uses the WebSocket Hibernation API, alarms for round timers, and chunked storage. It also serves the built app.
- **`server/node.ts`** offers the same API on Node: local development, end-to-end tests, or a small self-hosted server.
- **`src/`** is the Preact app:
  - `net/`: WebSocket transport with reconnect, plus the local transport for solo.
  - `state/`: client store, session and API.
  - `ui/`: screens and components.
  - `lib/`: wheel renderer, board geometry, sound.

The client never does money maths of its own. It renders the room's snapshot, plus "ghost" chips for bets waiting for an acknowledgement. The server checks every bet: type, numbers, whole positive amounts, table limits, balance and round phase. Player names are sanitised, and they are only ever rendered as text.

### Protocol (v2)

| Client → room | |
|---|---|
| `hello` | `role` = `dealer` (with key) / `player` (with device token) / `spectator` |
| `bet`, `undo`, `clear`, `repeat`, `double` | player betting; each has a `seq` and gets an `ack` |
| `close`, `spin`, `adjust`, `kick`, `settings`, `end` | dealer only |
| `rebuy` | solo only |

| Room → client | |
|---|---|
| `welcome` | your role plus a full snapshot |
| `state` | full snapshot after every change |
| `ack` | `{ seq, ok, error? }` |
| `event` | toast-worthy news (joins, chips added) |
| `fatal` | why you can't stay (kicked, full, locked, ended, bad key) |

## Development

```bash
npm install
npm run dev          # Vite on :5173 plus the Node room server on :8787
npm test             # unit tests (engine, fairness, protocol, room, board, wheel)
npm run test:e2e     # Playwright: real browsers against a real server
npm run typecheck    # app, Node server and Worker
```

To develop against the real Worker runtime instead: `npm run build && npm run dev:worker`. This serves on :8787; then run `npm run dev:web`.

## Deploying

### Cloudflare (recommended: one deploy for the app and the rooms)
```bash
npx wrangler login
npm run deploy       # builds, then deploys the Worker, Durable Object and static assets
```
The free plan is enough for friends-scale use. Idle tables hibernate, and tables untouched for 48 hours are deleted.

### Self-hosted Node
```bash
npm run build
DATA_DIR=./data PORT=8787 npm start   # serves the app and the rooms; DATA_DIR keeps tables across restarts
```

### Static frontend elsewhere (Vercel, Netlify, …)
Build with `VITE_SERVER_URL=https://your-worker.example.workers.dev npm run build`, and set up a single-page-app fallback to `index.html` (for `/r/*` and `/solo`).

## License

MIT. For fun among friends: the app handles play chips only and never moves real money.
