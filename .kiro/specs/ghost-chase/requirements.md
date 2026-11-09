# Ghost Chase + arcade home: requirements

Source: user brief 2026-11-07. Architecture: `docs/decisions/0008-arcade-and-ghost-chase.md`.

## R1 Arcade home screen
1. The app opens on the arcade home screen. It shows the MOBOP logo, a tagline, a room chip when the player is in a room, and game cards. It no longer opens Slime Volley directly.
2. The cards come from a game registry. Each card shows art, name, description, player count and PLAY. A coming-soon game is shown as non-playable.
3. Slime Volley card: "Swipe, bounce and smash your way to victory." Ghost Chase card: "Run, jump, slide and survive across every screen."
4. PLAY opens that game's create/join flow. A join code or link opens the game the room was created for.
5. Every game has Back to Arcade. Leaving stops that game's Phaser instance, timers, listeners and subscriptions, and removes the player from the room.

## R2 Ghost Chase core
1. There is one ghost and one run per room, simulated on the server.
2. The ghost runs on its own along one continuous track over 2–4 phones. The track loops from the last phone back to the first.
3. Tap means jump, with one jump until landing. Swipe down means slide: a lower hitbox for about 0.6 s, forward speed unchanged.
4. Ground obstacles need a jump and overhead obstacles need a slide. Their silhouettes make the needed action clear.
5. Speed and obstacle density rise gradually. Every generated obstacle sequence can be cleared, and no obstacle appears without enough reaction time, including right after a handoff.
6. Obstacles are fixed in the world. They are never lost or duplicated at a seam. Every phone shows the same obstacles, because only the server generates them.
7. The phone that shows the ghost has control, and control passes to the next phone with the ghost. The active phone and the next-up phone are clearly marked.
8. The shared distance score, speed and game-over state are the same on all phones. One authoritative crash ends the run.
9. Game over shows distance, best, PLAY AGAIN (everyone votes, then a new run starts together) and BACK TO ARCADE. A new run carries no stale events from the previous one.

## R3 Art
1. Only user-approved art is used in the game (`design-preview/ghost-chase/` proposal, promoted by `promote:ghost-chase --user-approved`).
2. The ghost is the same tiny size on every phone (11 mm unless the user changes it). The animations are run, jump, fall, land, slide, hit, death and celebrate.

## R4 Slime Volley unchanged
1. Slime Volley rules, wire format, tests and feel do not change. Its whole unit and e2e suites stay green.

## R5 Quality
1. Unit tests cover every Ghost Chase rule, including property tests for "every generated sequence is clearable" and "obstacles never sit in a gap".
2. e2e with 2, 3 and 4 browser contexts covers: home, both cards, back to arcade without leaks, auto-run, jump, slide, avoiding obstacles, difficulty ramp, crash, restart, shared score, seamless handoff, active-phone change, synchronisation, and no stale events.
3. Screenshots are taken of the home screen, both cards, gameplay, jump, slide, obstacles and game over, and inspected.
4. A debug APK is built. Real-device tests on 2–4 phones need the user.
