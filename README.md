# Math Mutt

**[Play Math Mutt in your browser](https://josiahjohnson.github.io/MathMutt/)**

A pixel-art maths arcade game. Guide Pup around a backyard grid, eat the numbers and expressions that fit the rule, and dodge the robot, wolf, sasquatch and goblin.

![Math Mutt on desktop: Pup on a lawn grid of algebra expressions, with a wolf and a robot on the board](docs/screenshot-desktop.png)

<img src="docs/screenshot-phone.png" alt="Math Mutt on a phone in Multiples mode" width="300">

## How to play

Each level shows a rule above the board, such as **Multiples of 3** or **Equals 7 when x = 2**. Move Pup around the 6 × 5 lawn and munch every cell that fits the rule to clear the level.

- A wrong munch costs a life, removes that cell and tells you why it was wrong ("15 is not a multiple of 4").
- Enemies cost a life if they reach Pup. After any mistake Pup is stunned for 1 second (no moving or munching), then flashes and is safe for 3 more seconds.
- Points rise with each difficulty step (every 4 levels): a correct munch scores 10 on levels 1–4, 20 on 5–8, up to 50 on 17–20, plus a speed bonus for munching soon after the last one: "Lightning!" under 2 seconds, then "Quick!", "Nice!" and "Good!" up to 10 seconds. Clearing a level is worth 50 × the step, doubled for a perfect level with no mistakes or hits. Extra lives come at 900, 2,500, 4,800, 7,800 and 11,500 points, about one every 3–4 levels (up to 6 lives at once).
- A run lasts up to 20 levels. Rules get harder every 4 levels and enemies get faster every level. Clear all 20 and the mode gets a star on the mode list.
- After a game over, **See what you missed** shows the board with the answers that were left highlighted. Tap anywhere or press Space to go back.
- The lawn changes colour every 5 levels: green on 1–5, blue on 6–10, purple on 11–15 and red on 16–20.
- Music plays on the menus, in games and on the game-over screen. Turn it on or off with the Music button on the main menu or pause screen, or the M key.

The game works with a keyboard alone and with screen readers, which announce the rule, Pup's cell, results and enemy warnings.

| | Desktop | Phone |
| --- | --- | --- |
| Move | Arrow keys or WASD | Swipe on or below the board |
| Munch | Space or Enter | Tap |
| Pause | P or Esc | Pause button |
| Music on/off | M | Music button |

## Modes

| Group | Mode | Example rule |
| --- | --- | --- |
| The Basics | Multiples | Multiples of 6 |
| The Basics | Factors | Factors of 36 |
| The Basics | Primes | Prime numbers |
| The Basics | Equals | Equals 12 |
| Arithmetic | Fractions | Equal to 3/8 |
| Arithmetic | Decimals and percents | Equal to 0.25 |
| Algebra | Solve for x | Solution is x = 3 |
| Algebra | Evaluate | Equals 7 when x = 2 |
| Algebra | Equivalent expressions | Same as 2(x+3) |
| Algebra | Polynomial degree | Degree 2 |
| Algebra | Roots | Has a root at x = 4 |
| Mixed | Mixed | A different mode's rule each level |

## Enemies

| Enemy | Arrives | What it does |
| --- | --- | --- |
| Robot | Level 1 | Marches straight across a row or column |
| Wolf | Level 3 | Stalks Pup one cell at a time, then wanders off |
| Sasquatch | Level 8 | Wanders and digs new values into empty cells |
| Goblin | Level 14 | Hops around, diagonals included, swapping the values it lands on |

Every enemy is announced by a red flash on the fence where it will come in. The wolf and sasquatch turn to face the way they are going just before each step. How many can be on the board at once:

| Levels | At once | Limits |
| --- | --- | --- |
| 1–4 | 1 | |
| 5–17 | 2 | Only robots can come two at a time; on 14–17 just one wolf, sasquatch or goblin |
| 18–20 | 3 | Up to 2 robots and 2 wolves; 1 sasquatch and 1 goblin |

## Running it

The game is plain HTML, CSS and JavaScript modules with no build step and no dependencies (two fonts load from Google Fonts; without a connection the game falls back to the device's own fonts). Browsers don't load modules from `file://`, so serve the folder with any static server:

```sh
npx serve .
# or
python3 -m http.server 8000
```

Then open the address it prints. To host it, upload the folder as-is to any static host (GitHub Pages, itch.io, Netlify).

Scores, hi scores, leaderboards and stars are saved in the browser on each device.

### Install it as an app

When served from a normal web host such as GitHub Pages, the game can be installed and played offline:

- **Chrome, Edge, Android:** use the **Install game** button on the main menu, or the install icon in the address bar.
- **iPhone and iPad (Safari):** tap Share, then **Add to Home Screen**.

After the first visit it works without a connection. When you publish changes, bump `VERSION` in `sw.js` (for example `pup-1.2`) so players get the new files, and add any new file to its `FILES` list.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html` | Page shell with every screen and pop-up |
| `manifest.webmanifest`, `sw.js` | App install details and the offline service worker |
| `styles/game.css` | Layout for phone and desktop, board, pop-ups |
| `src/main.js` | Startup, screens and pop-ups |
| `src/game.js` | Game state, rules of play, drawing the board |
| `src/enemies.js` | Enemy types, how many appear per level, step speed |
| `src/rules.js` | Loads question data and builds each level |
| `src/input.js` | Keyboard, swipe and tap |
| `src/leaderboard.js`, `src/storage.js` | Local leaderboards and hi scores |
| `src/music.js` | Menu and gameplay music, and the music on/off setting |
| `data/modes/` | Question data: `index.json` plus one file per mode |
| `assets/` | Sprites, lawn tiles, app icons and music (`assets/audio/`) |
| `scripts/check-data.mjs` | Checks every question file |
| `tools/make_*.py` | Helpers that generate the Solve for x, Evaluate, Equivalent expressions, Polynomial degree and Roots question files |

## Question data

Modes come in two kinds:

- **Generated** (Multiples, Factors, Primes, Equals, Fractions, Decimals and percents): the JSON file gives settings per band of levels, and the game works out right and wrong answers itself.
- **Authored** (Solve for x, Evaluate, Equivalent expressions, Polynomial degree, Roots): the JSON file lists each rule with its correct cells and its wrong cells, and the message to show for each wrong one.
- **Mixed** loads every other mode and picks a rule from a different one each level. It has its own leaderboard.

Before publishing changes to the question files, run:

```sh
node scripts/check-data.mjs
```

It checks every file's structure, cell length (7 characters at most) and counts, and works out every expression and equation to confirm that right answers are right and wrong answers are wrong. For generated modes it runs each band's generator many times and tests every value it makes. It exits with an error if anything fails.

For debugging, open the game with `?debug` on the URL to reach the game object as `window.pupGame` in the browser console.

## Credits

- Headings use [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) and all other text uses [Atkinson Hyperlegible](https://fonts.google.com/specimen/Atkinson+Hyperlegible), both loaded from Google Fonts under the SIL Open Font License.
