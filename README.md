# Word Ladder

Turn the start word into the target word, changing **one letter at a time**. Every step must be a real 4-letter word and you can't reuse a word.

## Run
```bash
npm install
npm start        # http://localhost:3200  (set PORT to change)
npm test
```

## Modes
- **Timed** – 60 seconds (multiplayer: 30/60/90 s, host's choice)
- **Free** – no limits
- **Stepper** – at most 12 steps
- Difficulty: Easy (3–5 steps apart), Medium (6–8), Hard (9–12). Daily puzzle = same Medium puzzle for everyone each day.
- **Hints** – 3 per round; unlocked once 2 letters match the target. Reveals which letter to change next.
- **Multiplayer** – up to 4 players per room (plus spectators), timed mode only, first to reach the target wins the round, multi-round scoreboard, room chat, live step counts.

## Controls
Tap a tile (or press 1–4 / ← →) then pick a letter (on-screen keys or keyboard). Backspace = undo (undo doesn't refund steps).

## Word lists
`data/words.txt` (valid words) and `data/common.txt` (words used for puzzles) are 4-letter words extracted from the SCOWL-based `wordlist-english` package.
