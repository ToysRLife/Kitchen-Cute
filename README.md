# Kitchen-Cute — Grocery price compare

> A static grocery list and price comparison page for Indian grocery sites. Sign in with Google and your list is saved in your own account in Kitchen-Cute's Firebase database (only you can read it). Claude does the legwork: it checks each site's prices and fills each site's cart. You pick where to buy, and you check out yourself.

Open it at **https://toysrlife.github.io/Kitchen-Cute/**. Visitors who don't sign in can try sample data, which is never saved.

## Highlights

- **One list**: item name (brand and pack size when they matter) and how many packs. Paste a whole list at once.
- **Your sites**: BigBasket, DMart Ready, Amazon (Fresh), Flipkart (Grocery / Minutes) and JioMart are on by default. Milkbasket (now part of JioMart), Blinkit, Zepto and Swiggy Instamart can be switched on, and you can add any other site.
- **Pincode-aware**: prices, stock and delivery are checked for your delivery pincode.
- **Compare & pick**: every item starts on its best price (per kg or per litre when the packs are comparable). See what the whole list would cost on each single site, and move everything to one site in one tap to save on delivery fees.
- **Carts**: after you submit, Claude adds each pick to its site's cart in the right quantity. The Carts tab shows what went in, what didn't, and links to each cart.
- **Never pays**: Kitchen-Cute and Claude never check out or pay.

## Quick Start

### Option A — Use it
Open **https://toysrlife.github.io/Kitchen-Cute/** and click **Try with sample data** (nothing is saved), or **Sign in with Google** to keep your own list.

