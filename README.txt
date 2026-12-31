E7 Forge
========

Gear optimizer for Epic Seven on Windows, built because Fribbels stopped
getting updates. It reads gear and heroes from game traffic, so there's no
export/import step.

Version 0.1.15.

Install
-------

Installer: run E7-Forge-Setup-0.1.15.exe. It installs for your Windows user
only (no admin prompt) into %LOCALAPPDATA%\Programs\E7 Forge, adds Start menu
and desktop shortcuts, and shows up in Settings -> Apps for uninstalling. To
upgrade, run the newer setup over the old one; it replaces the app files and
leaves your data in %APPDATA%\E7 Forge alone, and so does uninstalling. The
setup isn't code-signed, so Windows SmartScreen may say "Windows protected
your PC": click More info, then Run anyway.

Portable build
--------------

1. Extract E7-Forge-win-x64.zip anywhere, e.g. C:\Tools\E7 Forge. For updates,
   delete the old folder and extract fresh. Your data is in
   %APPDATA%\E7 Forge, not the app folder, so nothing is lost.
2. Run E7 Forge.exe.
3. Live Sync needs three things, once:
   - Python 3 from python.org, with "Add python.exe to PATH" ticked.
   - Npcap from npcap.com, with "WinPcap API-compatible mode" ticked.
   - scapy: Account & Live Sync -> Install scapy, or py -m pip install
     scapy==2.8.0.
4. Turn on Live Sync (top right), then start the game and load into the
   lobby. The game sends your whole inventory and roster while loading in,
   and E7 Forge imports it a few seconds later; Sync now forces it. Screens
   opened later (Inventory, Heroes) don't resend it, so to refresh, go back
   to the title screen (or restart the game) and load in again.
5. Memory Imprints, artifacts and EE aren't in the captured data. In Hero
   Optimizer, set each hero's Memory Imprint (Release or Concentration, and
   grade) and enter artifact / EE bonuses once. Later syncs keep them.

No Python or Npcap? Use Import Fribbels / RexQian save… instead. Fribbels, the
RexQian fork and the Dodaca Linux fork all write the same format.

Pages
-----

Data
- Account & Live Sync: capture status, file import/export, snapshots.
- Gear & Upgrade ROI: every item with substats in columns and filters. The
  Forecast simulates each unfinished item to +15 (sub reveals by rank, reforge
  for 85s) and gives its likely tier; hover the tiers for what they mean. If
  you enhanced or rerolled in game without syncing, update the item by hand
  there. Upgrade queue ranks what to enhance next.

Optimize
- Hero Optimizer: pick a hero from the roster on the left. Benchmark mode
  (default) targets the community's top 1% for that hero; you choose 1–4
  priority stats. Custom mode is the old weights/bounds optimizer.
- Account-Wide Optimizer: select heroes, set priorities and speed-order rules,
  and it gears them together without sharing items.
- Speed Tuning: turn-order sim with 0–5% starting CR, pushes, speed buffs.
  Tells you the speed needed to guarantee an order.

Analyze
- Compare Builds Against Community: your hero vs. about 3,000 recent builds
  from the Fribbels hero library.
- Stat Recommendations: targets the community top 1% for the hero, weighted by
  what its kit needs, builds the closest match from your gear, and explains
  the gaps.

