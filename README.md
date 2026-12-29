# Hushbell

*Somewhere soft is waking up.*

A cozy, original island village life-sim for the browser. The Long Frost has put **Sugarlily Isle** into a snowy nap; the Hush Bell in its lighthouse has wound down. Wake the island one small kindness at a time until the Bell rings again. Brew coffee at the café, shop for pink and cheetah-print outfits,
decorate your yard, make friends with animal neighbors, collect little treasures, wander the island, and release soft
**Afterglow Lanterns** that drift to a hillside grove. (Farming is just one tiny garden plot.)

All art is **drawn in code** (Three.js, canvas, CSS) — there are no image files or downloaded art assets. The only bundled font is Fredoka (SIL Open Font License).

See [DESIGN.md](DESIGN.md) for the design, the lantern hook, villagers, seasons and roadmap.

## Play locally

```bash
npm install
npm run dev
```

Then open the URL Vite prints (the game is served under `/comfy/`).

## Build

```bash
npm run build     # type-checks, then builds to dist/
npm run preview   # serve the production build locally
```

The Vite `base` is `/comfy/` for GitHub Pages. A workflow in `.github/workflows/deploy.yml` builds and deploys on pushes to `main`.

## Starting out

The game opens on a **main menu** over a live, slowly drifting view of Sugarlily Isle (lanterns rising, petals on the breeze).

- **New Game** plays a short arrival intro (about 35 seconds): a balloon ride in over the island, then Mimsy shuffles over to say hello. It plays once per new save and can be skipped at any moment.
- **Continue** appears when a save exists and goes straight into play, with no intro.
- **Settings** (separate **Music** and **Sound effects** sliders, controls reference) and **Credits** work with every input device.

Skipping the intro: `Esc`, the controller's **B**, or the on-screen **Skip** pill always skip. Before Mimsy starts talking, `Space` / `Enter` / **A** / a click or tap skip too; once she is talking they finish the line and move to the next one.

## Controls

Play with a keyboard and mouse, a controller, or touch. On-screen button hints follow whichever device you used last, and the in-game help (`H`, or the **? Help** button) puts that device's card first.

### Keyboard & mouse

| Input | Action |
| --- | --- |
| WASD / Arrow keys | Walk (smooth, camera-relative) |
| Shift | Hold to run, including the rest of a click-to-walk |
| E / Space | Talk, shop, interact with what you are facing |
| F | Use the selected hotbar item on the tile in front |
| Click | Walk there, or interact with a villager, shop, garden tile or yard tile |
| 1–9 / Q R / mouse wheel | Select a hotbar slot |
| B | Bag and wardrobe |
| J | Journal (quests, collection, friends, lanterns) |
| L | Lantern grove |
| H | Help |
| Esc | Pause menu (resume, journal, settings, back to title) · closes a window |
| `[` `]` · `-` `=` | Orbit the camera · zoom (Backspace resets) |

### Controller (Gamepad API, standard mapping)

| Input | Action |
| --- | --- |
| Left stick | Walk; tilt sets the pace, and a full tilt is a normal walk (radial deadzone) |
| A | Talk, shop, interact |
| B | Hold to run, including a tap-walk · close a window |
| X | Use the selected hotbar item on the tile in front |
| Y | Bag and wardrobe |
| LB / RB | Previous / next hotbar slot (switch tabs inside a window) |
| Start | Pause menu |
| View (Select / Back) | Bag |
| D-pad | Move the focus ring in menus (left / right also steps the hotbar while walking) |
| Right stick · LT / RT | Orbit and tilt the camera · zoom (click the stick to reset) |

Controllers can be plugged in or removed at any time; a small toast confirms it. Most browsers only report a controller after its first button press.

### Touch

The touch overlay appears only when touch is in use, and is just two things:

| Input | Action |
| --- | --- |
| Drag on the left half | Floating joystick, appears under your thumb; tilt sets the pace, and a full drag is a normal walk |
| **A** (bottom, green) | Talk, shop, interact |
| **B** (right, red) | Hold to run, including a tap-walk · close a window |
| **X** (left, blue) | Use the selected hotbar item |
| **Y** (top, yellow) | Bag and wardrobe |
| Tap a hotbar slot | Switch tools |
| Tap the island | Walk there, or talk to who you tap |

The journal, bag and help are also on the buttons at the top of the screen. The pause menu (resume, settings, back to title) is the **Pause menu** row at the bottom of the Journal. The layout respects notches and home-indicator insets in portrait and landscape.

### Menus and windows

