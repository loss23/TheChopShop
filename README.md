# The Chop Shop

A site for producers who sample: a guide to clearing samples, a rights-holder finder, a shared library of sample chops, a flips board and a beat maker.

Runs on Firebase's free **Spark** plan:
- **GitHub Pages** serves the site, deploying the `public/` folder on every push to `main` (`.github/workflows/github-pages.yml`).
- **Cloud Firestore** stores the kits, the chop audio, flips and props.
- **Firebase Authentication** handles Google sign-in.

Chop audio is stored in Firestore (16-bit mono, 44.1 kHz, up to 5 s per pad), not in Cloud Storage, because Cloud Storage requires the paid Blaze plan.

```
public/
  index.html          home
  clear.html          how sample clearance works
  find.html           rights-holder finder + request email writer
  library.html        chopper + shared kit library
  flips.html          flips board
  beats.html          beat maker (16-step sequencer, synth drums + library chops)
  charts.html         charts: weekly + all-time leaderboards for kits and flips
  market.html         Beat market: outright sales (one buyer, full rights, final), previews, seller checkout links
  crate.html          Crate digging: 3D record crate with track info and clearance details
  crate-config.js     optional YouTube API key for inline playback on the dig page
  admin.html          admin-only moderation page
  profile.html        your profile (or anyone's via profile.html?u=<uid>)
  logo.svg, favicon.*  logo + favicons (svg, 32px png, .ico, apple-touch-icon, 512px icon)
  charts.html         charts: weekly + all-time leaderboards for kits and flips
  crate.html          Crate digging: 3D record crate with track info and clearance details
  crate-config.js     optional YouTube API key for inline playback on the dig page
  admin.html          admin-only moderation page
  profile.html        your profile (username, picture, manage uploads); profile.html?u=<uid> for others
  logo.svg            logo; favicon.svg / favicon-32.png / favicon.ico / apple-touch-icon.png / icon-512.png
  styles.css          all styling (shared by every page)
  firebase-config.js  your project's web config
  js/core.js          shared helpers
  js/fb.js            Firebase init, Google sign-in, nav button
  js/audio.js         audio + WAV/ZIP helpers, chop loading
  js/chopper.js       the sample chopper: free chops, pads, per-pad sound, MIDI, export
  js/socials.js       social links: platforms, parsing pasted links, profile buttons
  js/drumkits.js      synthesized drum kits for the beat maker
  js/starterkits.js   built-in royalty-free chop kits (public/kits)
  js/battles.js       beat battles, tournaments, leaderboard
  js/battlestats.js   battle results, brackets, leaderboard (pure functions)
  js/beatengine.js    pattern encoding + offline rendering (beat maker, embeds)
  js/keybpm.js        key and tempo detection
  js/embed.js         the embeddable player
  js/featured.js      featured picks
  js/simfeat.js       sound fingerprints + similarity (Find similar)
  js/similar.js       the Find similar page
  js/profiles.js      usernames, profile pictures, nav user chip, edit-profile dialog
  js/content.js       delete helpers (kits, flips, beats) with confirm dialog
  js/comments.js      comment threads on kits and beats
  js/market.js        Beat market page
  js/crate.js         Crate digging page
  js/analyze.js       in-browser tempo + key estimation
  js/rights.js        rights-holder directory + US public-domain cut-offs (shared)
  js/handoff.js       passes audio from Crate digging to the chopper
  js/votes.js         Props on kits (kitvotes) + week helpers
  js/charts.js        Chop charts page
  js/report.js        Report buttons + report dialog
  js/admin.js         admin page (reports, all content, users & admins)
  js/motion.js        scroll reveals, wordmark drop-in, letter waves
  js/vhs.js           VHS effects: on-screen display, tracking transitions, title glitch
  js/profiles.js      usernames, profile pictures, bylines, nav user chip
  js/content.js       shared delete actions (kits, flips, beats)
  js/comments.js      comment threads on kits and beats
  js/crate.js         Crate digging page
  js/analyze.js       in-browser tempo + key estimation
  js/rights.js        rights-holder directory + US public-domain cut-offs (shared)
  js/handoff.js       passes audio from Crate digging to the chopper
  js/votes.js         Props on kits (kitvotes) + week helpers
  js/charts.js        Chop charts page
  js/report.js        Report buttons + report dialog
  js/admin.js         admin page (reports, all content, users & admins)
  js/motion.js        scroll reveals, wordmark drop-in, letter waves
  js/vhs.js           VHS effects: on-screen display, tracking transitions, title glitch
  js/<page>.js        one script per page
firestore.rules       security rules (who can read/write what)
firebase.json         Hosting + Firestore config
.github/workflows/    auto-deploy on push to main, preview channels on PRs
```

