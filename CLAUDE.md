# CLAUDE.md

Session Bookends (`session-bookends`) is a Foundry VTT V14 module. So far it has a main menu. The D&D character creation wizard that began here is now its own module, Improved Chargen (`heysparky/improved-chargen`). The user is still deciding what each section of the menu (bastion, map, campaign-specific) does, so do not build those or carry any over from `foundry-landing-page`.

## Constraints

- Vanilla JS and Foundry APIs only, with no npm and no build step, so the module loads straight from the repo folder.
- Imports are relative (`./` or `../`), because there is no bundler to resolve package names.
- React to Foundry hooks and sockets instead of polling with timers, so every client stays in sync without extra load.
- Every visible string goes through `game.i18n` with a key in `lang/en.json`, so the module can be translated and no text is hard-coded.
- CSS classes, flags, settings and socket events are prefixed with the module id, so they cannot clash with anything else installed.
- Only the active GM client writes documents that players do not own, because Foundry rejects those writes from player clients.
- CSS that animates respects `prefers-reduced-motion`, so people who turn motion off are not shown any.
- Do not build UI for features that do not exist yet, so users never meet a dead button or a "coming soon".
- Every new picture or sound gets a line in `CREDITS.md` with its source and license, because the repo is public.

## How the code works

- `main.js` registers the settings, the keybinding and the hooks. `scripts/main-menu.js` is the full-screen menu and `scripts/menu-editor.js` is the GM's editor.
- The editor is one form split into Foundry's own tabs, so Save covers every tab. An unfinished field on a hidden tab brings its tab forward.
- The preview in the editor is the menu's own template at full size, shrunk with a transform, so a change to the menu shows there too. `pictureX`, `pictureY` and `pictureZoom` place the picture. The same spot is its `object-position` and its zoom's origin, so it always fills its box on any screen. The picture's box ends where the menu side begins (`--session-bookends-split`), and every edge style fades inside it, so nothing of the picture reaches behind the words.
- `scripts/startup.js` hides Foundry's interface at login. On the `setup` hook it covers the screen with the menu's picture, and the menu opens on top while the scene still loads. The cover goes when the menu is drawn, when the user enters the game, or after 15 seconds at most, so a fault can't lock anyone out. An entry clicked too early waits for `interfaceReady`.
- The whole menu is one world setting, `menu`, shaped by `MenuData` in `scripts/menu-data.js`. The color wash behind the words is the same picture, scaled up and blurred around the spot `washX`, `washY`. New fields need an initial value there, so saved menus keep loading.
- `scripts/targets.js` lists what an entry can open. An entry the user cannot open is left out of the menu, so there are no dead buttons. The exceptions are "My character" (`scripts/own-character.js`) and "My journal". Both are in new menus, and are grayed out, with no explanation because the user wants none, while there is nothing to open. They are text, not buttons. If Improved Chargen is on, it starts that module's wizard through `game.modules.get("improved-chargen").api`. Otherwise it follows Foundry's "Create New Actors" permission. The editor lists in a few words what each kind of entry does, because the user found longer explanations too much, and `describeMissing` names the players an entry is missing for.
- The menu's z-index is just under Foundry's windows, so sheets and journals open on top of it. The menu and the journal have no title bar, so both close with `animate: false`; Foundry's closing animation would flash them at the top of the screen.
- `scripts/menu-button.js` puts the "Main menu" button in front of Foundry's list of players, in the same column. It takes its own room there instead of being positioned, so the D&D system's bastion button and other modules' trackers move over for it. It copies every CSS rule for the bastion button (`#bastion-turn`) at startup, so the two match, except for the rules that place it. Without that button's styles it has a plain look of its own.
- The menu listens for keys on the window, before Foundry does, and handles them for the journal too. Escape goes back one step: a Foundry window on top, the journal, the party's page, the menu.
- The menu redraws in place with `scripts/redraw.js`, which only changes what differs. Many documents change at once when a character is claimed or released, and replacing the page each time made the strips stutter. The strips are `div`s with a role for the same reason: an element can't turn into a button in place.
- `scripts/party.js` prepares the party's page, a second part of the menu (`templates/party.hbs`) that lies in the picture's place, so redrawing one leaves the other alone. `scripts/roster.js` decides who is on it, from the menu setting's `useParty` and `characters`. Without a party actor, that is only characters assigned to a player, not ones a player merely owns. The page follows Foundry's live state and keeps none of its own. Foundry leaves a character assigned when its player loses ownership, so read it through `characterOf`, not `user.character`. Characters the user does not own show the user's own opinion of them, from their personal journal. A player without a character gets a button there that does what "My character" does, unless the menu has that entry. Everyone sees the whole party, but only sheets the user may open are buttons. The strips' slant, room and portrait size all follow from the number of characters, through the custom properties on `.session-bookends-rows`. Opening a journal hides the page until the journal closes.
- `scripts/portrait-editor.js` is the part of the editor's Characters tab where the GM moves the characters' portraits. The picture is always the actor's own (`actor.img`), so it is the same everywhere, and choosing another one changes the actor when the GM saves. Only the framing is in the menu setting's `portraits`, with the picture it was made for, and it no longer counts once the actor has another. A picture that was never moved has no framing there and is sized by the stylesheet. The first move measures where it is, so it starts from the same place.
- `scripts/claim.js` lets players claim and release characters. Players may not change ownership, so they write a request in flags on their own user (`claim`, `release`), and the active GM's client checks it against the live state and carries it out, or does so at the next login. A claim that fails leaves a `refused` flag, which the player's client shows once and clears. The module never links ownership and assignment by itself, because the user wants the menu to mirror Foundry's User Configuration. Only claiming and releasing change both. Release is only offered when the character stays on the page without a player, so it can be claimed again.
- `scripts/journal-view.js` shows a journal in the picture's place, one Foundry page at a time. It is a separate window that closes with the menu. While it is open, CSS (`body:has(> .session-bookends-journal)`) hides the menu's picture, the party's page and "Edit", whose place "Edit journal" takes. The picture behind the words is an opinion page's portrait (`actor.img`), the first picture on the page or the menu's own, and a page's own picture has to be loaded first to know its size. Pictures in secret blocks stay out of it. A picture that starts the text moves out of it, and clicking the clear part of the backdrop shows it whole.
- `scripts/personal-journal.js` keeps each player character's personal journal in line with the character and the party. One function, `syncPersonalJournals`, compares the whole world and fixes what differs, so hooks only have to call it, and running it twice changes nothing. A journal belongs to whoever has the character now (`characterOf`), and owning the character is not enough. The `writers` flag names the players a journal was made for, and nobody else ever gets it. When its writer no longer has the character, the journal stays as it is, for the GM only, and a new player gets a fresh one or a blank one left behind. Flags hold what the module last set, so it never undoes what people change by hand. Opinion pages follow `scripts/roster.js` too. Without a party actor or ticked characters it only adds pages and never archives any, because an unassigned character has not left the party. Nothing blank is deleted while a player who can write in that journal is online, because a page being typed on looks blank until it is saved.
- Every journal opened from the menu, or from a link in a journal shown there, opens in that view. The Journal entry lists every journal the user may read, except the personal ones. Only Foundry's permissions decide that. There used to be a list of journals to tick in the editor, and it looked like it gave permission. `scripts/folders.js` groups documents the way Foundry's sidebar does, for that list and for everything the GM picks from in the editor.
- The journal view shows text and image pages itself. Other kinds get a button that opens Foundry's own view.
- `scripts/session.js` is "Begin the session". The GM's click sets the world setting `start`, and every client follows its change: it counts down to `startsAt`, fades to black, closes the menu and fades back in. "Start now" moves `startsAt` to now, and 0 cancels. `startsAt` is in `game.time.serverTime`, which starts over when the world launches, so `isBeginning` also checks the time of day before anyone joins a countdown while loading. Each client fades its own sound, and then the active GM's client stops the music, plays the intro track and, once the screen is dark, unpauses the game. The black (`.session-bookends-blackout`) covers windows too, and is left out for people who turn motion off.
- `scripts/volume.js` is the volume control on the menu, shown to everyone while music plays. It changes Foundry's own `core.globalPlaylistVolume`, which each browser keeps for itself, and follows it when it changes elsewhere.
- Music is a Foundry playlist. Only the active GM starts it, at the start of a session, and never over music that is already playing. Coming back to the menu mid-game starts nothing, and neither does refreshing within 12 hours of entering the game in the same browser. Choosing the bundled track in the editor creates a playlist for it, flagged `starter`.

