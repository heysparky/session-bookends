# CLAUDE.md

Session Bookends (`session-bookends`) is a Foundry VTT V14 module. So far it has a main menu and a D&D character creation wizard. The user is still deciding what each section of the menu (characters, journal, bastion, map, campaign-specific) does, so do not build those or carry any over from `foundry-landing-page`.

## Constraints

- Vanilla JS and Foundry APIs only, with no npm and no build step, so the module loads straight from the repo folder.
- Imports are relative (`./` or `../`), because there is no bundler to resolve package names.
- React to Foundry hooks and sockets instead of polling with timers, so every client stays in sync without extra load.
- Every visible string goes through `game.i18n` with a key in `lang/en.json`, so the module can be translated and no text is hard-coded.
- CSS classes, flags, settings and socket events are prefixed with the module id, so they cannot clash with anything else installed.
- Only the active GM client writes documents that players do not own, because Foundry rejects those writes from player clients.
- CSS that animates respects `prefers-reduced-motion`, so people who turn motion off are not shown any.
- Do not build UI for features that do not exist yet, so users never meet a dead button or a "coming soon".
- Every new picture or sound gets a line in `CREDITS.md` with its source and licence, because the repo is public.

## How the code works

- `main.js` registers the settings, the keybinding and the hooks. `scripts/main-menu.js` is the full-screen menu and `scripts/menu-editor.js` is the GM's editor.
- The whole menu is one world setting, `menu`, shaped by `MenuData` in `scripts/menu-data.js`. The colour wash behind the words is the same picture, scaled up and blurred around the spot `washX`, `washY`. New fields need an initial value there, so saved menus keep loading.
- `scripts/targets.js` lists what an entry can open. An entry the user cannot open is left out of the menu, so there are no dead buttons. The exception is "My character" (`scripts/own-character.js`), which shows a line of text when there is nothing to open. In D&D it starts the wizard, and in other systems it follows Foundry's "Create New Actors" permission.
- The menu's z-index is just under Foundry's windows, so sheets and journals open on top of it.
- Music is a Foundry playlist. Only the active GM starts it, at the start of a session, and never over music that is already playing. Coming back to the menu mid-game starts nothing. Choosing the bundled track in the editor creates a playlist for it, flagged `starter`.

### The character creation wizard

- It only exists in D&D 5e worlds (`hasWizard()`), and extends the system's own character creation in the system's own look. It uses the system's CSS classes and variables, never fixed colours, so it follows each player's theme.
- `scripts/wizard.js` runs the steps. The character is plain data in memory until the end, so stopping leaves nothing behind.
- Species, background and class are the system's own Compendium Browser and advancement windows (`scripts/origin-steps.js`). A `dnd5e.preAdvancementManagerComplete` hook takes the result and stops the system saving it. If one of these steps fails, the player finishes on the sheet.
- Players never get permission to create actors, and the module never changes that permission. A finished character waits in the `newCharacter` flag on the player's own user, and the active GM's client creates it (`scripts/new-character.js`), at once or at login.
- The words for "How your scores show" are read from the GM's own books or typed by the GM. The Player's Handbook ones are not openly licensed, so never put them in this repo.
- `scripts/wizard-options.js` holds the GM's options, saved as the world setting `wizard`.

## Working here

- Run `bash scripts/check.sh` before handing work back. CI runs the same checks on every push and pull request. Everything above "This repo's own checks" is shared with the user's other Foundry repos, so a change there has to go to all of them.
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
