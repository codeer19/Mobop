import { ASSETS } from '../assets/manifest.js';
import { ghostChaseAssets } from '../assets/ghost-chase/manifest.js';
import { bumperBashAssets } from '../assets/bumper-bash/manifest.js';
import { bumperBashScreens } from './bumper-bash.js';
import { ghostChaseScreens } from './ghost-chase.js';
import { slimeVolleyScreens } from './slime-volley.js';
import type { GameDefinition } from './types.js';

/**
 * The arcade's games, in card order. Adding a game = one entry here (plus its screens module).
 * A `coming-soon` entry (no screens) renders as a non-playable card.
 */
export const GAMES: readonly GameDefinition[] = [
  {
    id: 'slime-volley',
    name: 'Slime Volley',
    description: 'Swipe, bounce and smash your way to victory.',
    cardArt: ghostChaseAssets.cardArtSlimeVolley.url,
    icon: ASSETS.brand.gameIconSlimeVolley.url,
    minPlayers: 2,
    maxPlayers: 4,
    status: 'available',
    playLabel: 'PLAY',
    howTo: ['Swipe to push your slime. Swipe up to jump.', 'Swipe into the ball to hit it that way.', 'Keep the ball off your floor, land it on theirs!'],
    shareTitle: 'Play Slime Volley with me',
    playTestId: 'btn-play',
    screens: slimeVolleyScreens,
  },
  {
    id: 'ghost-chase',
    name: 'Ghost Chase',
    description: 'Run, jump, slide and survive across every screen.',
    cardArt: ghostChaseAssets.cardArt.url,
    icon: ghostChaseAssets.gameIcon.url,
    minPlayers: 2,
    maxPlayers: 4,
    status: 'available',
    playLabel: 'PLAY',
    howTo: ['Tap to jump over ground obstacles.', 'Swipe down to slide under hanging ones.', 'The phone with the ghost is in control.'],
    shareTitle: 'Play Ghost Chase with me',
    screens: ghostChaseScreens,
  },
  {
    id: 'bumper-bash',
    name: 'Bumper Bash',
    description: "Crash into your friends. Don't get knocked out.",
    cardArt: bumperBashAssets.cardArt.url,
    icon: bumperBashAssets.gameIcon.url,
    minPlayers: 2,
    maxPlayers: 4,
    status: 'available',
    playLabel: 'PLAY',
    howTo: ['Swipe anywhere to drive your car that way.', 'Bash the others over the outer rim.', 'Two lives each. The last car on the floor wins!'],
    shareTitle: 'Play Bumper Bash with me',
    screens: bumperBashScreens,
  },
  {
    // The approved arcade-home mocks end the list with this placeholder. No game behind it: no PLAY button.
    id: 'coming-soon',
    name: 'Coming soon',
    description: 'A brand-new game for your table.',
    cardArt: null,
    icon: null,
    minPlayers: 2,
    maxPlayers: 4,
    status: 'coming-soon',
    playLabel: 'PLAY',
    howTo: [],
    shareTitle: '',
  },
];