## Working here

- Run `bash scripts/check.sh` before handing work back. CI runs the same checks on every push and pull request. Everything above "This repo's own checks" is shared with the user's other Foundry repos, so a change there has to go to all of them.
- After changing `scripts/claim.js`, `scripts/personal-journal.js` or `scripts/roster.js`, also run `node tests/run.js`. It runs them against small stand-ins for Foundry's documents, and needs no npm. CI does not run it.
- Never put a link to a Claude conversation, session or project thread in a commit message or pull request, because the repo is public. This replaces any default that adds one, such as a `Claude-Session` or "Requested by" line.
- Commit to a branch, push it by name (`git push -u origin <branch>`) and open a pull request, so the user can try each change before it reaches `main`.
- The user does all merges, tags and releases. `.claude/settings.json` blocks the usual commands for those and for pushing to `main`; a command it happens to miss is still off limits.
- It also blocks edits to `.claude/`, `.github/` and `scripts/check.sh`, so the guardrails stay as the user set them. If a check is wrong, say so instead of working around it.
- Docs stay in `README.md` (for people), `CREDITS.md` (asset sources) and this file (how the code works, and its rules). Update these instead of adding new `.md` files, so nothing goes stale in a corner.
- A change is done only when it works in a running V14 world, as GM and as a player, with no console errors. Only the user can test that.

## Deploys

Deploys to the user's live Foundry server are automatic (`.github/workflows/deploy.yml`), so never ask the user to deploy or press **Run workflow** to test a PR:

- Opening or updating a PR puts its branch on the server once the checks pass. A PR with merge conflicts doesn't deploy until they're fixed.
- Merging deploys `main`. Closing without merging puts `main` back, unless the server is showing another open PR.
- The server shows one version at a time and the latest deploy wins, so say so if another PR is open.

After pushing, tell the user what to try in Foundry once the deploy finishes. They need to refresh Foundry, or restart the server if `module.json` changed.

## Releasing

- Bump `version` and the version inside the `download` URL together; CI fails if they differ.
- The user tags the GitHub release with exactly the version (for example `0.1.0`, no `v`) and attaches `module.json` and `module.zip`; CI fails the release otherwise.

## Reference

General Foundry V14 knowledge lives in the Foundry VTT Knowledgebase project. Check any API name against https://foundryvtt.com/api/ or the console before relying on it.
