<div align="center">

# MOBOP

### Put your phones together. Play as one.

A multiplayer party arcade where 2–4 phones lying side by side on a table become **one game board**.
The ball, the ghost and the bumper cars travel from one screen to the next across the physical gap.

[![Live web app](https://img.shields.io/badge/play-mobop.vercel.app-7A4DF0?style=for-the-badge)](https://mobop.vercel.app)
![Games](https://img.shields.io/badge/games-3-A5E040?style=for-the-badge)
![Players](https://img.shields.io/badge/players-2--4_phones-FF6B57?style=for-the-badge)
![Built with Kiro](https://img.shields.io/badge/built_with-Kiro-27C0EE?style=for-the-badge)

![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Phaser](https://img.shields.io/badge/Phaser-3.90-8A2BE2)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4.8-010101?logo=socketdotio)
![Capacitor](https://img.shields.io/badge/Capacitor-Android-119EFF?logo=capacitor&logoColor=white)
![Vitest](https://img.shields.io/badge/unit_tests-831-6E9F18?logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/e2e-Playwright_2--4_phones-2EAD33?logo=playwright&logoColor=white)

<img src="docs/qa/2026-11-07-ghost-chase/01-home.png" width="300" alt="MOBOP arcade home screen">

</div>

---

## Contents
- [The games](#the-games)
- [How "phones become one board" works](#how-phones-become-one-board-works)
- [Play it](#play-it)
- [Architecture](#architecture)
- [How Kiro was used](#how-kiro-was-used)
- [Repository layout](#repository-layout)
- [Development](#development)
- [Testing](#testing)
- [Deployment](#deployment)
- [Status and known issues](#status-and-known-issues)

---

## The games

| | Game | One-line rules | Players |
|---|---|---|---|
| <img src="docs/qa/client-v2.1/v21-02-practice-midair.png" width="120"> | **Slime Volley** | Swipe your slime to move and hit one shared volleyball over the net. The ball touching the floor scores. First to 5. | 1v1 · 1v2 · 2v2 |
| <img src="docs/qa/2026-11-07-ghost-chase/22-mid-slide-canvas.png" width="120"> | **Ghost Chase** | One tiny ghost runs on its own along one track that loops through every phone. Tap to jump, swipe down to slide. The phone showing the ghost has control. | 2–4, co-op |
| <img src="docs/qa/client-bash/bash-08-impact-phone2.png" width="120"> | **Bumper Bash** | Swipe to push your bumper car around one arena that spans all phones. Knock the others over the outer rim. Two lives, 90 seconds, last car wins. | 2–4, free-for-all |

<details>
<summary><b>Ghost Chase: 4 phones = 1 track</b></summary>

![Ghost Chase concept](design-preview/ghost-chase/screens/ghost-chase-four-phone-concept.png)
</details>

<details>
<summary><b>Bumper Bash: 4 phones = 1 arena</b></summary>

![Bumper Bash concept](design-preview/bumper-bash/screens/bumper-bash-four-phone-concept.png)
</details>

---

## How "phones become one board" works

- **One world in millimetres.** Every phone reports its physical screen size (from Android's display metrics, or a one-time calibration slider in the browser). The server lays the phones out left to right with the real gap between them, and each phone is a camera onto its own rectangle of that world. A Bumper Bash car is 14 mm on every phone, whatever its resolution.
- **The gap is real space.** The simulation keeps running in the bezels between screens, so an object leaves one phone and comes out on the next at the right height and speed.
- **One authoritative simulation.** A Node server runs each room's deterministic simulation at 60 Hz and sends snapshots at 30 Hz. Phones send only inputs (swipes, taps), never positions, and draw about 100 ms in the past with interpolation. Your own slime or car is predicted locally so it reacts instantly.
- **Lag compensation (Ghost Chase).** A jump is applied at the tick the player saw, up to 150 ms back, and a crash is held for 150 ms so a late input can still undo it.

```mermaid
flowchart LR
  subgraph Phones
    P1[Phone 1<br/>Phaser camera] --- P2[Phone 2] --- P3[Phone 3] --- P4[Phone 4]
  end
  P1 & P2 & P3 & P4 -- "inputs: swipe / tap" --> S[(Game server<br/>Socket.IO room<br/>sim @ 60 Hz)]
  S -- "snapshots @ 30 Hz + events" --> P1 & P2 & P3 & P4
```

---

## Play it

**Online:** open **https://mobop.vercel.app** on every phone, pick a game, one phone creates a room, and the others scan its QR code with their camera (or the in-app scanner) or type the 4-letter code.
> The game server runs on Render's free plan: after 15 minutes without players it sleeps, so the first room of a session can take about 50 seconds to open.

**LAN party (no internet needed):**
```bash
npm install
npm run build -w @mobop/client
npx tsx apps/server/src/main.ts      # prints: MOBOP server: http://<your-ip>:3001
```
Open the printed address on each phone on the same Wi-Fi, or install the Android APK (`docs/android.md`).

**Solo practice, no server:** `/?practice=1` (Slime Volley), `/?practice=chase`, `/?practice=bash`.

---

## Architecture

```mermaid
flowchart TB
  subgraph Pure["Pure, deterministic simulations (no DOM, no network)"]
    SIM[packages/sim<br/>Slime Volley]
    CHASE[packages/chase-sim<br/>Ghost Chase]
    BASH[packages/bash-sim<br/>Bumper Bash]
  end
  PROTO[packages/protocol<br/>zod schemas for every message]
  SERVER[apps/server<br/>rooms · seats · reconnect<br/>GameDriver per game]
  NET[apps/client/src/net<br/>NetClient · interpolation]
  GAME[apps/client/src/game<br/>Phaser scenes · prediction]
  UI[apps/client/src/ui + games/<br/>React screens · game registry]
  SIM & CHASE & BASH --> PROTO --> SERVER
  PROTO --> NET --> GAME --> UI
  SIM & CHASE & BASH -.shared rules for prediction.-> GAME
```

- **Three independent game modules.** Each game has its own simulation package, its own message schemas (`game:*`, `chase:*`, `bash:*`) and its own server `GameDriver`. The room lifecycle (lobby → arranging → playing → results), seat holding, reconnect, host migration and rematch voting are shared.
- **Arcade registry.** The home screen is built from `apps/client/src/games/registry.ts`. Adding a fourth game means adding one entry with its screens.
- **Every message is validated** with zod on both sides; compile-time checks keep the wire schemas identical to the simulation types.
- **All art is code.** `tools/asset-forge` generates every sprite, sheet, icon and screen mock as SVG/PNG, so the style stays consistent across all three games.

| Layer | Choice |
|---|---|
| App shell | React 19, TypeScript strict, Vite |
| Rendering | Phaser 3 (renders only; no rules) |
| Simulation | Plain TypeScript, fixed 1/60 s step, seeded RNG |
| Networking | Socket.IO 4 authoritative server ([why not Supabase Realtime](docs/decisions/0001-networking.md)) |
| Mobile | Capacitor → Android APK |
| QR | `qrcode` to generate, `BarcodeDetector` + `jsQR` to scan |
| Tests | Vitest + fast-check property tests, Playwright with 2–4 browser "phones" |

Every non-trivial choice has a decision record in [`docs/decisions/`](docs/decisions) (10 so far).

---

## How Kiro was used

MOBOP was built inside the **Kiro IDE** by a main Kiro agent acting as **orchestrator**, working with a crew of specialist agents. The human was the director: they set the brief, approved art, and tested on phones. Everything below lives in this repo, so you can see exactly how it was steered.

```mermaid
flowchart TB
  U([Director · the human]) -- "briefs, approvals, phone tests" --> O[Kiro main agent<br/>orchestrator]
  O -- reads --> ST[".kiro/steering<br/>always-on rules"]
  O -- plans in --> SP[".kiro/specs<br/>requirements → design → tasks"]
  O -- records --> DR["docs/decisions<br/>ADRs"]
  O --> CG[context-gatherer<br/>codebase audits]
  O --> CD[creative-director]
  O --> GE[game-engineer]
  O --> ME[multiplayer-engineer]
  O --> QA[qa-engineer]
  CD -- "art proposals" --> DP[design-preview/]
  DP -- "approval gate" --> U
  QA -- "reports + screenshots" --> RP[docs/qa/]
```

### Steering (`.kiro/steering/`)
Always-included rules that every agent reads on every turn:

| File | What it pins down |
|---|---|
| `product.md` | Pillars, the game list and status, and the **mandatory art-approval gate** |
| `architecture.md` | One world in mm, server authority, allowed dependencies between layers, and **file ownership per agent** |
| `technology.md` | The stack and the rule that a new dependency needs a decision record |
| `coding-standards.md` | Strict TypeScript, pure deterministic sims, zod at trust boundaries, small conventional commits |
| `gameplay-rules.md` | The exact Slime Volley rules (v2.2), updated whenever the director changed them |
| `visual-design.md` | Palette tokens, ink outlines, cel shading, typography, layout rules |

### Specs (`.kiro/specs/`)
Each feature went through Kiro's spec workflow: **requirements → design → tasks**, with tasks ticked off as they landed.
- `slime-volley/`: requirements, design, and the task list for M1 art → v2 → v2.1/v2.2 movement overhauls.
- `ghost-chase/`: requirements and tasks for game 2 and the arcade home screen.
- `bumper-bash/`: the task list for game 3 (the design lives in decision 0009).

### The crew: custom agents (`.kiro/agents/`)
Four specialist agents, each with its own system prompt, tools and an **owned area** of the repo (enforced by `architecture.md`, so agents never edit each other's files; cross-area changes go back to the orchestrator as requests):

| Agent | Owns |
|---|---|
| **creative-director** | Visual identity, the Bloop mascot, all game art, `tools/asset-forge`, `design-preview/` |
| **game-engineer** | The three simulations, Phaser scenes, prediction, touch controls, React screens |
| **multiplayer-engineer** | `packages/protocol`, the Socket.IO server, the client net layer, lag compensation |
| **qa-engineer** | Playwright tests with 2–4 simulated phones, screenshots, QA reports |

Kiro's built-in **context-gatherer** sub-agent did the codebase audits before each new game. Independent work ran **in parallel**: for example the Ghost Chase simulation (game-engineer) and its protocol/server/net layer (multiplayer-engineer) were built at the same time against a contract the orchestrator wrote first (`packages/chase-sim/src/types.ts`). Kiro's long-horizon crew/conductor agents were available but not needed: the orchestrator dispatched and verified each round itself.

### Workflow, step by step
1. **Brief** from the director in chat.
2. **Audit** with context-gatherer; findings go into a decision record.
3. **Contract first.** The orchestrator writes the simulation's `types.ts` (orchestrator-owned), so parallel agents can't drift.
4. **Art proposal** by the creative-director into `design-preview/<game>/` with a contact sheet, then a hard stop. Nothing is imported into the app until the director says "approved"; a promote script refuses to run without `--user-approved`.
5. **Parallel build** by the engineers in their own areas.
6. **Verify.** The orchestrator runs every unit suite, the type check and the build, reads the screenshots itself, and only then commits.
7. **QA** writes multi-phone Playwright specs for every requirement, runs the full regression suite, and writes a report with real numbers.
8. **Ship** an Android APK and restart the LAN server for a phone test, and the loop starts again from the director's feedback.

### Kiro IDE features used
- **Autopilot mode** for end-to-end work, with the director interrupting and redirecting at any point.
- **Spec sessions** for the three games, **vibe sessions** for fixes such as "swiping only makes the slime jump".
- **Background processes** for the LAN game server and long Playwright runs.
- **Artifacts** to show art proposals, before/after screenshots and gameplay concepts inline in chat for approval.
- **Kiro Powers:** the Figma power was installed; the art pipeline fell back to code because the Figma MCP was not signed in (see `docs/figma.md`).

<details>
<summary><b>A real example of the feedback loop</b></summary>

After v2.1 the director tested on real phones: *"I swipe on it, it just jumps, nothing else."*
The orchestrator wrote a small lab script that fed human-like finger swipes through the real gesture and simulation code, and found the client sent each swipe after its first 6 mm, while the finger was still speeding up, so every swipe arrived at 2–30% power. The game-engineer fixed the gesture and the launch rule, QA added a real-touch test that asserts the slime launches at the finger's angle, and the fix was committed with a before/after table in [decision 0007](docs/decisions/0007-v21-slime-movement.md).
</details>

---

## Repository layout

| Path | What |
|---|---|
| `packages/sim` · `chase-sim` · `bash-sim` | The three deterministic simulations |
| `packages/protocol` | zod schemas for every Socket.IO message |
| `apps/server` | Authoritative room server (`GameDriver` per game); also serves the web client on a LAN |
| `apps/client` | React screens, Phaser scenes, net client, QR scanner, Capacitor Android project |
| `tools/asset-forge` | Generates all art from code |
| `design-preview/` | Art proposals and approved designs (source of the production assets) |
| `tests/e2e` | Playwright tests with 2–4 browser "phones" |
| `docs/` | Decision records, QA reports, deploy and Android notes |
| `.kiro/` | Steering, specs and custom agents |

About 42 000 lines of TypeScript across the simulations, server, client, tests and art generator.

---

## Development

```bash
npm install
npm run dev:server      # game server on :3001
npm run dev:client      # Vite on :5173 (also reachable on the LAN)
npm test                # every unit and integration test (Vitest)
npm run typecheck
npx playwright test     # e2e with 2–4 browser phones (builds its own client and server)
npm run forge           # regenerate all art into design-preview/
```

Requires Node 22+. Android builds need JDK 21 and the Android SDK (`docs/android.md`).

---

## Testing

- **831 unit and integration tests** (Vitest), including fast-check property tests: "the ball never tunnels through the net", "every generated Ghost Chase obstacle sequence is clearable at the earliest and the latest possible reaction", "cars never stay overlapped and energy never increases in a collision".
- **About 100 Playwright tests**, each phone its own browser context with its own websocket, covering seamless screen crossings, synchronisation across phones, real CDP touch swipes, reconnects, rematches without stale events, and switching games without leaks.
- QA reports with measurements and screenshots are in [`docs/qa/`](docs/qa).

---

## Deployment

| Part | Where | Why |
|---|---|---|
| Web client | **Vercel**: https://mobop.vercel.app (`vercel.json`) | Static files, SPA rewrites for `/j/CODE` join links |
| Game server | **Render**: https://mobop-server.onrender.com (`render.yaml`) | It holds live WebSocket connections and runs a 60 Hz loop, which serverless functions can't do |

Step-by-step instructions: [`docs/deploy.md`](docs/deploy.md).

---

## Status and known issues

- All three games are playable on a LAN and covered by tests. The real-device feel tuning (swipe strength, car size, ghost speed) needs more phone sessions.
- Bumper Bash: small hops under heavy network delay and a visible correction of your own car are recorded in the [QA report](docs/qa/2026-11-07-bumper-bash-report.md).
- Only Android is packaged; iOS works in Safari but has no app build yet.

<div align="center">

Made with phones, a table, friends, and Kiro.

</div>
