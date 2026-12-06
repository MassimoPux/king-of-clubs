# ♣ King of Clubs

A real-life team tag game inspired by the King of Clubs game in *Alice in Borderland*. You play it running around in person. Phones keep track of points, battles, bases, items and the timer.

## How to play

**Setup**
- The host creates a game and shares the 4-digit code. Everyone joins at the site on their phone and picks Red or Blue.
- Each team splits **10,000 points** among its players however it likes, with a minimum of **100** each. The other team can't see your split.
- Put one phone or tablet at each base, set up as a **Base device**.
- The host prints the codes (**Print codes** in the lobby). Hide the six item codes around the play area. Player badges are optional but make tagging faster.
- The host sets the timer (default 30 minutes) and presses **Start**.

**Battles**
- Tag an enemy, then **Scan** their code. A battle starts with an 8-second countdown.
- **Holding hands:** teammates who are holding hands scan the code of the teammate already in the battle. This adds their points to that side.
- When the countdown ends (or someone taps **Fight now**), the side with more points takes **500**, split evenly across the winners and taken evenly from the losers. **In a tie, nothing happens.**
- Anyone left at **0 or below is eliminated**.
- Everyone in a battle becomes **inactive**, win or lose. An inactive player can't start a battle, and no one can battle them. Touch your base and scan its code to reactivate.

**Bases**
- Scanning the **enemy** base gives you **+10,000** new points. You can do it again, with a 15-second wait so a double-scan doesn't count twice. Beyond that it's the honour system.
- **Guarding:** on your own base device, choose your name and keep a finger on the pad. While you're holding it, you have infinite points. Any enemy who battles you loses automatically, and you take **10,000** from them. Let go and the protection ends straight away.

**Items**
- There are six one-use items worth 500, 1,000, 1,500, 2,000, 2,500 and 3,000 points. The first person to scan one gets its points.

**Winning**
- When time runs out, the team with the most points wins. Eliminated players' points don't count.
- If every player on a team is eliminated, the other team wins immediately.

**Hidden info:** you can see your own team's points but never the enemy's, until the game ends.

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
4. Share the `https://…onrender.com` URL. A free Render service sleeps when it isn't being used, so open the site a minute before you play.

Game state is kept in memory. If you redeploy during a game, that game is lost.

## Changing the rules

Every number is in `RULES` at the top of `game.js`, including the steal amount, base bonus, item values, the hand-holding join window and the base cooldown.

## Files

- `game.js` — all the rules. It's pure logic, and the tests cover it.
- `server.js` — the HTTP API, plus live updates sent to phones with Server-Sent Events.
- `public/` — the phone app: the player, host dashboard and base device screens, the QR scanner and the print sheet.
- `test/` — the rule tests and the server test.
