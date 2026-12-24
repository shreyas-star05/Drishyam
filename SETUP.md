# Drishyam Game: the one step left (about 5 minutes, free)

The game is already on GitHub Pages: **https://shreyas-star05.github.io/Drishyam/**
It needs a free Firebase database, which passes messages between the phones in a room.

1. Open **console.firebase.google.com**, sign in and create a project called `drishyam-game`. Switch Google Analytics off.
2. Open **Realtime Database** (type it in the search box if you can't see it) and click **Create database**.
   Location: **Singapore (asia-southeast1)**. Start in **locked mode**.
3. Open its **Rules** tab, replace everything with the contents of `database.rules.json`, and click **Publish**.
4. Gear icon → **Project settings** → **Your apps** → the web icon `</>`. Give it any nickname and register it. No Hosting.
5. Copy the `firebaseConfig` values it shows into `config.js` (or send them to Claude): apiKey, authDomain, databaseURL, projectId, appId.
   If `databaseURL` is missing, copy it from the top of the Realtime Database **Data** tab.

These values are not secret. They only point the game at your project, and the rules only allow game rooms.

## Put it on a phone like an app
- **Android (Chrome):** open the link → ⋮ → **Add to Home screen**.
- **iPhone (Safari):** open the link → Share → **Add to Home Screen**.

## How a game night works
1. One person taps **Create a room** and becomes the host.
2. Everyone else opens the invite link, scans the QR code or types the 4-letter code.
3. The host picks infiltrators, extra roles and word packs, then taps **Start game**.
4. Everyone holds their ticket to see their word, gives one clue out loud, and votes on their own phone.

If the host's phone dies, anyone can tap **Take over**. A locked or reloaded phone rejoins the same room by itself.

## Changing things later
- **Words:** `js/words.js`. Each pack is a list of `"Word|Other word"` pairs; a `~` in front marks Hinglish pairs.
- **Points:** `POINTS` near the top of `js/engine.js`.