Every menu and window works with all three: D-pad / stick / arrow keys move the pink focus ring, **A** / `E` / `Enter` confirms, **B** / `Esc` goes back or closes, **LB RB** / `Q R` switch tabs, and on touch you simply tap.

## Music and sound

All music and sound effects are **original and synthesized live** with the Web Audio API: no audio files or samples. A small step sequencer (`src/audio/sequencer.ts`) plays seven looping compositions written as data (`src/audio/tracks.ts`), and a director (`src/audio/director.ts`) crossfades between them:

| Where | Track |
| --- | --- |
| Main menu | *Pink Morning Doorbell* |
| Arrival intro | *Balloon Drift* |
| Town, morning/daytime | *Sugarlily Stroll* (a flute layer at dawn, a counter-melody and fuller percussion later in the day) |
| Town, evening | *Lantern Hour* |
| Town, night | *Starlit Hollow* |
| Café panel | *Steam & Saucers* |
| Boutique panel | *Runway Bounce* |

Sound effects (clicks, panel open/close, footsteps by surface, pickups, pips, gifts, brew-done, quests, and per-villager dialogue blips) are triggered from the real game events. Browsers keep audio off until the first tap, key or controller button, so the music starts then. Audio pauses while the tab is hidden and returns at your saved volumes. The **Music** and **Sound effects** sliders (Settings, from the main menu or the pause menu) persist in `comfy.settings.v1`; an old single `volume` setting seeds both.

For testing, `?input=keyboard|gamepad|touch` pins the prompt style, `?scene=game` skips the menu and `?scene=intro` replays the intro.

`?cutscene=<id>` jumps into play and previews one scene without marking it seen or paying anything: `harvest-feast`, `christmas-eve`, `christmas-day`, `first-snowfall`, `tree-lighting`, `new-year`, `new-year-dawn`, `first-pie`, `golden-pie`, `first-pet`, `friend-moves-in`. The first Mimsy errand, "Make Mimsy a Pink Puff Latte", starts by itself once the help window has been seen, and adopting a kitten or puppy at the Pet Nook plays the short `first-pet` scene once. Add `&seek=<seconds>` (or `&t=`) to jump that far into any preview, and `&hold=1` to freeze it there.

**Twinkle New Year** (Dec 31 to Jan 1) fills Sugarlily Square with the Midnight Star Arch, light strings and three stalls: wish lanterns, a sky launcher, and sparkle cider with a daily fortune. The arch plays the midnight countdown (from the evening of Dec 31, and again on Jan 1) and the first sunrise (Jan 1). Previews: `?event=newyear`, `?event=newyear&date=2027-01-01`, `?cutscene=new-year`, `?cutscene=new-year-dawn`; none of them write the save.

**Friend Moves In.** When a friend reaches **8 hearts** ("Dear friends") they ask to move into a little cottage of their own on open town grass, once per friend: a short scene (you look over the plot, they ask, the house appears), then they live at its door, a housewarming letter with a small gift lands in the mailbox, and the first one finishes the journal goal "A House for a Friend". All eight friends can do it, including the café, boutique and garden regulars and the friends from the far areas (once their area is open). Scenes play one at a time when the screen is clear. Preview it with `?cutscene=friend-moves-in` and pick who with `&friend=<id>` (`mimsy` by default; `nimbus` only walks about at dusk, so add `&hour=20`). A preview shows a stand-in house and never saves, pays or marks anything. Progress lives in the optional save field `movedIn` (a list of villager ids); a save without it simply has nobody moved in yet, and the save key stays `comfy.save.v1`.

The **Twinkle Advent Calendar** (December 1–24) opens from the town tree during Twinkle Season, or from Journal › Events. One door a day; missed doors stay openable through December 25. `?advent=open` previews it on any date (outside December 1–25 it behaves like December 24). `?date=YYYY-MM-DD` and `?event=twinkle` still set the calendar day the doors follow. Example: `?scene=game&advent=open` or `?scene=game&date=2026-12-08`.

The **Today** card greets you once each calendar day when you press Continue (errands still on the board, one friend to see, the boutique’s fresh rack, unread mail, and a festival or an unopened advent door when one is waiting). Tap anywhere or **Tuck it away** to close it. Open it again from the **♡ Today** chip or from Journal. `?today=show` opens it even if you already saw it today. It follows `?date=` and `?event=` the same way the rest of the calendar does. `?cutscene=` still plays its scene instead, and `?advent=open` still opens the calendar unless `?today=show` is set too. Example: `?scene=game&today=show` or `?scene=game&date=2026-12-08&today=show`.

The game follows your local clock for the time of day and the real calendar month for the season. Progress autosaves in your browser (localStorage).