PvP
- Offense (Counter Planner): enter an enemy defense, get estimated enemy
  builds, the threats in it, and counter teams from your roster. Each team
  shows its first-turn odds, how much of the enemy's HP its first rotation
  takes, and its gear score against the enemy band. Debuff answers are
  scaled by hit chance (your Effectiveness against their Resistance, with
  the game's 15% resist floor), and so is the enemy's crowd control against
  your Resistance. Sets and artifacts that 30% or more of the band wears add
  threats (Counter set, Immunity set, counterattack artifacts...).
- Guild War Planner: enter several enemy defenses. Each gets a counter team,
  no hero is used twice, and you can lock one of your heroes to a defense.
  Plan gear for all teams solves them from one item pool. Won / Lost buttons
  log each fight; after 30 logged fights the Outlook also shows how often
  teams at that Outlook won for you.
- PvP gear (Counter Planner, War Planner, RTA, Arena, Guild War) aims at the
  community top 1% stat line for each hero (the RTA stat lines). The PvE 15%
  turn gap is never applied to PvP gear plans.
- RTA Draft: a live draft assistant. Set who picks first, enter pre-bans and
  picks as they happen, and it ranks your own heroes for your next pick:
  top-player win rate (shrunk toward the average so small samples don't
  dominate), proven pairs and trios with what you've picked, how well the kit
  answers the enemy's picks so far, how often Champion+ players take the hero
  at that pick slot, and your gear. Each score shows its parts. When both
  teams are in, it ranks which enemy hero to ban and which of yours they'll
  likely ban. Draft cores below it use the same top-player data.
- Arena Defense, RTA Draft, Guild War Offense, Guild War Defense: teams from
  your roster scored with epic7db's A–SS tiers and Champion+ RTA rates.
  Defense scoring favours anti-cleave tools. Guild War Offense builds cleave
  teams when you can field one and leaves pure healers out; otherwise bruiser
  teams.

PvE
- Hunts: Hell and Otherworld guide teams (2026) matched to what you own, with
  stat breakpoints checked against your current builds. Each team says which
  difficulty it is for and how old its guide is; the old stage 13 teams are
  kept under Hell as older guides. Ogre Hunt (Ogre of Hubris) is Otherworld
  only; no source gives its element or stat numbers.
- Expedition: the five co-op bosses, each with its levels, mechanics, stat
  targets, guide teams matched to what you own and teams built from your
  roster. Every boss hits the front slot hardest, so teams lead with a tank.
- Labyrinth & Azmakalis Raid, Dimensional Exploration: teams ranked on camp
  morale (CeciliaBot Camp Simulator rules) and sustain.
- Hunt, Expedition and Labyrinth teams show a turn order: speed pushers, then debuffers,
  then buffers and healers, damage last (a guide's own speed order wins).
  Opening a team in the Account-Wide Optimizer keeps each step 15% faster
  than the next. Settings has 20% or off.
- Abyss: pick a floor range and floor.

Team suggestions show the Imprint Release each team gives. Auras that cover
all allies are added to every member when a team is geared together. For
slot-limited ones (e.g. left and right), PvP gear plans pick the formation
that gets the most from them, apply them to whoever stands in those slots,
and tell you where to stand each hero. Concentration is added to that hero's
own stats everywhere.

Every suggested team has a button that opens it in the Account-Wide Optimizer
with those heroes pre-selected. For PvE it also carries the required
breakpoints over as minimums.

Back / Home / Forward are in the top bar (also Alt+Left, Alt+Home, Alt+Right
and the mouse side buttons).

Live Sync details
-----------------

- capture/e7forge_sniffer.py sniffs TCP ports 3333/5222 with scapy + Npcap and
  streams the payloads to the app. It never sends anything to the game.
- Decoding goes through Fribbels' public decoder (…/dev/getItems), same as
  Fribbels and every fork. To keep load on it low:
  - only new buffers are sent, never tiny keep-alives or ones already decoded;
  - auto-syncs are at least 20 s apart;
  - one keep-alive connection, closed normally when Live Sync stops;
  - Live Sync turns itself off after 10 min with no decoder traffic (Settings
    -> Live Sync).
- Items match by in-game ID, heroes by name. Equipment is relinked from the
  game's "equipped by" IDs, so it doesn't matter which screen you open first.
  Every sync saves a snapshot; the last 25 can be restored.

Data sources
------------

App Info in the app lists every source, what it's used for, and its license.

- Hero stats and skill multipliers: RexQian fork v1.12.12-offline, trimmed to
  the fields E7 Forge uses. Settings -> Update hero data checks the fork's
  newest version tag and Fribbels' own data, keeps whichever knows more heroes,
  and won't replace your data with a shorter list.
- Role tags: EXCOFF E7 Builder hero-effects.json (MIT) plus epic7db skill
  pages.
- Skill catalogue: data/skill-catalog.json, every hero's S1-S3 with its
  effects (who it hits, chance, turns, CR amounts, when it triggers), read
  from EXCOFF's skill text (MIT) and cross-checked against the effect codes.
  Rebuild with: npx tsx scripts/build-skill-catalog.ts <EXCOFF checkout>.
- PvP: epic7db RTA tier list (bundled) and epic7rtastats.com Champion+ rates
  (fetched at most once a day). e7rtabot.com isn't used because its terms
  forbid automated access.
- PvE: data/pve-presets.json, summarised from epic7db, game8, Reddit and
  BlueStacks guides. Each line keeps its source, date and a confidence label.
- Memory Imprints: Release and Concentration values per hero from epic7db hero
  pages (data/imprints.json).
- Camping: CeciliaBot's camping data, fetched at runtime and cached for 7
  days.
- Stat math follows Fribbels' StatCalculator; a test checks one hero against
  Fribbels' numbers.

Weekly meta history
-------------------

data/meta-history/ keeps one snapshot per week of the Champion+ RTA meta from
epic7rtastats.com/meta: top picks, pre-bans, bans, win rates, pick order,
pre-banned pairs, and the most used sets and artifacts per hero. TRENDS.txt
lists the latest week and what moved since the week before: anything that
entered or left a top list, picks or pre-bans that moved 3+ points, and win
rates that moved 2+ points on heroes picked in at least 5% of games.

Run it by hand with: npm run meta:snapshot (one request; it skips a week that
is already saved). A scheduled task runs it every Monday and pushes the result.

The site publishes per-hero numbers, not full 5-hero teams, so the history
tracks heroes, pairs, sets and artifacts rather than whole teams.

Top-player data from E7 Analyzer (manual export)

data/meta-history/e7analyzer/ holds saved copies of the E7 Analyzer meta
dashboard (e7-analyzer-slendymang.vercel.app/meta-dashboard/): over 600,000
top-player matches this season, with win rate, games and pick/ban rate for
every hero, the best pairs and trios, the most pre-banned pairs, the
dashboard's week-over-week movers, and (when the tables are expanded) which
heroes top players take at each of their five picks and how those drafts went.
Files are named by date and rank filter (2026-11-02-champion-plus.json); the
app uses the newest, and a Champion+ export over All Ranks on the same day. REPORT.txt summarises the latest export and,
from the second export on, the games and win rates in the week between the
two exports (season totals hardly move, the weekly slice does).

To add a week:
1. Open the dashboard. Leave the window on Season Start -> Now and set the
   rank to Champion+ (keep the same rank each week so weeks compare).
2. Click "show more" on both hero pools, and "Expand as Table" on Hero
   Performance, First / Second Pick Performance and all ten Draft Position
   cards.
3. Print -> Save as PDF.
4. Run: npm run meta:import-e7analyzer -- "path/to/the.pdf" (needs pdftotext
   from poppler), or send the PDF to have it imported.

Artifact effects and class locks come from the Artifacts tab of the slendy.gg
E7 Dictionary, saved as a PDF and imported with:
npm run data:import-artifacts -- "path/to/the.pdf"

Win rates are from the tracked top player's side, so they sit above 50%;
compare heroes with each other, not with 50%. Player names on the dashboard's
leaderboard are not stored.

Known issues
------------

- Hero level only shows when the capture includes it; otherwise you see stars
  and awakening.
- Skill catalogue gaps: 5 heroes have no skill text upstream (Azure Blood
  Ravi, Nil, Psyche, Mighty Scout, Wild Angara) and use effect codes or
  hand-entered tags only. Ravi and Nil have no role tags yet; try Settings ->
  Fetch missing role tags. About 380 sentences describe one-off mechanics the
  parser doesn't model. Cooldowns are known for 45 skills only. Texts are
  fully enhanced and dated Dec 16, 2026, so a later balance patch can make
  some stale.
- Enemy artifacts come from the community builds' artifact field; a hero with
  few builds in the band may show none.
- The first-rotation damage check uses each hero's best opener once against
  the band's estimated Defense, with expected crits. It ignores buffs other
  than Defense Break, counterattacks and passives that fire mid-turn.
- Not built yet: combat simulator, hero investment planner (needs material
  counts, which capture doesn't decode), history dashboard.

Troubleshooting
---------------

- "Npcap is not installed": reinstall Npcap with WinPcap compatibility mode
  ticked.
- "No new game data": the screen loaded before Live Sync was on. Reopen
  Inventory or Heroes.
- Nothing decodes: VPNs and Hyper-V virtual switches can hide traffic, so try
  without them. If the decoder is down, use file import until it's back (the
  URL is in Settings).
- "Couldn't save your E7 Forge data ... in use by another program": something
  else has the database file (e7forge.sqlite in %APPDATA%\E7 Forge) open, such
  as antivirus, a backup tool or a cloud sync client. E7 Forge keeps retrying
  and keeps your changes in memory meanwhile; it says when it has saved again.
- "Time limit hit" in the optimizer: you're seeing the best found so far.
  Narrow sets or main stats, or add bounds.
- On start, E7 Forge closes any previous E7 Forge window and leftover sniffer
  process. It only touches its own exe and Python processes running
  e7forge_sniffer.py, and tells you what it closed.

Build from source
-----------------

Node 20+. The first run downloads the Electron runtime (~120 MB).
npm run dist:win builds release/win-unpacked. npm run dist:setup then wraps it
in the installer; it needs NSIS 3 (makensis) on PATH.

    setup.bat        :: npm install + pip install scapy
    start.bat        :: build and run
    build-exe.bat    :: portable build in release\win-unpacked
    npm test         :: engine and capture tests

Changelog
---------

0.1.15
This joins two lines of E7 Forge that both grew from 0.1.6 without each other's
work. Everything in 0.1.14 below is here, plus:
- Live Sync: fix for "UNIQUE constraint failed: heroes.id". A synced hero is matched to your saved one by its in-game id first (then by name), so a hero whose name changed is updated instead of added twice. A list that repeats a hero id keeps one copy.
- Saves now land completely or not at all, so a failed save leaves your previous data as it was (fixes "Unable to export: SQLite is busy or locked"). Saving to disk retries when OneDrive or antivirus briefly holds the file.
- Hunts: the toggle is now Hell / Otherworld (stage 13 is gone from the game), with current guide teams for all five classic hunts and the new Ogre Hunt. Old stage 13 teams stay under Hell, marked as older guides. Ogre's element is still not in any source.
- Expedition: new PvE page for the five co-op bosses (Pherus, Symaqus, Lich, Moroi, Gigantes).
- Hunts, Expedition and Labyrinth: PvE speed tuning with a 15% gap between turns (20% or off in Settings). RTA, Arena and Guild War are not affected.
- Skill catalogue for heroes' S1-S3, used by role tags, openers and hit chances.
- Counter Planner: hit chance with the 15% resist floor, set and artifact threats, first-rotation kill check, gear score against the enemy band, turn timing. Aether's element match-ups apply.
- Guild War Planner: one counter team per defense, no hero reused, locked heroes, gear solved together. Won / Lost logging.
- PvP gear plans aim at each hero's community top 1% stat line. An old tier list counts for less and the PvP pages say how old it is.
- Camping: CeciliaBot heroes are matched by game code before name.
- Update hero data now takes the RexQian fork's newest version tag (not GitHub's "Latest" release), also reads Fribbels' data, keeps whichever knows more heroes and never swaps in a shorter list.
- Game data: RexQian v1.12.12-offline. Adds Azure Blood Ravi and the artifact Cold Blood That Swallowed the Sun, and the damage numbers for Psyche's transformed S2.
- Windows installer (E7-Forge-Setup-0.1.15.exe): per-user, upgrades in place, never touches your data.

0.1.14
- Live Sync: after 2 auto-syncs in a row where the decoder finds no gear or heroes, Auto-sync turns itself off, so the log no longer fills with those misses and no more traffic is sent to the decoder. A notification says it was turned off for inactivity, and Account & Live Sync shows when. Live Sync keeps listening, and Sync now still works.
- Auto-sync now has a toggle on Account & Live Sync (it's also in Settings). Turning it back on, or turning Live Sync on, starts the count again: it turns off after 2 more empty auto-syncs in a row. A sync that finds data resets the count; manual Sync now attempts don't count.

0.1.13
- Account-Wide Optimizer, Selected heroes: Min Atk and Max Eff added (13 bounds in all). An empty box is no limit.
- The Profile column now only shows in windows 2150 px wide or more; otherwise hover the ⓘ beside a hero's name to read it. Narrow windows (under 1800 px) use slimmer boxes so every bound still fits.

0.1.12
- Account-Wide Optimizer, "Use sets": the 15% rule is gone. With it on, every hero gets full sets only: one 4-piece plus one 2-piece set, or three 2-piece bonuses. Part of a 4-piece set is never used (e.g. 2 Injury pieces beside two 2-piece sets). A hero gets mixed sets only if its gear can't make any full-set build, and its result says so. Runs are also quicker, since each hero is no longer solved twice.

0.1.11
- Fix: recommended artifacts never showed in the desktop app. The app didn't pass the artifact list from the game data to its window, so no recommendation could be matched (the browser preview had it, which is why it passed there). This also left the hero Artifact picker's list and the artifact names on Compare Builds Against Community empty; both work now.
- Account-Wide Optimizer, Selected heroes: new bounds Min HP, Min Def, Max CR, Min ER (Effect Resistance) and Min CD, beside Min/Max Spd, Min CR and Min Eff. An empty box is no limit.
- In windows narrower than 1800 px the Profile column is hidden to make room; hover a hero's name to read it.
- The desktop self-test now runs the Account-Wide Optimizer through the window and fails if a result has no artifact line.

0.1.10
- Recommended artifacts, on by default in the Account-Wide Optimizer ("Use recommended artifacts") and the Hero Optimizer ("Try recommended artifacts"); one setting for both, remembered. For each hero the top 5 artifacts are ranked from Champion+ RTA hero/artifact picks (weekly snapshot) and then the most-used artifacts in the community's builds for that hero. The highest-ranked one you own is used; if you own none of the five, the owned artifact nearest the top pick (same class or any class, similar Attack/Health balance) is used instead.
- The Account-Wide Optimizer gives each hero one artifact, higher priority first, and never gives one artifact to two heroes. The Hero Optimizer tries up to 3 and the results table says which artifact each build used (runs take up to 3x as long).
- Each result shows the artifact, its level and stats, why it was chosen ("Recommended #2: community top builds, 23%" or "Nearest to X, which you don't own") and whether it's a swap. Only the artifact's Attack/Health/Defense are counted, not its effect.
- "Save as planned" / "Save all as planned" also put the artifact on the hero, taking it off the hero that had it.
- Live Sync now keeps every artifact it sees, worn or not. Until the next sync only artifacts set on heroes are known; with none known, the top pick is used at +30 and the result says to run Live Sync.

0.1.9
- Live Sync reads artifacts: each hero gets the artifact it wears in game, matched by its code. Live Sync sends an artifact's experience, not its level, so an unenhanced one is +0 and an enhanced one is assumed +30 and flagged "(level?)" until you set the real level with the Artifact button; that level is then kept. An artifact you picked by hand is only replaced when the game shows the hero wearing a different one.
- Account-Wide Optimizer: "Use sets" (on by default, remembered). Each hero gets full sets, one 4-piece plus one 2-piece set or three 2-piece bonuses (a 2-piece set may count twice), unless that leaves one of its target stats (weighted stats and minimums) more than 15% lower than the best mixed-set build. Part of a 4-piece set never counts. Each result says which happened, e.g. "Full sets (Destruction + Critical)" or "Sets broken: Speed would be 18% lower with full sets". Runs take about 1.5x as long, since each hero is solved both ways.

0.1.8
- Fix: special pack gear (codes like emp16_w, e.g. Psyche's Sublime Radiance set and Deferred Ascension Wings) was skipped as "unknown slot". The slot is now read from the end of the code.
- The sync log calls set-less items what they are: artifacts, which aren't gear.
- Fix: heroes added after your last "Update hero data" (Psyche, Nil, Bunny Girl Maid Cecilia) showed "no data", no element or class, and no build, because the downloaded copy of the hero data replaced the newer bundled one. The two are now merged: the larger set is used and heroes only the other knows are added.
- Psyche has a portrait (Fribbels' image cache has none for her yet).
- Live Sync: gear that can't be read is no longer dropped silently. The sync log lists how many items were skipped and why (unknown set, grade or slot, or below your minimum enhance), and last-sync-sample.json now keeps those items plus all level-88 gear and the gear of heroes the hero data doesn't know, so they can be checked.

0.1.7
- Aether element (Psyche): new filter chip and element colour, Aether in the Hunts/Abyss element lists, and element match-ups for all six elements (Aether beats Light and Dark; Fire, Ice and Earth beat Aether).
- Bundled hero data updated to Fribbels' 2026-12-11 data: Psyche, Nil and Bunny Girl Maid Cecilia added. Psyche's Memory Imprints and role tags entered by hand (her Release applies to certain tiles, so tick it under Team imprints when it reaches the hero).
- Update hero data now checks Fribbels' data and the RexQian fork and keeps the one with more heroes. The fork stopped updating in September, so before this new heroes never arrived.
- Fix: the Counter Planner never counted Earth heroes' element advantage or disadvantage.
- Guild War Defense: Set team on a suggestion commits it. Set teams are listed at the top with a remove button per hero and Dissolve; their heroes stay out of the suggestions until removed. Saved between sessions.
- Pages fit the window without scrolling: Arena Defense, RTA Draft and Guild War pages have tabs (Teams / Hero pool, plus Live draft on RTA), team cards and the hero pool are paged, Hunts and Abyss have Fight / Recommended teams / Your teams tabs, Labyrinth has Boss / Best camps, and App Info is split into tabs. Each page remembers its last tab. Lists that grow with what you select (gear table, hero list, many heroes in the Account-Wide Optimizer) still scroll.
- Hero Optimizer: Team imprints shows as a one-line bar until you press Edit.

0.1.6
- Hero Optimizer: new Team imprints section. Pick up to three teammates; their Memory Imprint Release auras (plus this hero's own) are added to the hero's stats while optimizing, along with any other team buffs you type in (crit chance, crit damage, Atk/HP/Def %, Speed, Eff, Res). Slot-limited auras count when you tick that the hero stands in that slot. Results, targets and "Now" all include them, so a team that gives crit chance stops the build overshooting 100%. Saved per hero.
- Live Sync: fixed the instructions. The decoder reads what the game sends while loading into the lobby; opening Inventory or Heroes later doesn't resend it. To refresh, return to the title screen and load in again. Error messages now say so.
- Live Sync: a scan with only a few items (fewer than 60% of what's stored) is merged in as a partial update instead of replacing the inventory and dropping everything else.
- Live Sync: automatic attempts that find nothing no longer pop an error; every attempt is listed under "Sync attempts this session" on Account & Live Sync.
- Hero header: Artifact picker. Choose the artifact (your class's and any-class ones first) and its level in steps of 3 (+0 to +30); its Atk / HP / Def are worked out and added to the hero's stats. The old bonus editor is now "EE / other bonuses".
- Fix: Fribbels files with an artifact counted its Atk / HP / Def twice. The artifact is now read into the picker and counted once.
- CP is labelled as E7 Forge's stat-based estimate (hover the ⓘ); it won't match the game's Combat Power, which counts more than stats. If the Live Sync data carries the game's CP, the hero header shows it.
- Account & Live Sync: "Show last sync sample" opens last-sync-sample.json (field names and a few heroes/items from the last sync) for troubleshooting.
- Gear & Upgrade ROI: the table now uses the full width. Clicking an item slides the Forecast out from the right (Esc or ✕ closes it); the Upgrade queue opens in the same drawer from the toolbar. The forecast type moved to the toolbar next to the tiers.
- Gear & Upgrade ROI: tier thresholds and forecast type are saved and come back the next time you open the app.
- Upgrade queue no longer shows "-0%" for Sell.
- Fix: gear the Live Sync decoder doesn't know yet (new level-88 pieces) came in with no level and a 0 main stat. The +15 main value is now worked out from the item's base roll, and Update item manually has Gear level and main stat fields (it opens by itself when either is missing). Values you enter are kept through later syncs and re-imports.
- Gear & Upgrade ROI: trash button at the start of each row deletes an item from E7 Forge (it also leaves the hero wearing it). It asks first, with "Don't ask again this session"; the item comes back on the next Live Sync or import if it's still in the game.
- Gear & Upgrade ROI: new "+15 tier" column with each item's Monte Carlo rating (S, A, B or Sell, plus that tier's chance for unfinished gear). It follows the tier thresholds and forecast type you set, matches the Forecast panel, and can be sorted.

0.1.5
- RTA Draft: each recommendation is scored for the exact pick you're on (your 1st to 5th, first or second pick), from how often top players take that hero there and how those drafts went.
- Top-player data now comes from a Champion+ export; exports are kept per rank filter and only compared with the same filter.
- Hero header shows the equipped artifact's effect and warns when it's locked to another class. Benchmark lists artifacts by name, with the effect on hover.

0.1.4
- RTA Draft: live draft assistant (pre-bans, picks in E7's 1-2-2-2-2-1 order, next-pick ranking with reasons, final ban advice).
- RTA scoring uses top-player data from E7 Analyzer exports (win rates, pick/ban, pairs, trios) and Champion+ pick-by-slot data; heroes top players don't play rank below those they do.
- Hero pool table shows top-player win rate, games and pick/ban rate.

0.1.3
- Counter Planner: Reset button clears the enemy defense.
- Hero list: element and class filters work for Live Sync heroes (they carry
  no element/class, so game data is used) and Earth matches.
- Gear Forecast: shows the likely tier at +15 with score now -> expected;
  hover explains the tiers. "Update item manually" edits enhance level (+0 to
  +15) and substats, re-forecasts as you type, and saves to the item.

0.1.2
- Stat Recommendations aim at the community top 1% (median of the best-geared
  1% of builds) with archetype priorities and the top 1%'s sets, and show Top
  1% / Your best / Now.
- Counter Planner: 4000+ arena points now map to the top 1–12% gear band.

0.1.1
- Memory Imprints: set Release or Concentration and grade per hero; Release
  auras show on team suggestions and apply when gearing a team; Fribbels
  imports keep their imprint.
- Sidebar tier badges removed; wording and capitalization made consistent
  (Thief, Earth, Spd, Live Sync, Account-Wide Optimizer).

0.1.0
- PvP and PvE sections replace Team Builder; Counter Planner moved to PvP ->
  Offense.
- Hero roster list replaces the hero dropdown; Heroes page merged into Hero
  Optimizer.
- Back / Home / Forward navigation.
- +enhance and gear level shown left of each item.
- Gear substats in columns, with filters; sortable tables.
- Benchmark mode is the Hero Optimizer default.
- Counter Planner, App Info page, app icon.
- Live Sync over Npcap with auto-off; startup cleanup of old sessions.

License
-------

GPL-3.0-or-later, see LICENSE. You can use, change and share E7 Forge; if you
share a modified version, its source has to be available under the same
license.

The bundled game data, icons and community data are not covered by the GPL and
keep their own terms. THIRD_PARTY_NOTICES.txt lists each one.