### Option B — Run it locally
1. Clone or download this repo and do the one-time Firebase setup below
2. Serve the folder over http (Google sign-in doesn't work from `file://`):
   `python -m http.server 8000` then open **http://localhost:8000**
3. Sign in with Google

### Option C — Your own copy
1. Fork this repo, create your own Firebase project (below) and put its config in `js/firebase-config.js`
2. Enable GitHub Pages (Settings → Pages → Source: `Deploy from a branch` → `main` / root)
3. Add `<your-username>.github.io` to Firebase → Authentication → Settings → Authorized domains

## Firebase Setup (one time)

Until `js/firebase-config.js` has a config, the page offers only **Try with sample data**.

1. **Create the project**: [Firebase console](https://console.firebase.google.com) → *Add project* (e.g. "kitchen-cute"). Google Analytics isn't needed.
2. **Turn on Google sign-in**: *Build → Authentication → Get started → Sign-in method → Google → Enable*, pick a support email, save.
3. **Allow your web addresses**: *Authentication → Settings → Authorized domains*. `localhost` is there already; add `toysrlife.github.io` (or your own GitHub Pages domain).
4. **Create the database**: *Build → Firestore Database → Create database*, start in **production mode**, location `asia-south1` (Mumbai).
5. **Publish the rules**: *Firestore → Rules*, replace everything with the contents of [`firestore.rules`](firestore.rules), click *Publish*. (Or with the Firebase CLI: `firebase deploy --only firestore:rules`.) Each person can then read and write only their own data.
6. **Register the web app**: *Project settings (gear) → General → Your apps → Web (`</>`)*, give it a name (no Hosting needed), then copy the `firebaseConfig` values into [`js/firebase-config.js`](js/firebase-config.js). These values are not secrets and are safe to commit.

Documents are created automatically under `users/{your uid}/data/` the first time you save something.

## How It Works

1. **Sites & pincode**: set your 6-digit delivery pincode and switch on the sites you use.
2. **List**: add your items and press **Check prices**. The page shows a message for Claude with your list in it: **Copy for Claude** and send it to Claude.
3. **Claude checks prices** on each site in the Claude desktop app's built-in browser. It then saves them straight into Kitchen-Cute (when the page is open and signed in in that browser), or replies with the results, which you paste into **Paste Claude's results**.
4. **Compare & pick**: change any pick, then **Submit final list**.
5. **Carts**: **Copy for Claude** again. Claude adds each pick to its site's cart (it never checks out), and the Carts tab shows the result.

Sign in to each shopping site once in the Claude desktop app's built-in browser so Claude can fill your carts. If a site asks for an OTP, Claude pauses for you.

## For Claude

Kitchen-Cute keeps five documents per person in Firestore (`users/{uid}/data/{name}`):

| Document | Written by | Shape |
|---|---|---|
| `settings` | page | `{pincode, sites:[{id,name,url,cartUrl,on,note,custom}]}` |
| `list` | page | `{items:[{id,name,qty,pick}], requestedAt, updatedAt}`, `pick` = site id, `"skip"`, or `null` (best price) |
| `prices` | Claude | `{checkedAt, pincode, forRequest, results:{<itemId>:{<siteId>:{product,size,price,mrp,unitPrice,unitLabel,url,stock,note}}}, siteNotes:{<siteId>:text}}` |
| `orders` | page | `{submittedAt, pincode, picks:[{itemId,item,qty,siteId,site,product,size,price,url}]}` |
| `carts` | Claude | `{updatedAt, forSubmittedAt, lines:{<itemId>:{status,note}}, siteNotes:{<siteId>:text}}`, `status` = `added` \| `failed` \| `skipped` |

- `price` is rupees for **one pack**. `unitPrice` + `unitLabel` (e.g. `49.8` / `"kg"`) make different pack sizes comparable when every site uses the same label.
- When a site doesn't have an item, write `{"stock": false, "note": "not found"}` for it, so the page shows it as checked.
- Each save replaces the previous one, so a price check includes every item on the list.
- `forRequest` must equal `list.requestedAt`, and `forSubmittedAt` must equal `orders.submittedAt`, or the page treats the results as out of date.

With the page open and signed in (or on sample data), it offers `window.KitchenCute`:

```js
KitchenCute.status()               // {mode: "cloud"|"demo"|"gate", email, ready, page}
KitchenCute.read()                 // {settings, list, prices, orders, carts}
await KitchenCute.savePrices(obj)  // the prices shape above; missing checkedAt/forRequest are filled in
await KitchenCute.saveCarts(obj)   // the carts shape above; missing updatedAt/forSubmittedAt are filled in
```

**Price check**: read `settings` and `list`; on each site that is `on`, set the delivery location to `pincode`, search each item, choose the closest match (brand and pack size in the item name win), and save `prices`.
**Carts**: read `orders`; on each site add each pick's product with its `qty` to the cart. Never check out or pay. Save `carts`.

## Project Layout

```
Kitchen-Cute/
├── index.html              Entry point, single page
├── css/styles.css          Styles, light + dark (follows the system setting)
├── js/
│   ├── sample-data.js      Default sites + sample list and prices ("Try with sample data")
│   ├── firebase-config.js  Your Firebase web config (not a secret)
│   ├── cloud.js            Google sign-in, Firestore, and the in-page sample store
│   └── app.js              The app, plus window.KitchenCute for Claude
├── firestore.rules         Each person reads and writes only their own data
├── firebase.json           For `firebase deploy --only firestore:rules`
└── README.md
```

## Privacy

- Your list, picks and cart status are stored in Firestore under your Google account. The rules in `firestore.rules` let each signed-in person read and write only their own data. Whoever owns the Firebase project can see the data in the Firebase console.
- Firestore's offline cache is off, so your list is not copied into the browser. The sign-in is remembered on the device (so Claude can use the page in the Claude desktop app's browser) until you sign out.
- Network calls: Firebase (Google sign-in and Firestore) and Google Fonts. Kitchen-Cute itself never contacts the shopping sites; Claude does, in your browser.

## Tech Stack

- Vanilla HTML / CSS / JS — no build step, no framework
- [Firebase](https://firebase.google.com/) Authentication + Firestore, loaded from Google's CDN
- Hosted on GitHub Pages

## License

MIT — do whatever you want with it.

## Status

Experimental / personal-use. Built with [Claude](https://claude.ai). PRs welcome but not actively maintained.
