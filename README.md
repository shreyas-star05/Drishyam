# Drishyam Game

A party word game for friends, played on everyone's own phone. Everyone gets the same secret word, almost. Civilians try to catch the Undercover and Mr. White before they blend in.

- Party mode: join a room with a link, QR code or 4-letter code
- Roles: Civilian, Undercover, Mr. White, plus optional Jester, Detective and Lovers
- 280+ English and Hinglish word pairs across 9 packs, plus your own words
- Room leaderboard across games
- Works on Android and iPhone; installs to the home screen

To put it online, follow **SETUP.md**.

## Files

- `index.html`, `styles.css`: the page and its look
- `js/engine.js`: game rules (roles, votes, wins, points)
- `js/host.js`: runs the game from the host's phone
- `js/app.js`: screens and buttons
- `js/words.js`: word packs
- `config.js`: your Firebase settings
- `dev/`: local test server; `tests/`: automated checks