## One-time Firebase setup (console)

1. **Firestore:** go to Build → Firestore Database → *Create database*. Pick a location near your users and start in **production mode**. The rules in this repo replace the default ones.
2. **Google sign-in:** go to Build → Authentication → *Get started* → Sign-in method, then enable **Google**.
3. **Authorized domains:** go to Authentication → Settings → Authorized domains. `localhost`, `thechopshop-29269.web.app` and `thechopshop-29269.firebaseapp.com` are already there. Add any custom domain you connect later.

## Deploy from your computer

```bash
npm install -g firebase-tools
firebase login
cd chop-shop
firebase deploy --only firestore   # security rules (redeploy whenever firestore.rules changes)
firebase deploy --only hosting     # site → https://thechopshop-29269.web.app
```

## Deploying

Every push to `main` deploys `public/` to GitHub Pages automatically. The Firebase Hosting workflows were removed because they failed without a service-account secret; to host on Firebase as well, run `firebase init hosting:github` and it will add them back.

> Whenever `firestore.rules` changes, republish it: run `firebase deploy --only firestore:rules`, or paste the file into Firebase console → Firestore → Rules → Publish.

## Profiles

- The first time someone signs in, they're asked to pick a unique **@username**. They can also set a display name and a profile picture: upload one, use their Google photo, or have none.
- Every kit, flip and beat shows the poster's picture and @username, linked to their profile page.
- Usernames are enforced as unique by the `usernames` collection in `firestore.rules`.
- Uploaded pictures are cropped to 160×160 and stored on the profile document, so Cloud Storage isn't needed.
- The site loads every profile once per visit, which is fine for a small community.

## Social links

Users add Instagram, TikTok, YouTube, X, SoundCloud, Spotify, Apple Music, Bandcamp, BeatStars, Twitch, Discord and a website from **Edit profile → Social links**. They can type a username or paste a profile link, and the link is reduced to the handle.

- **Where they show:** as buttons on the profile page and, in compact form, on the seller view of the Beat market.
- **Discord:** has no public profile URL, so its button copies the username instead.
- **Storage:** only the handle or ID per platform is stored (`users/{uid}.links`). The site builds the real URL itself, so a link labelled Instagram always goes to instagram.com.
- **Validation:** `firestore.rules` checks each platform's pattern (`okLinks`). Links open with `rel="noopener nofollow ugc me"`.
- **Not verified:** a static site can't confirm someone owns an account without a server-side OAuth flow per platform. The form says so.
- **Setup:** republish `firestore.rules` after updating, or saving a profile with links will be refused.

## Admins and moderation

**Make yourself the first admin** (you only do this once):
1. Sign in on the site.
2. Copy your **User UID** from Authentication → Users in the Firebase console. The Admin page also shows it to signed-in non-admins.
3. In Firestore, create a collection `admins` with a document whose **ID is your UID**.
   - Give it these fields: `by` (string) = your UID, and `at` (timestamp) = now.

After that, an **Admin** link appears in the menu bar. The Admin page has three tabs:
- **Reports:** open reports grouped by item, with how many reports it has, the reasons, reporters' notes and who uploaded it. Reported kits have playable pads so you can listen.
  - **Remove** deletes the item (and its audio) and closes its reports.
  - **Dismiss** closes the reports and keeps the item.
  - **Ban uploader** bans the person who posted it.
- **All content:** every kit, flip and beat, searchable by title, sample or @username, with Delete.
- **Users & admins:** everyone who has a profile or has posted.
  - **Ban** can also delete everything they've posted and reset their profile.
  - **Unban**, **Reset profile**, and **Make admin** / **Remove admin** do what they say.

**Reporting:** signed-in users get a ⚑ Report button on other people's kits, flips, beats and profiles. Each person can report a given item once. Only admins can read reports.

**Bans** are enforced by `firestore.rules`. A banned account can still sign in and delete its own posts, but can't post kits, flips, beats, props, reports or profile changes.

## Preview locally

```bash
firebase serve --only hosting   # http://localhost:5000
```

Google sign-in works on `localhost`. Opening `index.html` directly from disk won't work, because ES modules need a server.

## Notes

