# The Chop Shop

A site for producers who sample: a guide to clearing samples, a rights-holder finder, a shared library of sample chops, a flips board and a beat maker.

Runs on Firebase's free **Spark** plan:
- **Firebase Hosting** serves the site, which deploys automatically from GitHub.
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
  styles.css          all styling (shared by every page)
  firebase-config.js  your project's web config
  js/core.js          shared helpers
  js/fb.js            Firebase init, Google sign-in, nav button
  js/audio.js         audio + WAV/ZIP helpers, chop loading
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

## Auto-deploy from GitHub

1. Create an empty GitHub repo and push this folder:
   ```bash
   git init && git add . && git commit -m "The Chop Shop"
   git branch -M main
   git remote add origin https://github.com/<you>/chop-shop.git
   git push -u origin main
   ```
2. Connect the repo to Firebase:
   ```bash
   firebase init hosting:github
   ```
   - Enter `<you>/chop-shop` when it asks for the repo.
   - This creates the GitHub secret `FIREBASE_SERVICE_ACCOUNT_THECHOPSHOP_29269`, which the workflows here already use.
   - If it asks to overwrite the workflow files, either answer works.
   - If it asks for a build script, leave it empty: there's no build step.
3. From then on:
   - every push to `main` deploys the live site;
   - every pull request gets a temporary preview URL.

> The workflows only deploy Hosting. Run `firebase deploy --only firestore` yourself whenever you change `firestore.rules`.

## Make yourself a moderator

Moderators can delete anyone's kits and flips.

1. Sign in on the site once.
2. Copy your **User UID** from Authentication → Users.
3. In Firestore, create a collection `admins` with a document whose **ID is your UID**. It can have any field, e.g. `role: "owner"`.

## Preview locally

```bash
firebase serve --only hosting   # http://localhost:5000
```

Google sign-in works on `localhost`. Opening `index.html` directly from disk won't work, because ES modules need a server.

## Notes

- `firebase-config.js` holds public identifiers, not secrets. `firestore.rules` decides who can read and write. If you want, you can also restrict the API key to your domains in Google Cloud Console → APIs & Services → Credentials.
- Free-tier quotas cover a small community comfortably. Each pad played for the first time is one document read. Check usage in the Firebase console.
- To store longer or full-quality chops later, switch the project to the Blaze plan and move chop audio to Cloud Storage.
