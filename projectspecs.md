# Word Ladder — Project Specs

> **How to fill this in:** Edit anything below. For anything you leave blank or unsure about, just say **"you decide"** and I'll choose a sensible default. When you're done editing, tell me "I've edited the specs" and I'll start building. Nothing is built until then.
>
> *Status: answers you sent in chat are merged in below. Items marked ⚠️ were ambiguous — please confirm.*

---

## 1. Project Info
- **Name:** Word Ladder (working title — change if you like)
- **One-line pitch:** Race to turn one 4-letter word into another, changing one letter at a time.
- **Platform:** Web (browser) — you decide
- **Players:** Single-player and multiplayer, up to 4 per room
- **Folder:** `/Volumes/Work/OneBanc/Personal/WordLadder`
- **Git:** local repo, Gmail address from the repo's local config; no push/deploy unless asked

## 2. Game Rules
- Each round gives a **start word** and a **target word**, both random 4-letter English words.
- On each move, change **exactly one letter** of the current word; the result must be a **valid English word**.
- Goal: reach the target word.
- Start/target pairs must be **solvable** (a path exists). Path length: **12 steps** ⚠️ *(is that the max shortest-path length, i.e. pairs are up to 12 steps apart? Difficulty levels will vary it — you decide the exact ranges?)*
- **No revisiting** a word already used in the current ladder.
- Letters **cannot be rearranged** — only one-letter substitution in place. ⚠️ *(you answered "yes" to "confirm?" — I read that as "yes, confirmed: no rearranging")*

### Game Modes
| Mode | Description |
|---|---|
| **Timed mode** | Reach the target before the timer runs out. Time limit: **1 minute** ⚠️ *(1 min total per round regardless of difficulty? — you decide if unsure)* |
| **Free mode** | No limits on time or steps; just reach the target. |
| **Stepper mode** | Maximum number of steps allowed: **12** ⚠️ *(you wrote "12 steps??" — keep 12, or shortest path + buffer? — you decide)* |

### Hints
- **Type:** letter hint (reveals a correct letter).
- **Limit:** limited count; a hint is **only unlocked once the player has correctly placed at least 2 letters** of the target. Count per round: ____ *(you decide)*

### Multiplayer
- **Win condition:** first player to reach the target word wins; **the round ends immediately**.
- **Max 4 players per room.**
- Same start/target for everyone in a room: **yes**
- **Only timed mode** is available in multiplayer.
- Players can see opponents' **step count** (not their words).
- Multiple rounds per room with a scoreboard.

## 3. Features
**Must have**
- [x] Random start/target word generation (guaranteed solvable)
- [x] Word validation against a dictionary
- [x] Timed, Free, and Stepper modes with a mode-select screen
- [x] Hints
- [x] Multiplayer rooms (create/join by code, max 4 players)
- [x] First-to-finish wins; results screen
- [x] Interactive play (tap/click letters to edit, animated transitions)

**Nice to have** (all selected)
- [x] Single-player vs. practice
- [x] Spectating / room chat (as in OddEvenGame)
- [x] Multiple rounds per room with a scoreboard
- [x] Difficulty levels (path length)
- [x] Sound effects / haptics
- [x] Daily puzzle

## 4. Technical Choices
- **Frontend:** plain HTML/CSS/JS *(same as previous games — change?)*
- **Backend:** Node.js (`/opt/homebrew/bin/node`) + `ws` WebSocket server *(same as OddEvenGame — change?)*
- **Word list:** bundled local list of common 4-letter words — you decide
- **Rooms:** in-memory, room codes, no database/accounts — you decide
- **Server-authoritative validation:** server checks every move — you decide
- **Port:** you decide
- **Mobile support:** you decide

## 5. Design
- **Look & feel:** you decide
- **Colors:** you decide
- **Letter tiles / animations:** you decide (flipping tiles when a letter changes)
- **Layout:** show the word ladder (history of steps) vertically, start at top, target highlighted
- **Reference games or screenshots:** ____

## 6. Dos and Don'ts
**Do**
- Keep it simple, fast, and responsive
- Make it playable on desktop and phone
- ____

**Don't**
- Don't touch `OddEvenGame`, `Blackjack`, or the racing game folders
- Don't deploy, publish, or push anything unless I ask
- Don't stop any running servers unless I ask
- ____

## 7. Open Questions
1. Game name? ____ *(you decide)*
2. Hints per round? ____ *(you decide)*
3. Confirm the ⚠️ items above.
4. Anything else? ____
