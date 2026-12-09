# ♣ King of Clubs

A real-life team tag game inspired by the King of Clubs game in *Alice in Borderland*. You play it running around in person. Phones keep track of points, battles, bases, items and the timer.

## How to play

**Setup**
- The host taps **Host**, enters their name, and gets a 4-digit code plus an invite QR code. Friends scan it with their phone camera (or tap **Share invite link**) and only need to type their name.
- In the lobby, everyone picks **Orange** or **Teal**. **How to play** explains the rules on one page.
- Each team splits **10,000 points** between its players (minimum **100** each). In **Edit team split**, drag the nodes on the bar to move points between neighbours, or use **Even**, **One tank** (you get 60%) or **Two tanks**. The other team can't see your split.
- The host prints the six item codes once (they never change) and hides them, sets the timer (default 30 minutes) and presses **Start**.
- Tip: add the site to your home screen (Share → Add to Home Screen on iPhone, or **Install as an app** on Android) to play full-screen.

**Battles**
- Touch an enemy, tap **⚔ Battle** and pick their name. The battle opens on both phones, showing who's on each side, who's holding hands, and each side's total.
- **Holding hands:** teammates of anyone in an open battle get a **🤝 Join …'s battle** button. One tap adds their points to that side.
- The **first player on each side** taps **Ready** for the whole side. When both sides are ready, the battle settles and everyone in it gets the result animation.
- The side with more points takes **500**, split evenly across the winners and taken evenly from the losers. **In a tie, nothing happens.**
- Anyone left at **0 or below is eliminated**. Everyone in a battle becomes **inactive**, win or lose.
- If a battle gets stuck (a dead phone, someone wanders off), the host can tap **Settle now** on it from their Host section.
- The main buttons sit in a bar at the bottom of the screen, within thumb reach.

**Bases (honour system)**
- After a battle you're inactive. Run back, touch your base, and tap **Back at base** to reactivate.
- Touch the **enemy** base and tap **Raided enemy base** for **+10,000** new points. You then become **inactive** until you're back at your own base and tap **Back at base**. You can raid again after 30 seconds.
- **Guarding:** if you get into a battle while touching your own base, tap **I'm touching my base** before everyone is ready. You win instantly and take **10,000**, split across the enemies in that battle.

**Items**
- There are six one-use items worth 500, 1,000, 1,500, 2,000, 2,500 and 3,000 points. The first person to scan one gets its points.
- Tap **Scan item** to scan one.
- Item codes are **permanent**: the same printed cards work in every game, so you only print them once. Each game tracks which items have been found separately.

**Winning**
- When time runs out, the team with the most points wins. Eliminated players' points don't count.
- If every player on a team is eliminated, the other team wins immediately.

**Inactive players** can't battle, raid the enemy base or collect items. Their points are frozen until they reactivate.

**Notifications and sound:** when a battle you're not in ends, you get a big banner saying whether your team won or lost, who fought (including anyone holding hands), your teammates' point changes and anyone eliminated. Enemy points stay hidden. Sound effects are generated in code with no audio files, inspired by the show's mood without copying it: PA-style chimes, dark electronic pulses, low cinematic hits and a laser. A calm announcer voice (the phone's built-in text-to-speech, in Japanese if the phone has a Japanese voice) calls "Game start", "Battle", "Game over" and "Game clear". Sound turns on with your first tap (phones require that). Use the phone's volume to adjust it. On iPhone the silent switch mutes it, and iPhones don't support web vibration.

**Pausing:** the host can pause and resume at any time. Other players can tap **Request pause**, and once more than half of the players still in the game have asked, it pauses automatically. To resume, the host taps **Resume game**, or players tap **Vote to resume**. The game resumes once at least 75% of the players still in the game have voted. While paused, the clock freezes and nobody can ready up.

**Hidden info:** everyone sees a live scoreboard of both team totals. Individual enemy points stay secret until the game ends.

## Debug mode (testing on your own)

When the host is alone in the lobby, they can turn on **🛠 Debug mode**. Nobody else can join, and the host can add Orange and Teal bots. Once the game starts, a debug panel lets the host pick any player and act as them: tag an enemy, hold hands, tap Fight now or I'm touching my base, use the base buttons, collect items, and request or vote on pauses. It can also skip the clock ahead and shows every player's points and a live log. Turning debug off removes the bots.

## Running it

It needs no npm packages, just Node 18 or newer.

```bash
npm start        # http://localhost:3000
npm test         # rule tests + an end-to-end server test
```

Phone cameras only work on **HTTPS** sites, so for real games host it online.

### Deploy on Render
1. Push this repo to GitHub.
2. On Render, choose **New → Web Service** and pick the repo.
3. Set the Build Command to `npm install` (nothing actually installs) and the Start Command to `npm start`. The free tier is fine.
4. Share the `https://…onrender.com` URL. A free Render service sleeps when it isn't being used. After a phone has opened the game once, opening it while the server is asleep shows the game's own "Waking up the server…" screen instead of Render's page, and the game loads by itself once the server is up (about a minute). The very first visit on a new phone still shows Render's page. While anyone is in a game, the app checks in every few minutes so a quiet lobby doesn't let the server fall asleep. Open the site a minute before you play.

Game state is kept in memory. If you redeploy during a game, that game is lost.

## Changing the rules

Every number is in `RULES` at the top of `game.js`, including the item codes (don't change those unless you reprint the cards), the steal amount, base bonus, item values and the base raid cooldown.

## Files

- `game.js` — all the rules. It's pure logic, and the tests cover it.
- `server.js` — the HTTP API, plus live updates sent to phones with Server-Sent Events.
- `public/` — the phone app: the player and host dashboard screens, the QR scanner and the print sheet.
- `test/` — the rule tests and the server test.
