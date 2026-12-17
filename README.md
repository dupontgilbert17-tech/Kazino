# Kazino Online

Standalone public web app for **Kazino** (Haitian card game, Ha's rules):
online room codes + random matchmaking, profiles with photo upload, Elo + Klasman
leaderboard, in-match chat, draw offers, 60-second move clock, rematch with
alternating starter and match score, vs computer (3 levels), local 2-player
with pass-the-phone cover, 4 languages (Kreyòl default, Français, English,
Español), both deal options (4 on table + 6 each; or 8 then 6/6/6), and the
capture / parye / pair-build / multi-group rules.

- **Stack:** Node 20+, Express, Postgres (`pg`) when `DATABASE_URL` is set;
  in-memory fallback otherwise (data lost on restart — local dev only).
- **Client:** static page served by the server at `/`; polls room state
  every 1.5 s (same pattern as Mòpyon). No WebSocket.
- **Identity:** client-generated `playerToken` in localStorage; only its
  SHA-256 hash is stored server-side. No passwords/accounts.
- **Rules engine:** `src/logic.js`, shared by server (authoritative online)
  and browser (vs computer / local). Served at `/logic.js`.

## Run locally

```sh
cd kazino-online
npm install
npm start            # http://localhost:3000  (in-memory storage)
# with Postgres:
DATABASE_URL=<redacted>
```

## Tests

```sh
npm test             # rules unit tests (deal, capture, parye, pair-build, AI full game, Elo)
npm run test:e2e     # spawns server: health, create/join, move, chat, draw, rematch, leaderboard, matchmaking
```

## API

`POST /api/<action>` JSON in/out; errors `{error:{code,message}}`.
Actions: `getprofile`, `updateprofile`, `getleaderboard`, `createroom`,
`joinroom`, `findmatch`, `getroomstate`, `makemove` (`move:{type:
capture|parye|trail, cardId, tableIds, declaredValue}`), `sendchat`,
`offerdraw`, `acceptdraw`, `declinedraw`, `requestrematch`, `leaveroom`.
Plus `GET /health`. Opponent hand and deck are hidden in room state.

## Deploy on Render (free tier, $0) — Ha's steps

Nothing is deployed yet. Ha must approve/do these (no credentials are in
this repo):

1. Create a GitHub repo (e.g. `Kazino`) and push this `kazino-online/`
   folder so `render.yaml` is at the repo root. (Or add it to the existing
   Mopyon repo in a `kazino-online/` folder and add `rootDir: kazino-online`
   to the web service in `render.yaml`.)
2. In Render (same account as Mòpyon): **New → Blueprint**, pick the repo,
   name it `kazino`, press **Deploy Blueprint**. Render creates the free
   web service `kazino-online` + free Postgres `kazino-db` and wires
   `DATABASE_URL` automatically.
3. Wait for the deploy, then open `https://kazino-online.onrender.com`
   (exact URL shown in Render) and check `/health` returns `{"ok":true,...}`.
4. Share that link: anyone can open it, pick **An liy** and tap
   **▶ Kòmanse** for random matchmaking, or tap **Kreye chanm ak kòd**
   and send the 6-letter code for a private game.

Free-tier caveats (same as Mòpyon): service sleeps after 15 min idle
(~30–60 s cold start); free Postgres expires after ~30–90 days, so profiles
/Klasman are disposable until upgraded. Paid upgrade is Ha's decision only.

## Known limitations

- Profile photo upload: client center-crops/compresses to max 256×256 JPEG;
  server stores the data URL in `kazino_profiles.avatar_photo` (validated,
  ≤180k chars). Emoji avatar remains the fallback.
- No spectator mode / online-players list yet.
- Parye timing question (same-turn parye+take) follows the documented
  interpretation: parye is one turn, capture on a later turn.
- UI verified by code/tests, not yet on Ha's phone — Ha to test full game.
