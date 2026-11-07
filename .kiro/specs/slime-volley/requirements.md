# Slime Volley — Requirements

Rules referenced below are defined in `.kiro/steering/gameplay-rules.md`.

## R1 Visual identity and asset pack (Milestone M1, approval-gated)
**User story:** As the product owner, I want a complete, consistent visual identity and asset pack so I can approve the art direction before any game code is written.

1. THE SYSTEM SHALL provide a MOBOP wordmark, app icon, Slime Volley logo, game icon, colour palette sheet and typography sheet.
2. THE SYSTEM SHALL provide Bloop artwork: main illustration; front, side and three-quarter views; happy, angry, shocked, sad, mischievous and excited expressions; victory, defeat, squash, stretch, jump, bounce and hit poses.
3. THE SYSTEM SHALL render all Bloop artwork from one shared rig so that proportions, palette and outline are identical.
4. THE SYSTEM SHALL provide main menu, lobby, gameplay (single phone and 4-phone board) and results (win and lose) screen designs at 390 × 844.
5. THE SYSTEM SHALL provide reusable UI components: buttons (primary, secondary, icon), panels, room-code tiles, player cards, ready badges, score pills, timer and toasts.
6. THE SYSTEM SHALL export SVG sources, transparent PNGs at 1x and 2x where relevant, and sprite sheets with uniform cells.
7. THE SYSTEM SHALL provide a contact sheet that shows the whole direction on one image.
8. WHILE the user has not explicitly approved M1, THE SYSTEM SHALL keep all proposed art in `design-preview/` and SHALL NOT reference it from application code.

## R2 Rooms and joining
1. WHEN a player taps Create Room, THE SYSTEM SHALL create a room with a 4-letter code and show the code and a QR code.
2. WHEN a player enters a valid code or scans the QR code, THE SYSTEM SHALL seat them in the lobby within 2 s on the same LAN.
3. THE SYSTEM SHALL support 2–4 players per room and SHALL reject a 5th player with a "Room full" message.
4. WHEN all seated players are ready and at least 2 are seated, THE SYSTEM SHALL enable Start Game for the host.

## R3 Shared board
1. WHEN the match starts, THE SYSTEM SHALL show each phone its position in the row and a coloured alignment stripe on each edge that touches a neighbour.
2. THE SYSTEM SHALL render one continuous court across all phones, using each phone's physical width in mm.
3. WHEN Bloop crosses from one phone to its neighbour, THE SYSTEM SHALL keep its height and velocity continuous, with no visible jump greater than 4 mm.

## R4 Gameplay
1. WHEN a player flicks within the hit radius on their own phone, THE SYSTEM SHALL apply an impulse matching the flick direction and speed, clamped to max power.
2. THE SYSTEM SHALL enforce the touch limit, the floor and out rules, the scoring and the match end exactly as in gameplay-rules.md.
3. WHEN a point is scored, THE SYSTEM SHALL show the new score and the score effect on every phone within 150 ms of each other, and within 250 ms of the server event (this includes the 100 ms interpolation delay).
4. THE SYSTEM SHALL show Bloop's expression for its current state (see Feel targets).

## R5 Resilience
1. WHEN a phone disconnects mid-match, THE SYSTEM SHALL pause the rally and hold the seat for 30 s.
2. WHEN the phone reconnects with its seat token within 30 s, THE SYSTEM SHALL restore its slot and resume after a 3-second countdown.
3. IF the seat is not reclaimed within 30 s, THEN THE SYSTEM SHALL return all players to the lobby with the scores discarded.

## R6 Results
1. WHEN the match ends, THE SYSTEM SHALL show winning and losing states with the final score.
2. WHEN all connected players tap Rematch, THE SYSTEM SHALL start a new match with the same teams. WHEN any player taps Back to Lobby, THE SYSTEM SHALL return the whole room to the lobby with ready flags cleared.

## R7 Distribution
1. THE SYSTEM SHALL build an Android APK with Capacitor that runs on Android 10+ at 60 fps on a mid-range phone.