- `firebase-config.js` holds public identifiers, not secrets. `firestore.rules` decides who can read and write. If you want, you can also restrict the API key to your domains in Google Cloud Console → APIs & Services → Credentials.
- Free-tier quotas cover a small community comfortably. Each pad played for the first time is one document read. Check usage in the Firebase console.
- To store longer or full-quality chops later, switch the project to the Blaze plan and move chop audio to Cloud Storage.

## Profiles

- **First sign-in:** people are asked to pick a unique **@username**. They can also upload a profile picture (cropped to 160 px and stored in Firestore) or use their Google photo.
- **Where usernames show:** every kit, flip, beat and community note shows the poster's avatar and @username, and links to their profile page.
- **Editing:** anyone can change their username, picture and display name later from their profile page.
- **How uniqueness works:** usernames are claimed in the `usernames` collection, and the rules allow only one owner per name.

## VHS effects

The PLAY ▶ button in each page header turns the tape effects (scanlines, grain, glitches, page transitions) off or on, and the choice is remembered. The switch also turns off the animations (scroll reveals, wordmark drop-in, ticker, the deck's demo playhead). Visitors whose system asks for reduced motion don't get the moving effects.

## Chop charts

Signed-in producers can give each kit one **▲ Props**, but not to their own kits. Props are stored in the `kitvotes` collection.

The **Charts** page (`charts.html`) ranks kits by props given during the week. Weeks run from Monday 00:00 to Monday 00:00 UTC, so a new chart starts every Monday and older kits can climb back up.
- **This week's #1** is shown as **Chop of the week**.
- **Movement:** each kit shows a change from last week: ▲ up, ▼ down, – no change, or NEW.
- **Top producers:** a sidebar totals the props on each producer's kits for the week.
- **Past weeks:** ◀ Prev and Next ▶ step through earlier weeks.
- **All time:** shows the overall ranking.

The Library can also sort kits by **Top this week** or **Top all time**.

## Chopping

Drop a file into the Library. The chopper decodes it in the browser, analyses it, detects the tempo and auto-chops it.

**Auto-chop** has four modes:
- **Transients:** cuts at drum hits and note attacks, with a sensitivity setting and a maximum number of slices.
- **Beat grid:** cuts every bar, beat, 1/8 or 1/16 note at the detected or typed BPM, optionally starting on the first hit.
- **Equal:** splits the file into equal lengths.
- **Silence:** splits wherever the sound drops below a set level.

**Smart ✦ auto-chop** chops on one specific sound:
- **Kicks, snares/claps or hi-hats/cymbals:** it splits the audio into six frequency bands and checks where each hit's new energy lands. That tells a kick's low end from a snare's body-plus-noise and a hat's sizzle, even when they hit at the same time. The menu shows how many of each it found.
- **Sounds like a pad I pick:** drag across one example of any sound (a vocal stab, a chord, a horn hit), then press "Find more like this" in the pad editor. Every hit with the same sound fingerprint gets chopped, with a "How close a match" slider. Tails of a sound that's still ringing are ignored.
- **Lock to the beat:** keep only hits on beats, 1/8 or 1/16 notes, or downbeats, at the detected BPM.
- **Use every one, 2nd or 4th**, starting **from the cursor** or taking **the strongest**.
- **Each chop runs** until the next one, until the next hit of any kind (clean one-shots), until it fades out, 1 beat, or 1 bar.
- Triangles under the waveform show every hit it found. Solid ones were used.

Auto-chop is just a starting point. Each pad is a free chop with its own start and end, so chops can overlap or leave gaps, like on an MPC.

**Making chops:**
- **Drag across** the waveform to make a chop from exactly that region. Double-click drops a chop that runs to the next hit.
- **Chop as you listen:** Space plays from the cursor. Each tap of Enter, ✂ Chop here, or an empty pad starts a new pad at that spot and ends the previous one.
- **Handles:** drag the selected chop's start or end handle to trim it. You hear the spot while you drag. Shift-drag inside a chop slides the whole thing.
- **Snap:** to hits, to the beat grid (1 bar down to 1/16), to zero crossings only, or off. With "Link touching edges" on, moving an edge also moves the neighbour that touches it.
- **Pad tools:** Duplicate, Split at hit, Delete, Sort pads by time, Clear all, and undo/redo for every edit (Ctrl+Z / Ctrl+Shift+Z).

**Per-pad sound:** One-shot, Hold (plays while held) or Loop. Reverse, choke group (pads in it cut each other off), pitch ±24 semitones, gain, attack, release, low cut and high cut. Sliders change a sounding pad live; double-click a slider to reset it. "Copy these settings to every pad" applies one pad's sound to the whole kit.

**Playing:** pads are polyphonic, or switch on Mono so each pad cuts off the last, SP-1200 style. A progress bar runs across each sounding pad and every voice gets its own playhead. Keys Z X C V / A S D F / Q W E R / 1 2 3 4 lay out the pads like an MPC, with pad 1 at bottom-left. "Connect MIDI" plays pads 1–16 from notes C1–D#2 with velocity (Chrome/Edge). Other keys: ←/→ select, Shift+←/→ move the start, Alt+←/→ move the end, + / − / 0 zoom, Esc stops.

**Export:** every pad marked "In the kit" is rendered with its pitch, filters, envelope and reverse baked in. Download them as a .zip of WAVs or save the kit to the library (same format as before, so the beat maker and older kits keep working). Optional trim and normalize are on by default, and each chop is still capped at 5 s.

## Find similar sounds (similar.html)

Upload a sample and get the closest-sounding chops, from the shared library or from a folder of your own sounds. All analysis runs in the browser, and uploads never leave the computer.

- **Fingerprint** (`js/simfeat.js`, 60 numbers per sound):
  - tone: 20 mel bands, loudness removed, plus brightness
  - texture: how much each band moves
  - harmony: 12-note chroma, plus how pitched the sound is
  - envelope: length, attack and decay
  - groove: hits per second
- **Labels:** each sound gets a type (One-shot, Loop or Phrase), a character (Bright, Warm or Dark) and a key (chords) or note (single pitched hits).
- **Match on:** Overall sound, Tone & character, Notes & key, or Groove. "Any key" matches chords and melodies transposed. Harmony only counts as much as both sounds actually have pitch, so drums aren't judged on notes.
- **Match one hit:** a longer sample is split into its hits, so you can match just the kick or one chord instead of the whole loop.
- **Each result:** shows why it matched (e.g. "Same tone · Same punch & length, but different notes"). From a result you can play it, open its kit, make a beat with it, download the WAV, or press **More like this** to search again from that sound. For your own files, **Chop it** sends the file to the chopper.
- **Library fingerprints:** kits saved from now on store a fingerprint with each chop (`chops[].f`, about 6 KB per kit; the rules already allow it). Older chops are fingerprinted from their audio the first time someone searches, up to 240 per search, then cached in that browser's IndexedDB.
- **From the chopper:** "Find similar ↗" in the pad editor sends the current pad, with its sound settings, to this page in a new tab.

## Weekly challenge (challenge.html)

Every Monday (00:00 UTC) everyone gets the same record, picked at random from [Discogs](https://www.discogs.com):
- **How it's picked:** a sequence of release IDs, seeded by the week's date, is tried in order. The first one that fits wins, so every visitor lands on the same record. It has to be a sample-friendly release from 1950–1995 with a YouTube video:
  - soul/funk, jazz, Latin, reggae, blues, world or soundtrack,
  - or rock/pop with a groovy style such as psychedelic, soft rock, easy listening, library or bossa nova.
- **Storage:** the first signed-in visitor stores the pick at `challenges/dg_<week>`, so it can't drift. No Discogs token is needed; a saved one from Crate digging just raises the rate limit.
- **Chopping:** Discogs has no audio, so people chop the record right on the page with the YouTube cue pads, and the audio stays on YouTube.
- **Links:** Discogs, Find the record (marketplace), and Who owns it? (clearance lookup).
- **Clearance:** these are commercial records. Challenge entries are marked "Not cleared — practice only", and the page reminds entrants to clear the sample before releasing.
- **Older weeks:** before December 2026 the challenge used public-domain 78s from the Internet Archive (`challenges/<week>`). They still show under Past weeks.

## Beat battles (battles.html)

- **Battle types:**
  - Open battles: anyone enters.
  - 1 vs 1 callouts: the host names a producer by @username, they get a notification and must accept before the entry deadline.
- **Host settings:** entry period (1 day to 2 weeks), voting period (1 day to 1 week), an optional battle kit from the library ("Make a beat with the kit"), an optional sample link, and blind voting (names hidden and order shuffled until voting ends).
- **Entries:** the best 60 seconds of an uploaded beat, volume-matched to about −14 dB RMS. They're stored like market previews: 22 kHz mono PCM across `battleaudio/{battle}_{uid}-{n}`, plus `battleentries/{battle}_{uid}`. Entries stay hidden until voting starts, and you can replace yours until entries close.
- **Votes:** `battlevotes/{battle}_{uid}`, so one per person per battle, changeable during voting. You can't vote for yourself. Most votes wins, and ties share the win.
- **Rules:** `firestore.rules` enforces the deadlines, who may enter, one entry and one vote each, and no self-votes. Hosts and admins can delete battles; entries and battles can be reported.

## Beat maker drum kits

17 built-in kits, all synthesized in the browser with Web Audio oscillators, noise, filters and a saturation stage (`js/drumkits.js`). There are no sample files to download or license, and WAV, stem and MIDI exports work offline.

| Kit | Sounds |
|---|---|
| Chop Shop classic | kick, snare, clap, hats |
| 808 | boom kick, snare, clap, metallic hats, rimshot, tom, cowbell |
| 909 House | punchy kick, snare, clap, hats, ride, crash, tom |
| Dusty boom bap | saturated and filtered: kick, snare, rim, hats, shaker, tambourine |
| Lo-fi tape | kick, snare, finger snap, hats, shaker, rim |
| Trap | 808 sub, kick, crisp snare, clap, tight hats, rim, pluck perc |
| Latin percussion | surdo, timbale, clap, shaker, cabasa, congas, bongo, clave, cowbell |
| Electro | kick, zap snare, clap, hats, zap, blip, synth tom |
| Afro | kick, snare, clap, shekere, open hat, talking drum, log drum, bell |
| UK Drill | 808 and 808 slide, kick, sharp snare, tight hats, rim, glock perc |
| Jersey Club | kick, clap, snare, hats, bed squeak, air horn, snap |
| Amapiano | kick, log drum, clap, shaker, hats, woodblock, conga |
| Phonk | distorted kick, 808, snare, clap, hats, cowbells high and low |
| Jungle / DnB | kick, ringing snare, ghost snare, hats, ride, crash, reese bass |
| Dub Reggae | kick, rimshot, echo snare, cross-stick, hats, organ bubble, dub siren |
| Chiptune | 8-bit kick, noise snare, hats, arp, bass, blip, coin |
| Brush Jazz | feathered kick, brush swish and tap, cross-stick, ride, ride bell, foot hat, floor tom |

- **Shared row IDs:** kits share row ids, so switching kits keeps your pattern on the sounds they have in common.
- **Presets:** 20 presets; the genre ones (UK drill, Jersey club, Amapiano, Phonk, Jungle, One drop, Chiptune, Jazz swing and more) switch to their matching kit.
- **Saving:** saved beats store the kit (`drums`).
- **Limiter:** the master output runs through a gentle limiter, live and in WAV export (stems aren't limited).

## Chop Shop starter kits (sample chop kits)

Ten royalty-free chop kits ship with the site in `public/kits/` (FLAC: lossless with no encoder delay, so chops land on the step). Each kit has 8 chops in one key.

| Kit | Key | Chops |
|---|---|---|
| Dusty Rhodes | C minor | electric piano chords, a stab and a run, with tape and vinyl |
| Soul Strings | A minor | string swells, stabs and a high line |
| Horn Section | F major | brass stabs, a riff, a fall-off and a swell |
| Vocal Chops | D minor | "ah", "oh", "ooh" vocal chops and a choir stack, no words |
| Lo-fi Piano | Eb major | jazzy chords through warped tape, with crackle |
| Clean Guitar | E minor | strums, a lick, a muted chank, a harmonic |
| Bass & Synth | C minor | 808 notes, synth bass, a lead stab, a dark pad |
| FX & Textures | any key | riser, downlifter, reverse cymbal, impact, tape stop, crackle, static, scratch |
| Gospel Organ | G major | drawbar chords, a stab, a gliss, a swell |
| Orchestra Hits | C minor | orchestra hits, timpani, pizzicato, harp, choir, brass swell |

- **Origin:** every sound is synthesized from scratch (FM electric piano, additive strings, brass, organ and piano, formant vocals, Karplus–Strong guitar and harp), so the kits are original and free to use in released music.
- **Where they show up:**
  - the library page (audition, .zip download with a licence file)
  - the beat maker's chop-kit menu, where row names are the chop names
  - battle kits
  - Find similar results
- **Shared code:** `js/starterkits.js`. Kit ids start with `cs-`.
- **Regenerate:** run `python3 tools/chopkits.py` (needs numpy, scipy and ffmpeg), then `python3 tools/kitprints.py` (Playwright) to store the Find similar fingerprints in `kits.json`.

## Key & BPM finder (keybpm.html)

- **Tempo:** a spectral-flux onset envelope with autocorrelation, scored on the beat, half-beat, 2-beat and bar lags with a broad tempo prior. Half-time and double-time readings are offered as one-click alternatives, with a confidence score.
- **Key:** a 12-note chroma profile matched against Krumhansl–Schmuckler and Temperley key profiles, with a bass-note tie-break between a minor key and its relative major. Shows Camelot codes, compatible keys and confidence; drums-only audio scores low confidence.
- **Checking tools:** play with a click track, a key drone, tap tempo, and a chroma chart.
- **Batch mode:** a whole folder at once, with a sortable table and CSV export.
- **Chopper:** the same module (`js/keybpm.js`) fills in the key field automatically.

## Embeddable players (embed.html)

- **What can be embedded:** battle entries, market previews, saved beats (rendered from the pattern by `js/beatengine.js`), library kits and starter kits (as pads).
- **Embed buttons:** they appear throughout the site (`js/embedcode.js`) and give copyable iframe code, a link and a preview.
- **Read quota:** audio loads only when someone presses play. Blind-vote entries keep the producer's name hidden.

## Beat maker: patterns, song mode, pitch, remixes

- **Patterns:** 4 patterns (A–D), with copy and per-pattern presets.
- **Song mode:** chains patterns into a song of up to 32 bars (click a slot to change it, right-click to remove it). Export WAV, stems and MIDI play the song.
- **Pitched chops:** right-click or long-press a chop step (or use ↑/↓) to pitch it −12 to +12 semitones.
- **Storage format:** each row is saved as 64 characters (`0` off, `1` on, `a`–`y` = pitch). Old 16-character beats load as pattern A.
- **MIDI:** drums on channel 10; each chop row gets its own channel, with C4 as the original pitch.
- **From the chopper:** "Send to beat maker" loads the current pads as chop rows in a new tab.
- **Remix:** loads someone else's beat as a remix. Saving stores `remixOf`/`remixBy`/`remixName`, credits and links the original, and notifies its maker.

## Featured picks

Admins see "★ Feature" on flips, beats, finished battle entries, kits and listings (`js/featured.js`, `featured/` collection, admin-only writes). The home page shows the latest 6, with live embed players where possible, and creators get a notification.

## Market sample packs

- **Choosing a type:** sellers pick "A beat" or "A sample pack or kit".
- **How packs differ:** packs are non-exclusive (any number of buyers, royalty-free use), with a sound count, format, and an optional free demo kit chosen from the seller's own library kits (enforced in the rules).
- **Browsing:** the market filters by Beats / Sample packs / All. A pack is closed rather than marked sold.

## Tournaments and leaderboard (battles page)

- **Brackets:** 4, 8 or 16 producers, with a sign-up period, then rounds with their own posting and voting windows (`tournaments`, `tsignups`, `tentries` + `taudio`, `tvotes`). The rules enforce every window from the tournament's timings.
- **Seeding:** the first sign-ups fill the bracket, seeded by a fixed shuffle. Small fields get byes and skip the early rounds.
- **Matches:** most votes advances, a tie goes to the earlier entry, and a no-show forfeits. Results are computed from the data (`js/battlestats.js`), so they can't be faked.
- **Leaderboard:** per season (calendar quarter) and all time. Points: battle win 3, entry 1, tournament match win 2, title 10.
- **Profiles:** show battle wins and tournament titles, computed from recent entries and cached for 10 minutes.

## Comments

Kits and beats have comment threads (up to 500 characters each) on the Library, Beat maker, Charts and profile pages. Authors, the kit's or beat's owner, and admins can delete comments.

## Updating the site (cache busting)

Every script and stylesheet link ends in `?v=<version>`, for example `js/fb.js?v=20261130k`. That makes browsers fetch matching files after an update instead of mixing old and new ones. When you change any JS or CSS file, bump the version everywhere at once:

```bash
cd public
OLD=20261130k; NEW=20261201a
grep -rl "?v=$OLD" . | xargs sed -i "s/?v=$OLD/?v=$NEW/g"     # macOS: sed -i '' ...
```

## Charts: kits and flips

The Charts page has two boards: **Kits** and **Flips**. Each has a weekly chart (from Monday 00:00 UTC), movement arrows, a top producers list and an all-time ranking. Link to `charts.html#flips` to open the Flips board directly.

Props on flips now record when they were given. Props given before this update only count towards the all-time ranking.

## Crate digging

`crate.html` lets you thumb through a 3D crate of records. While a dig loads, the sleeves riffle forward. You flip through with the scroll wheel, dragging, the arrow keys or the buttons, and click the front record to pull it out.

**Crates:**
- **Records:** random releases from **Discogs**, filtered by genre or style, decade, region, format and keyword.
  - Discogs only allows search for signed-in users, so filtered digging needs a free **personal token** (discogs.com/settings/developers → Generate new token). Each user pastes theirs into the "Discogs token" box on the page. It's checked with Discogs, then kept in that browser's local storage only.
  - Without a token the crate does a **lucky dig**: 8 completely random Discogs releases, with the filters greyed out.
  - Optional: put a site-wide token in `public/crate-config.js` (`discogsToken`). Anyone can read it there, and every visitor's searches count against its 60-requests-a-minute limit, so per-user tokens are better.
- **Public-domain 78s:** recordings old enough to be public domain in the US, from the **Internet Archive's Great 78 Project**. The cut-off moves forward automatically every January 1.
- **Chop Shop kits:** the community's kits.
- **My crate:** records you've saved. These are stored in the `digs` collection and are private to you.

**Cleared samples only:** this toggle hides commercial records and shows only public-domain 78s and kits marked original, royalty-free or cleared.

**Per record:**
- **Details:** year, country, format, label and catalogue number, styles, listen links (YouTube, WhoSampled, Spotify), the release's **YouTube videos** from Discogs (play inline), copies for sale on the Discogs marketplace with the lowest price, and have/want counts.
- **Tracklist:** each track has a ▶ button that plays a **30-second Deezer preview**. **Tempo and key** are estimated from that preview in the browser, falling back to Deezer's tempo figure.
- **Artist:** the Discogs profile, members and links, or a short **Wikipedia** summary when Discogs has no profile.
- **Clearance:**
  - a public-domain check by year;
  - the likely current owner of the label's catalog, matched against the Find owners directory;
  - the release's **℗ and © lines, publishers and licensors** from Discogs credits, matched against the directory to suggest the current owner;
  - credited songwriters from Discogs;
  - one click to Find owners, Songview or The MLC.
- **Public-domain 78s:** these play on the page. **Find tempo & key** analyses the actual audio, and **Chop it** sends the record straight into the Library chopper. If the Internet Archive doesn't let the page read a file, use Download MP3 instead.

**Optional:** put a YouTube Data API key in `public/crate-config.js` to play the top YouTube result for a record inline. Restrict the key to your domain. The free quota allows about 100 searches a day.

The dig page talks directly to public APIs (Discogs, Internet Archive, Deezer and Wikipedia). Requests to Discogs go one at a time, spaced to stay inside its limits (60 a minute with a token, 25 without). Records saved to My crate before the switch to Discogs still open, with basic details.

## Beat market

`market.html` lets producers sell beats outright. **There are no leases:** every sale gives one buyer full, exclusive rights, and all sales are final.

**For sellers:**
- Upload a beat. The market keeps a **30-second preview** (mono, 22 kHz), and you choose where it starts. Tempo and key are detected automatically.
- Fill in the title, genre, tags and a description, and say whether the beat uses samples: fully original, royalty-free samples, or cleared samples.
- Set **one price** and **one checkout link**, plus an optional "what the buyer gets" note (for example untagged WAV, stems, project file).
- Before listing, sellers confirm they own the rights, the beat has no uncleared samples, and that they're selling full exclusive rights to one buyer with the sale final.
- Checkout links must come from a known payment host: Stripe, PayPal, Gumroad, BeatStars, Airbit, Payhip, Ko-fi, Buy Me a Coffee, Lemon Squeezy or Bandcamp. Both the page and `firestore.rules` enforce this.
- After a sale, the seller presses **Mark sold**. That is permanent: a sold beat can't be relisted (enforced in `firestore.rules`). Sellers can still delete their listings. "My beats for sale" on a profile opens `market.html?seller=<uid>`.

**For buyers:**
- Search and filter by genre and maximum price, sort by date or price, and play previews with a bottom player bar.
- **Buy ↗** opens the seller's own checkout in a new tab. **Details** shows the description and what's included.
- **The Chop Shop never handles money or card details.** Delivery of the files is between buyer and seller.

**Moderation:**
- Listings have comments and a **⚑ Report** button, with a new "Scam, fake checkout or not delivered" reason.
- Admins see reported listings, including their checkout links, in the Admin page's Reports and All content tabs.
- Banning a user with "delete everything" also removes their listings.

**Data:** listings (with `price`, `url` and `includes` fields) are stored in the `listings` collection, and preview audio in `listingaudio` (split into parts of up to about 530 KB each).
Older listings that stored a `licenses` array still display, using the first tier's price and link.

**Taking payments on-site instead:** this needs a server, such as Firebase Cloud Functions on the Blaze plan with Stripe Connect. The current design keeps the site on free hosting.



## Community and tools (December 2026)

All of these use Firestore only (no paid services). Republish `firestore.rules` to turn them on.

- **Weekly flip challenge** (`challenge.html`): every Monday (UTC) the same public-domain 78 is picked for everyone from the Internet Archive's Great 78 Project; the first signed-in visitor stores the pick in `challenges/<YYYY-MM-DD>`. Entries are flips with a `challenge` field; flip props are the votes. Past weeks show their winner. Admins can delete a week's doc to re-pick.
- **Clearance tracker** (`tracker.html`, private): requests with master owner, publishers, status, follow-up date, the request email and notes, in `clearances`. Due follow-ups appear in the notification bell. "Save to clearance tracker" on Find owners pre-fills a request. **Split sheets**: per-request or blank, shares must total 100%, printed or saved as PDF from the browser.
- **Search**: the magnifier in the top bar, Ctrl+K or `/`. Searches pages, producers, kits, flips, beats, beats for sale and Sample ID requests.
- **Saved crates** (`saved.html`): ☆ Save on kits, flips, beats and listings, sorted into named crates (`saves`). Records saved while crate digging show there too.
- **Notifications**: the bell shows comments, props, follows, Sample ID answers, messages and report outcomes (`notifs`, readable only by the recipient), plus due clearance follow-ups.
- **Follows and feed** (`feed.html`): + Follow on profiles (`follows`); the feed lists new kits, flips and beats for sale from people you follow. Profiles show follower and following counts.
- **Sample ID** (`sampleid.html`): post a link + timestamp or a 20-second clip (`idrequests`, `idaudio`); others answer (`idanswers`); the asker marks the right one, and the answerer's profile counts "IDs solved".
- **Beat maker exports**: **Stems** (each row as a WAV in a .zip) and **MIDI** (drums on channel 10 with General MIDI notes; chops on channel 1 from C1, matching the Chop Shop Crate plugin's pads).
- **Getting started** checklist on the home page (stored in the browser), and the site is an **installable app** with offline fallback (`manifest.webmanifest`, `sw.js`, network-first so updates are never stuck in cache).
- **Market**: **Message seller** opens a private conversation (`msgs`, `inbox.html`); admins can mark **verified sellers** (`verified`, ✓ badge next to their name everywhere); sellers see **views and buy clicks** on their own listings (`listingstats`).

### Chopping records on YouTube (Crate digging)

Discogs records get a **Chop it on YouTube** section: pick one of the release's videos or paste any YouTube link, and it loads in YouTube's official embedded player with 16 **cue pads**. Tap an empty pad (or press 1–8, Q–I) while it plays to drop a cue; tap it again to jump there. Shift+tap moves a cue, right-click clears it. It also has playback speed, play-while-held and loop-the-chop modes, tap tempo, "spread 16 cues", copy timestamps and "Add to clearance tracker" (pre-fills a request with the portions you used). Cues are remembered per video in the browser.

The audio is **never downloaded or recorded**: YouTube's terms don't allow extracting audio, and ripped commercial audio can't go in the library anyway. So these chops are for finding and practising; to make a kit, record or license the part yourself, or use the public-domain 78s, which load straight into the chopper. Some uploaders turn off embedding, and those videos show an "Open on YouTube" link instead.

### Visualizer (`visualizer.html`)

Drop in a beat and it animates in one of eight retro styles (Sunset, Tape deck, Vinyl, Scope, Hi-fi EQ, Horizon, Lava lamp, Ripples), in square, vertical (9:16) or wide formats, with Paper or Night colours, a title, artist name and optional cover. Effects stack on any style: Tape (scanlines, grain, tracking glitches), Bass punch (zooms on each kick, using a simple kick detector), Colour split and Light leak + vignette. Heavier effects need a decent graphics card for smooth 30 fps recording at full size. **Record video** captures from the playhead in real time (15, 30 or 60 seconds, or the whole track) using the browser's MediaRecorder. It prefers H.264 + AAC .mp4 and falls back to H.264 + Opus .mp4 or .webm, depending on the browser. Nothing is uploaded.
