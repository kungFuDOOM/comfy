// Twinkle New Year: two days of midnight in Sugarlily Square. Real dates Dec 31, 2026 to Jan 1, 2027, peak Dec 31.
// A standalone event: Twinkle Season still ends Dec 26 (Christmas Eve and Day in gathering.ts are untouched), Dec 27 to 30
// stay quiet, and Warm Cup Market (Jan 15 to 18) is far enough away not to overlap. January is Snowfluff by the calendar
// month already, so the island is snowy without any `season` override.
//
// The square (newyearWorld.ts) grows the Midnight Star Arch round the fountain plus three stalls. On both days: wish
// lanterns, the sky launcher, sparkle cider toasts and a daily fortune (newYearFun.ts). The arch plays the countdown
// (scene `new-year`, from the evening of Dec 31 and again on Jan 1) and, on Jan 1, the first sunrise (`new-year-dawn`).
// The `night` counter and milestone (Midnight Star Headband) are the original ones and are saved: never rename them.
// Preview: ?event=newyear (Dec 31), ?event=newyear&date=2027-01-01, ?cutscene=new-year, ?cutscene=new-year-dawn. None of
// these ever write the save.
import { registerEvent, type EventDef } from '../events';
import { blockTilesWhileActive } from './festivalKit';
import { ARCH_TILES } from './newYearArch';
import { newYearSpots } from './newYearFun';
import { NEWYEAR, NEWYEAR_COUNTER } from './newyearIds';
import { CIDER_TILES, createNewYearWorld, LANTERN_TILE, LAUNCH_TILE } from './newyearWorld';

export { NEWYEAR, NEWYEAR_COUNTER };

export const newYearEvent: EventDef = {
  id: NEWYEAR,
  name: 'Twinkle New Year',
  icon: '🎆',
  start: '2026-12-31',
  end: '2027-01-01',
  peakDay: '2026-12-31',
  blurb: 'Two sparkling days at the turn of the year: a star arch in the square, a countdown with everyone, fireworks, wish lanterns and the first sunrise.',
  banner: 'Twinkle New Year! The square is glowing for midnight.',
  peakBanner: 'It is New Year\'s Eve! The Midnight Star Arch is up in the square.',
  peakTitle: 'New Year\'s Eve!',
  peakSub: 'Count down together in Sugarlily Square',
  items: ['ny_midnight_star', 'ny_countdown_gown', 'ny_confetti_tutu', 'ny_sunrise_cardigan', 'fortune_star', 'd_ny_lantern', 'd_ny_rockets', 'd_ny_clock'],
  chapters: [
    { id: 'eve', title: 'New Year\'s Eve', start: '2026-12-31', hud: 'New Year\'s Eve · Count down in the square', blurb: 'The arch is up, the cider is fizzing, and everyone is staying awake. Mostly.', toast: 'It is New Year\'s Eve! The Midnight Star Arch is up in the square ⭐' },
    { id: 'day', title: 'New Year\'s Day', start: '2027-01-01', hud: 'New Year\'s Day · See the first sunrise', blurb: 'The first morning of the year. Meet everyone at the arch for the sunrise; every stall is still open.', toast: 'Happy New Year! Meet everyone at the arch for the first sunrise 🌅' },
  ],
  activities: [
    { id: 'countdown', icon: '🎆', title: 'Count Down Together', desc: 'Stay up with your friends in Sugarlily Square on New Year\'s Eve and count the last seconds of the year. Missed it? Visit the arch on New Year\'s Day.', counter: NEWYEAR_COUNTER, goal: 1 },
    { id: 'wishes', icon: '🏮', title: 'Wish Lanterns', desc: 'Pick a wish at the lantern rack west of the fountain and let it float away.', counter: 'wishes', goal: 3 },
    { id: 'shells', icon: '🚀', title: 'Sky Launcher', desc: 'Choose rockets at the launcher east of the fountain and light up the square. Three unlock the Big Finish.', counter: 'shells', goal: 5 },
    { id: 'toasts', icon: '🥂', title: 'New Year Toasts', desc: 'Pour Sparkle Cider at the stall south of the fountain and serve a cup to different friends. The first cup each day is free.', counter: 'toasts', goal: 3 },
    { id: 'fortunes', icon: '🌟', title: 'Fortune Tray', desc: 'Draw a fortune at the cider stall, once each day. The first one comes with a star clip to wear.', counter: 'fortunes', goal: 1 },
    { id: 'dawn', icon: '🌅', title: 'First Sunrise', desc: 'On New Year\'s Day, meet everyone at the arch, let the lanterns go and watch the sun come up.', counter: 'dawn', goal: 1, chapter: 'day' },
  ],
  milestones: [
    { id: NEWYEAR_COUNTER, counter: NEWYEAR_COUNTER, goal: 1, title: 'Midnight Wish: Midnight Star Headband', reward: { pips: 30, items: ['ny_midnight_star'] } },
    { id: 'w1', counter: 'wishes', goal: 1, title: 'First Wish: bonus pips', reward: { pips: 25 } },
    { id: 'w3', counter: 'wishes', goal: 3, title: 'Three Wishes: Wish Lantern Lamp', reward: { pips: 25, items: ['d_ny_lantern'] } },
    { id: 's2', counter: 'shells', goal: 2, title: 'Spark Starter: Pocket Rocket Trio', reward: { items: ['d_ny_rockets'] } },
    { id: 's5', counter: 'shells', goal: 5, title: 'Sky Painter: Countdown Sparkle Gown', reward: { pips: 50, items: ['ny_countdown_gown'] } },
    { id: 'c1', counter: 'toasts', goal: 1, title: 'First Toast: Confetti Pop Tutu', reward: { items: ['ny_confetti_tutu'] } },
    { id: 'c3', counter: 'toasts', goal: 3, title: 'Cheers All Round: Tiny Midnight Clock', reward: { pips: 60, items: ['d_ny_clock'] } },
    { id: 'dawn', counter: 'dawn', goal: 1, title: 'First Light: First Sunrise Cardigan', reward: { pips: 40, items: ['ny_sunrise_cardigan'] } },
  ],
  world: createNewYearWorld(),
  spots: () => newYearSpots,
  onStart() { for (const s of sync) s(); },
};

registerEvent(newYearEvent);

// solid pieces, each with a clear spot to step to if somebody is standing there when the square dresses up
const sync = [
  blockTilesWhileActive(NEWYEAR, ARCH_TILES, { x: 48.5, y: 40.6 }),
  blockTilesWhileActive(NEWYEAR, CIDER_TILES, { x: 47.5, y: 47.2 }),
  blockTilesWhileActive(NEWYEAR, [LANTERN_TILE, LAUNCH_TILE], { x: 48.5, y: 45 }),
];
