# Pot of Gold — setup guide

An installable phone app for the Pot of Gold, a monthly golf competition played at Rathsallagh. Golfers sign in, enter for the month, pay through Revolut, and enter their own signed cards. The organiser manages golfers, payments and results. Everything runs on Google's Firebase free tier.

**What's in the box**

- `docs/` is the app itself (the folder that gets put online).
- `firestore.rules` holds the security rules, which you paste into Firebase.
- `docs/config.js` is the one file you fill in with your Firebase details.

**How the competition works**

- Each month has 4 rounds, usually open Friday to Sunday, but the organiser picks the days. Each round has its own **first day** and **last day** (any days, one day up to 14, no overlaps), so a round can be midweek, a single Saturday, or a long weekend. Set the usual days for new months in **Admin → Rules → New months** ("Rounds usually start on" and "Days each round is open"); a new month fills in its rounds from that, a week apart, and you can change any of them.
- Each round can have its own format (Stableford, Medal, Gross or v Par), tees and holes (18 or 14). Each round's own table uses its format. When a month mixes formats or hole counts, the monthly table adds up Stableford points from each golfer's best 3 cards.
- The €10 entry covers the month. Each golfer gets one card per round, and their best 3 cards count.
- Entries are paid through Revolut only (no cash): in the Revolut app, or by debit card, Apple Pay or Google Pay on the Revolut page for anyone without Revolut. The golfer taps **I've paid**, and the organiser confirms it under **Payments**. Only confirmed payments go into the pot.
- Golfers with fewer than 3 counting cards are ranked on what they have, below anyone with 3.
- Before teeing off, each player taps **Start my round** in the app. That's their one go at the round, and the start time is recorded.
- After the round they get the paper card signed by their marker (anyone, not just players in the competition), then type their scores in, add the marker's name, tick **My marker has signed my card** and send a photo of the card to the organiser, all by **midnight that day**. Complete, signed cards that have been sent count.
- At midnight the card locks. If it isn't complete, ticked as signed and sent by then, that round doesn't count and can't be re-entered.
- **Close round** (organiser): when everyone's in, tap **Close round N** on the competition page (or on Home on the round's last day; To do reminds you from 6pm that Sunday). Golfers can't start, enter or send cards for that round after that, Home moves on to the next round, and the round's 2's closes too (so golfers can join next weekend's 2's straight away). The confirmation warns about cards that are started but not finished, signed cards not sent yet, and 2's payments still to confirm. You can still change cards yourself, and **Reopen round N** on the competition page undoes it until the weekend ends. Rounds you don't close end at midnight on the Sunday as before.
- **Round report for WhatsApp**: closing a round opens it straight away, and the round board has a **Round N report for WhatsApp** button any time. It has the full round table with league points (and who won on countback), the 2's winners or rollover, how the course played (hardest and easiest hole by average points, blobs and birdies, birdies in all, best gross), the month table so far with the pot, and the next round's dates and payment deadline. **Copy** or **WhatsApp**.
- **Countback** (ties on a round): whole card, then the last half, third and sixth of the holes and the last hole (on 18 holes: last 9, 6, 3, 1; on 14: last 7, 5, 2, 1). If still level, hole by hole back from the last hole; if level on every hole, the golfer getting fewer shots goes ahead. Tap "How the countback went" under a pair to see where it was decided.
- **Blind rounds.** While a round is open, a golfer sees nobody else's score or 2's for it until their own card is in (complete, marker ticked, photo uploaded): the round board, the month table and Home leave that round out, other golfers' cards for it say hidden, and the 2's panel shows the pot and how many are in but not who's had a 2. It all shows the moment their card is in, or when the round closes for anyone not playing it. Organisers always see everything. (Hidden in the app, not locked in the database.)
- **Remove someone from a month**: tap their payment tag on the month's entry list (or open them from Money → Payments), then **Remove … from the month** at the bottom. They come off the entries, the table and every round's board, and everyone else's places and points are worked out again. Any cards they played stay saved and count again if you add them back. A paid entry isn't refunded by the app: pay it back on Revolut or add it as monthly credit. Their 2's and handicap aren't touched. Not offered once a month is finalised.
- **Organiser layout.** The organiser's bottom bar is **Home · Cards · Money · Table · More**.
  - **Home**: **Needs you** (every job waiting, with one button each), the month, the table, then activity.
  - **Cards**: pick the round, then **To check · No photo · Not started · Done**; one button per golfer (Check, Remind, Upload); upload tools and Start a round for someone at the bottom. The tab shows a badge with the cards waiting to be checked.
  - **Money** (behind the admin code): entries in, to confirm, to pay out; payments, the chase list for entries and the 2's, and prizes to pay.
  - **More**: Golfers, Competitions and every setting as a row with its current value; the settings open in **Settings** (Money · Rules · Setup), behind the admin code.
- **Download the app to your phone** (Golfers and Me pages, until the app is opened from the home screen): Android and iPhone tabs with the steps; on Android with Chrome it's a one-tap **Install on this phone**. Organisers who already have the app installed see it folded up, with **Show the steps** and **Send the steps** (shares the link and both sets of steps, e.g. to the WhatsApp group).
- **Who has the app** (organiser, Golfers page): a count of golfers with the app and with reminders on, and a tag on each golfer: **📱 App · Android/iPhone**, **No app yet**, and 🔔 if reminders are on. The app notes it each day a golfer opens it from their home screen (in push/{uid} → prefs.app / prefs.appAt), so a golfer who installed it before this shows once they next open it. If you know someone has the app but they haven't opened the new version yet, open their page and tap **Has the app** (shown as "you marked"; Unmark takes it off). The app also reloads itself when it's brought back from the background and a new version is out (unless a sheet is open or a card is being typed into), so golfers who leave it running pick up updates.
- **Golfers upload a photo of their card in the app.** Once their card is entered and signed, Home and the card show **Upload a photo of my card**: they take a photo of the signed card (or choose one). The photo is **saved on their phone first**, then uploaded. With no signal it just waits there (Home and the card say **Saved on your phone**) and **uploads by itself** when the app opens, when the phone comes back online, and every 45 seconds, or when they tap **Try uploading now**. There's nothing to send to the organiser and nobody to chase. The card counts once the photo is really up, and it has to be up by midnight that day (the card locks then; if it's refused, the golfer is told and the organiser can still add it with Upload card). Until then the organiser's app can't see it.
- **The organiser checks cards** (**Cards** tab, or on any card). Cards with a photo in show **Check**: the app reads the strokes off the golfer's photo and puts them next to what they entered, hole by hole, using the app's handicap. Then **Mark checked**, **Keep what they entered** or **Use the card's scores**. If a golfer forgets, or sends their card on WhatsApp, save the photo and tap **Upload card** (one card, or **Upload several cards**) to add it yourself. **The marker must match.** If the name on the card doesn't match the marker entered (surnames compared), or no name or signature can be read off the card, **Mark checked** stays locked until you choose **Use the name on the card** (changes the marker in the app), **Same person** (a nickname or handwriting), or **It's signed** after zooming in; what you chose is kept with the card (scanned.marker). The month table shows **⚠** on any card with a photo in that hasn't been checked, with a banner and a Check button. The check screen lists **things to check** at the top (holes that differ with both figures, holes hard to read on the photo, no marker signature, a marker name that doesn't match) and highlights those holes in the table; nothing changes until you choose. You can **change any score** under Entered (or tap the card's figure on a hole that differs to use it), then **Save changes, mark checked**. **Tap the photo to zoom**: full screen, pinch or + / − to zoom, double-tap to jump in, ⟳ to turn a sideways photo.
- **Send my card** and **Upload card** ask **Take a photo**, which opens the camera, or **Choose from gallery**, which opens the phone's photos.
- The app always works out the points itself from the strokes on each hole, using the handicap in the app.
- **From December 2026, league points go by the number of players**: in each round the winner gets 1 point for every paid player in that month plus a bonus point, 2nd gets one fewer, and so on down to 1 (14 paid players: winner 15, 2nd 13, 3rd 12 … down to 1). It's set per month (**League points** in the month's settings, "By players" for new months); November stays on the fixed points below.
- League points are given **each weekend round**, from that round's leaderboard: 1st 5, 2nd 4, 3rd 3, 4th 2, and 1 for every other signed card. Each golfer's best 3 rounds of points count each month (the same number as the month's best cards), so up to 15 a month. On a round's leaderboard, points in brackets are outside that golfer's best 3. Golfers tied on a round (after countback) each get that place's points. Points show on the league table straight away and are provisional until the month is finalised. You can change them in Admin.
- **Home and the shared table show weekly points too.** The "Table so far" list on Home and the "Share table" WhatsApp text show each golfer's league (weekly) points in the same order as the month table, not the score total. The best score line in the shared text says "score pts" so the two can't be mixed up. (A month set to rank on score still shows score totals.)
- **The month is won on league points.** The month table is ranked on the league points each golfer has earned round by round (their best rounds' points, as above). Level on points, the higher total score from their best rounds decides it, then countback. The pot (winner and runner-up) and the handicap cuts follow this order. To go back to ranking a month on the best rounds' total score instead, change **Month won on** in the month's settings. Each round chip on the table also shows where the golfer finished that round (R1 32 | 1st).
- **Best score of the month (optional prize).** In a month's settings, tick **Prize for the best score of the month** and set the split (it starts at 50 / 30 / 20: winner / runner-up / best score, as a share of the pot). The best score is the best single round in the month (highest Stableford points in one round, or the best score for the format). Level scores are split by countback, then the prize is shared. **One prize per golfer** (on by default) means that if the winner or runner-up also has the best round, the best-score prize goes to the next best round. The month page shows a gold **Best score of the month** card with the leader and the next three rounds, the prize chips and Home show the amount, and once the month is finalised the prize appears under **Money → Prizes to pay** with its own **Paid** tick. Months without the tick work as before (winner and runner-up only, from the global prize split).
- The **Table** tab has **This month** (any month, with live provisional standings while it's open, and each round's results) and **Year** (the Order of Merit for the year, plus a points-by-month grid).

**Competition handicaps**

Golfers play off their Pot of Gold handicap, not their Golf Ireland handicap. It's set when they join (their Golf Ireland handicap that day) and locked. After that only the app moves it, worked out automatically each time a month is finalised:

- Cuts depend on the golfer's competition handicap going into the month, so lower handicaps are cut less:
  - under 10: winner cut 1, runner-up cut 0.5;
  - 10 to 19.9: winner cut 2, runner-up cut 1;
  - 20 and over: winner cut 3, runner-up cut 1.5.
- A golfer who plays a month and doesn't win or finish runner-up goes up 0.5.
- **Miss a month and it's held.** A month a golfer doesn't play (no card that counts) changes nothing, and a higher Golf Ireland handicap can't raise it. So nobody can sit out, let their Golf Ireland handicap go up, and come back off a higher one.
- **Coming back after missing a month or more:** they're on whichever is lower, their held Pot of Gold handicap or their Golf Ireland handicap at the time. The app sets this before their first card back. Keep each golfer's Golf Ireland handicap up to date on their golfer page (Golfers → tap them → Edit): it's only used for this, and it can only ever bring a handicap down. Only months the competition actually ran count, so a winter break doesn't count as missed.
- Golfers already on the list were locked at the handicap they had when this came in. If a starting handicap was entered wrongly, fix it under **Pot of Gold starting handicap** on the golfer's Edit page.
- Everyone can see each golfer's current handicap, starting handicap, history of changes, and when they're next due to rise, under **Golfers → Handicaps** and on each golfer's page.
- Reopening a month undoes its changes. You can change the bands, the cuts, the rise, the number of months before a rise, how many missed months bring in the lower of the two (1), and a top limit in **Admin → Handicap changes**.
- Each card is played off the handicap the golfer had on the day it was marked.

You can try every screen first with made-up golfers: open the app's address with `?sample=1` on the end.

---

## 1. Create the Firebase project (about 10 minutes)

This is easiest on a computer, but it works in a phone browser too.

1. Go to **console.firebase.google.com** and sign in with your Google account.
2. Tap **Create a project** and name it, for example `rathsallagh-monthly`. You can leave Google Analytics off.
3. On the project home, tap the **Web** icon (`</>`) to add a web app. Call it `Rathsallagh` and skip Firebase Hosting.
4. Firebase shows a block of code with `firebaseConfig = { apiKey: ..., authDomain: ..., projectId: ... }`. Copy those six values into `docs/config.js`, or send them to Claude to fill in. These values aren't secret.
5. Turn on sign-in: go to **Build → Authentication → Get started**, then under **Sign-in method**:
   - turn on **Google**, choosing your email as the support email;
   - turn on **Email/Password**, but not the separate "Email link" option.
6. Create the database: go to **Build → Firestore Database → Create database**. Choose the **europe-west** location nearest you (for example `europe-west1`) and start in **production mode**.
7. Paste in the rules: still in Firestore, open the **Rules** tab, replace everything with the contents of `firestore.rules`, and tap **Publish**.

## 2. Turn on card reading for Upload card (Gemini)

1. In the Firebase console, go to **AI Logic** (under *AI services* or *Build*) and tap **Get started**.
2. Choose the **Gemini Developer API**, which has a free tier, and follow the prompts.
3. Firebase now requires **App Check** for AI Logic. Go to **App Check → Apps**, pick your web app, and choose **reCAPTCHA Enterprise**.
   - Firebase helps you create a site key; add your app's web address (step 3 below) as an allowed domain.
   - Copy the **site key** into `recaptchaEnterpriseSiteKey` in `docs/config.js`.
4. If Google ever renames the model, change `geminiModel` in `docs/config.js`.
5. **Free limits.** On the free tier, the main model (`gemini-3.8-flash`) allows only about 20 scans a day and 5 a minute for the whole app. When it's used up, busy, retired or gives a reply the app can't use, the app automatically scans with `gemini-3.5-flash-lite` (about 500 a day, 10 a minute), then `gemini-3.1-flash-lite`. Each has its own allowance, and they reset at 8am Irish time (midnight Pacific). Turning on billing (the Blaze plan) removes the low limits; a scan then costs well under a cent. If a scan fails, the message shows the details, so you can tell what went wrong.

Without this step the app still works fully; Upload card shows the photo beside what the golfer entered so you can check it by eye.

## 3. Put the app online (free, with GitHub Pages)

1. Create a free account at **github.com**, then create a new repository called `Pot-of-Gold`.
2. In Claude, connect GitHub (claude.ai → Settings → Connectors → GitHub) and ask Claude to push the app to your repository. You can also upload the files yourself on github.com.
3. In the repository, go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, then branch **main** and folder **/docs**, and save.
4. After a minute your app is live at `https://YOUR-GITHUB-NAME.github.io/Pot-of-Gold/`.
5. Back in Firebase, go to **Authentication → Settings → Authorized domains → Add domain** and add `YOUR-GITHUB-NAME.github.io`. Without this, sign-in won't work.

## 4. First sign-in and setup

1. Open the app address on your phone and sign in with Google using your own email.
2. The app offers **"I'm the organiser"**. Tap it. You are now the organiser; only the first person can do this.
3. Open **Admin**, set your 4 to 8 digit admin code, and check the entry fee, Revolut username (`paul3d7qv` is filled in), prize split and points.
4. On **Golfers**, add each golfer with their name, handicap index, and the email they will sign in with. Or tap **Invite** to share the app link on WhatsApp: anyone who signs in with an email that isn't on the list can **Ask to join**, and you let them in from the **To do** box (or decline).
5. On **Comps**, tap **New competition**. The rounds are filled in on your usual days, a week apart; change any round's first or last day if needed. Moving round 1 moves the later rounds with it.
6. Share the app address with the golfers.

## 5. Install it on phones

- **iPhone:** open the address in Safari, tap **Share**, then **Add to Home Screen**.
- **Android:** open it in Chrome, then tap **Install app** (or the menu, then **Add to Home screen**).

It then opens full-screen like any other app, and it keeps working with a weak signal on the course. Cards save when the phone reconnects.

---

## How golfers use it

The app has four tabs for golfers: **Home** (this weekend's round, your card, your position and payment), **Table** (this month and the year), **Me** (your cards, handicap, stats and account) and **Golfers**. Organisers also get **Comps** (running months, entries and payments) and **Admin**.


1. Sign in with Google, or create an email and password account. If the organiser doesn't have that email yet, fill in **Ask to join** and wait to be let in.
2. On **Home**, tap **Enter**, then **Pay €10** to open Revolut (the app, or a debit card, Apple Pay or Google Pay). Add the reference shown, then tap **I've paid**. The organiser confirms it.
3. Before you tee off (on the round's days, usually Friday to Sunday), tap **Start my round** on **Home**. You get one go at each round. A page confirms you're signed in for the round; **Enter my scores** there shows the Step 3 page (enter your scores, add your marker, send your card), and its **Enter my scores** opens your card on the keypad.
4. Play, and get your marker to sign your paper card.
5. By midnight that day, tap **Enter my scores** and enter your scores hole by hole.
6. Add your marker's name and tick **My marker has signed my card**.
7. Tap **Upload a photo of my card** and take a photo of your signed card. It's saved with your card, and your card counts once it's in. The organiser checks it against your scores.
8. Tap **Done: hand in my card** at the bottom of your card. If everything's in, it says **Your card is in. Thank you!** and there's nothing more to do. If something's missing, it shows what's left (holes, marker, photo) with the button to finish it.

## What the organiser can do

- **Chase list** (**Money** for entries and the 2's; the **Cards** tab's Remind buttons for cards): everyone who has started but not finished, signed with no photo, not paid the 2's, not paid their entry, or not entered. Each name has **Remind**, which opens WhatsApp with a message already written (you pick the golfer), and each group has **Remind all** for one group message.
- **Start a round for someone** (bottom of the **Cards** tab): for a golfer who texts you "starting now". It records the time as if they'd tapped Start my round; then upload their card as usual.
- **Share round N results** (on a round's leaderboard): one tap shares the top 10 with scores and league points, the 2's result and who leads the month.
- **Prizes to pay** (**Money** tab): monthly prizes (once a month is finalised) and every 2's win, each with **Paid** to tick off as you pay on Revolut.
- **Season highlights** (Table → Year): most round wins, best 18-hole Stableford, most 2s and most rounds played, with **Share the season**.

- **Test a competition** (More → Admin code, course card and tests): one tap starts a one-round test competition that's open today. **Try it as a golfer** puts you on Home in it as a golfer, so you can Start my round, enter scores, send your card, then check it under Check cards. Only organisers ever see it, it never counts for the league, handicaps or the 2's, and **Finish testing** takes you back. Delete it in Admin when you're done.

- Add and edit golfers and their emails, let in people who ask to join, and add other organisers.
- Play too: tap **Add me** in the To do box on Home to put yourself on the golfer list. Locking **Admin** (or tapping your initials → **See the app as a golfer**) shows you exactly what golfers see, with your own card. Tap your initials → **Back to organiser view** to return; Admin asks for the code again.
- Create months and change round dates.
- Try things out with a **Test month** (tick it on New competition): rounds can start on any day, and it never counts towards the league or handicaps. Delete it when you're done.
- Confirm payments under **Payments**: people who say they've paid are listed first, with the reference to look for in Revolut. **Remind** sends the unpaid list to WhatsApp.
- Share the table to the WhatsApp group from the leaderboard.
- Get phone notifications: in **More → Reminders**, tap **Turn on**, install the free **ntfy** app, subscribe to the channel name shown and tap **Send test**. You'll be notified when someone asks to join, enters, says they've paid, starts a round or finishes a card. Keep the channel name private; your own actions don't send notifications.
- See what's been happening: the **Activity** list on Home shows the last two weeks (joins, entries, payments, rounds started, cards in), with a count of new items on the Home tab. **Mark as seen** clears it.
- Chase entries and payments: the **To do** box on Home shows how many golfers haven't entered or paid this month. **Remind** opens WhatsApp with a ready message naming them and saying what to do. Golfers who haven't entered or paid also see a reminder strip at the top of the app.
- Enter or correct any card, at any time, including the marker's name and the signed tick (untick it if a card turns out not to be signed), and override shots. Each card shows when the golfer started it.
- Delete a card if a golfer started a round by mistake; they can then start it again while the round is open.
- **Holes:** each month is set to **Winter (1–13 & 18)**, **Straight (1–18)** or **Custom holes** (tick the ones you want). A new month starts on the holes the last month used. With **Different format, tees or holes** ticked, any round can use Winter, Straight or Custom instead; **Default** means the month's holes.
- Change a round that's under way: **Comps → the month → Edit**, tick **Different format, tees or holes**, and change that round's Format, Tees or Holes. Its days stay as they are once cards are started. Before saving, the app says what changes and how many cards are in; **Save and re-score** works every card in that round out again (shots, points and places). Going from 14 to 18 holes leaves cards unfinished until the extra holes are filled in; going down keeps the dropped holes' scores but they don't count. Shots set by hand on a card stay as set.
- Check cards: upload the photo a golfer sent you, and the app compares it with what they entered (see above).
- A **⚠ check card** note on a round's leaderboard (from cards scanned before November 2026) means the points written on the card didn't match the app. Open the card to see why, then tap **Looked at it, clear this**.
- Finalise the month, which locks scores, makes the league points final, sets the prize money and makes the handicap changes. Months can be reopened.

## Payments through Revolut

### Payment deadline: the night before each round

- The entry fee is due by the night before each round. Golfers who haven't paid see a red warning on Home and on their Me page ("Pay by Thursday night (12 Nov) to play round 2"), and the chase list reminder says the same.
- Once the round opens, anyone whose entry still isn't paid can't tap **Start my round**. Paying and tapping **I've paid** unlocks it straight away; you then confirm the payment as usual.
- To let someone play anyway, open their golfer page (or their payment in Entries) and tap **Let them play round N unpaid**. Tap it again to lock it.
- To switch the deadline off for a month, untick **Pay by the night before each round** in the month's settings. Test months never have one.
- The Firebase security rules check this too, so publish the updated `firestore.rules`.

- Golfers pay at `revolut.me/paul3d7qv`. Change the username in **More → Revolut and credit** if needed.
- So people without Revolut can pay by card, turn on **Revtag discoverability** in your Revolut app's privacy settings.
- Revolut limits how much you can receive by card through your link each week; the limit is shown in your Revolut app. Payments from other Revolut users have no limit. If a lot of people pay by card in the same week, some may need to wait or pay Revolut to Revolut.

## Next step on Home

Golfers see one **Your next step** card at the top of Home: the single thing to do now, with one big button, and a progress bar (Enter, Pay, Start, Scores, Signed, Sent). It goes: Enter the month, then Start round N (at the course, before teeing off), then Enter your scores (straight onto the keypad, and Carry on entering if they stop partway), then Add your marker, then Send your card to the organiser, then All done (with a tick). Before a round opens it says when the next one starts. An unpaid entry shows a second **Pay my €10 entry** button, without stopping them playing. The round box underneath just shows where their card is, with a plain Open my card.

## Golfers' phone reminders

Notifications are on for everyone in the league, with no off switch in the app. Until a golfer allows them on their phone, their Home page shows a **Turn on notifications** notice that doesn't go away (on iPhone, the app has to be added to the Home Screen first). A phone's own settings can still block them; the notice then explains how to allow them again. Golfers get:

- **7pm the evening before each round:** "Round 2 opens tomorrow". Anyone whose entry isn't paid gets "Round 2 tomorrow: entry due tonight" instead. Golfers who haven't entered are told the round is on and what entry costs.
- **9pm on a round day:** anyone who started a card that day that isn't finished, signed or sent gets a nudge before the midnight deadline.

**More → Reminders** and the Golfers list show who has them on.

The reminders are sent by a small job in this repository (`scripts/notify.mjs`), which GitHub runs each evening (`.github/workflows/reminders.yml`). It's free and doesn't need the paid Firebase plan. Setting it up, once:

1. **Web push key.** In the Firebase console: **Project settings → Cloud Messaging → Web Push certificates → Generate key pair**. Copy the key (it starts with B and is about 88 characters) into `docs/config.js` as `vapidKey: "…"`. It isn't secret.
2. **Service account key.** In the Firebase console: **Project settings → Service accounts → Generate new private key**. A `.json` file downloads. This one *is* secret: don't send it to anyone or put it in the app.
3. **Save it in GitHub.** In this repository on GitHub: **Settings → Secrets and variables → Actions → New repository secret**. Name it `FIREBASE_SERVICE_ACCOUNT` and paste in everything from the `.json` file. Then delete the file from your computer.
4. **Publish the updated `firestore.rules`.** They add the `push` collection, where each golfer's phone details are kept.
5. **Test it.** Turn reminders on from your own Me page. Then on GitHub: **Actions → Reminders → Run workflow** (leave it on `test`). A "Pot of Gold test" notification arrives on organisers' phones.

GitHub turns off scheduled jobs in a repository that has had no changes for 60 days. If the reminders stop after a long quiet spell, open **Actions → Reminders** and click **Enable workflow**.

## Tables, stats and sharing

- **Leaderboard.** Each golfer's round scores sit under their name: solid green when the round counts, a dashed box once it's dropped. Arrows by the position show who's moved up or down since the last round. The leader's row is gold. Names typed in all lower case or all capitals are shown with proper capitals ("gordon cronin" shows as "Gordon Cronin").
- **Countback.** When two golfers are level and split on countback, tap **How the countback went** under the row to see the holes that decided it: the whole card, then the last half, last third, last sixth and last hole (on 14 holes: last 7, 5, 2, then the last hole).
- **What you need.** On Home, a golfer outside the top 3 sees the score in their next round that would take them past 3rd place as the table stands (golfers in the top 3 see what would take them to the top). Others still have rounds to play, so it's a target, not a promise.
- **My game.** The Me page shows each golfer's stats from their finished cards: average points per 18, blobs, birdies, points by par 3, 4 and 5, best and hardest holes, front 9 against back 9. The organiser sees the same on any golfer's page.
- **Results picture.** **Share round N results** (on the round's leaderboard) makes a picture for the WhatsApp group: winner, top 5, the 2's, the month so far, and a QR code to join. **Share the picture** sends it from your phone; **Share as text instead** sends the old text message.
- **Allowance.** The month form has 85%, 90% and 95% buttons (95% is the World Handicap System guidance for individual Stableford) and a table showing the shots it gives at a few handicaps for the month's tees and holes.
- **How the holes play (More → Admin code, course card and tests).** Once there are 10 finished men's cards, the field's average points on every hole, hardest first, next to its stroke index on the card. Holes playing 6 or more places away from their index are marked. The app keeps using the official card.
- **Handicap watch (More → Handicap watch list).** Golfers averaging 37 or more points per 18 holes over their last 3 cards. **Cut 1.0** or **Cut 0.5** takes it off their handicap straight away and shows on their handicap history as "Organiser review"; **Leave it** hides them until their next card. Nothing changes unless you tap.

## The golfer's card screen

When golfers open their own card, it starts simple: the marker's name and signed tick at the top, then **Enter my scores**, then a plain list of the holes with par, stroke index, yards and where their shots fall. Tapping **Enter my scores** (or any hole) opens the keypad; **Done** closes it. After the last hole the card shows the scores, points and totals so they can check it before ticking it signed, with **Edit my scores** to change anything. Below that is **Send my card to the organiser**. The organiser's view of a card is unchanged.

## Opening the app from WhatsApp or Facebook

Google won't allow signing in inside another app's built-in browser (WhatsApp, Facebook, Instagram, the Google app and so on). When the app is opened in one of those, the sign-in screen says so and offers **Open in Safari** (iPhone) or **Open in Chrome** (Android), plus **Copy link**. Signing in with email and a password works anywhere. Once someone has signed in and added the app to their Home Screen, they stay signed in and go straight in from the icon.

## 2's club (side competition)

Off until you switch it on in **More → 2's club**.

**Open to everyone on the golfer list, weekend by weekend.** Golfers who aren't in that month's competition see "Not in November? You can play the 2's on its own this weekend" on Home. They tap **Join & pay €2**, then **Start my round**, enter their card and send it to the organiser as normal. Their card is marked **2's only**: it counts for the 2's but never for the monthly table, league points, prizes or handicaps, even if they enter the month later. You see them tagged **2's only** on the 2's club sheet, with a **Card** button to check their card. Before switching it on, paste the latest `firestore.rules` into Firebase (Firestore Database → Rules → Publish), because the 2's club needs its own rules.

- €2 a round (you can change it in More → 2's club). Golfers can tap **Join** in the 2's panel on Home any time the round is open before they tee off. When they tap **Start my round**, the app knows if they're already in; if not, it asks **Are you in the 2's club this round?** with **Yes, I'm in** or **No, just start**. They can still join and pay for 10 minutes after starting, but not later.
- **Nobody is in without paying, and it's paid before teeing off.** Joining takes them straight to Revolut; they're in once they tap **I've paid**, and you confirm it under the month's **2's club** button. Anyone who hasn't paid within 10 minutes of starting their round is not in that weekend and can't pay later. A 2 counts once you've confirmed the payment. You can still mark someone paid yourself if you know they paid in time.
- A gross 2 on any hole wins the pot, on a complete card ticked as signed by midnight. Each 2 is a share, so two 2s get a double share.
- A hole-in-one takes the whole pot, however many 2s there are. Two aces share it.
- Shares are rounded down to whole euros. What's left over stays in the pot for the next weekend.
- No 2s: the whole pot rolls over to the next weekend, including from the last weekend of a month into the next month. Test months are left out.
- The **Table → 2's club** tab shows this weekend's pot, the rules and every result. From the month's 2's club button you can confirm payments, add or take out golfers, and share the result to WhatsApp. You pay the winners yourself on Revolut.
- **Close the 2's** when a round is over: open the month's **2's club** button and tap **Close the 2's for round N** (it shows from the round's first day; Home's To do reminds you from Sunday 6pm). It shows the result first, and warns about payments still to confirm and cards not finished. Once closed, the result is fixed, nobody can join or pay for that round, and golfers' Home moves on to the next round, showing the last result. **Golfers can join and pay for the next round straight away** (within the same month; the first round of a new month opens on its Friday). This needs the latest `firestore.rules`. If cards or payments change afterwards, the sheet says so; tap **Reopen round N**, then close it again to update. Rounds you don't close are still settled automatically when the weekend ends.

## Prepaid credit

For golfers who pay you in advance. In **More → Revolut and credit** (Prepaid credit), choose the golfer, whether it's for the **2's club** or the **Monthly entry**, and the amount they paid, leave the next box on **Add credit**, then tap **Save**. To take credit off (for example after a refund), choose **Take credit off** and type the amount with no minus sign, because many phone keypads don't have one. The same **Add or take off** box is on each golfer's credit sheet, and when you change a payment.

To fix a mistake, tap **Edit** next to the golfer. You'll see every payment recorded for them. **Change** corrects the amount, or switches it between 2's and monthly. **Remove** takes it off. You can also add or take off credit there. What's left updates straight away; rounds and months the credit already paid for stay paid.

- **2's credit:** each round they start, they're put in the 2's automatically and marked paid, and one round's cost (€2) comes off. The Start my round screen says "You're in the 2's club, paid from your credit" with the amount left, and they can tap **Skip the 2's** to keep their credit for another weekend. €8 covers four rounds.
- **Monthly credit:** your app enters them in each open month and marks the entry paid, taking the entry fee (€10) off. €20 covers two months. This happens whenever your app is open, including straight after you create a new month.
- Golfers see what's left on their profile and on Home. You see everyone's balance under More → Revolut and credit.
- When a golfer is on the last of their credit, their Home page says so: "This is your last week's credit for the 2's" or "This is your last month's credit", with a reminder to pay you again.

## Results to phones

When you close a round, every golfer with notifications on gets their result within about 15 minutes: where they finished, their league points and where they stand for the month. Golfers in the month who didn't play get the winner and the next round's dates; anyone else gets the winner and an invitation. Each round is sent once. Reopening a round before it's sent cancels it; closing it again sends the new result. Sent by `scripts/results.mjs` (`.github/workflows/results.yml`).

## Chat (message board)

The **Chat** tab is the group's message board, so the WhatsApp group isn't needed for league business. Everyone in the league can read and post. A red number on the Chat tab shows how many messages from other people you haven't seen yet; ordinary chat doesn't buzz anyone's phone.

- **Round results** are posted into Chat by themselves when you close a round, at the same time as the phone notifications (within about 15 minutes).
- **Announcements** (organisers only): tick **Announcement** above the message box before sending. It shows as a gold card in Chat and buzzes everyone's phone within about 15 minutes (the same GitHub job as the results; the sender isn't buzzed). The tick switches itself off after each send.
- **Tap a message** to copy it or delete your own. Organisers can also delete anyone's message and **Pin to top** (one pinned message shows at the top of Chat).
- Only the latest 150 messages load. Text only for now (no photos), up to 1,000 characters, and links are tappable.
- It needs the `messages` rules in `firestore.rules`. After updating the app, run **Actions → Publish rules → Run workflow** once. Until then Chat says it isn't switched on.

## My season and My money

Each golfer's Me page shows **My season** (league points, best round, birdies, best finish, points each round and the last few months) and **My money** (every entry and 2's paid, prepaid credit, and every prize won, with "on its way" until you tick it paid). Anything owed has a Pay button. Organisers see both on a golfer's page.

## Money ledger

**Money → Money ledger** works out what should be in your Revolut from every payment you've confirmed and every prize you've ticked as paid, and what it's made of: the running month's pot, prizes not paid yet, the 2's pot, unused prepaid credit. If your Revolut balance is different, a payment or prize hasn't been ticked. Each month has a statement you can share.

## Backups

Every night at 3am, `scripts/backup.mjs` (`.github/workflows/backup.yml`) saves everything except card photos into Firestore (`backups/`), keeping the last 30 nights. A second, encrypted copy with the photos is kept as a GitHub Actions artifact for 30 days; `scripts/backup-decrypt.mjs` opens it with the Firebase service account key.

**More → Backups** shows the last backup. Pick a night, a month and a round to see every card that differs from that night's copy (and the round's holes or format), then put back one golfer's card or the whole round. Nothing changes until you tap Restore; cards added since are left alone. You can also download everything as a spreadsheet, or a full copy.

## Logo

The logo is a gold coin stamped with a P: the stem is a golf flagstick, the bowl is the flag, and the ball sits in the P. The name is set in a serif, "POT of GOLD". It shows in the app header, as the home-screen icon (`docs/icons/`), faintly behind every page, and on the shared results picture.

The `brand/` folder has everything for flyers, posters and the WhatsApp group picture: SVG (sharp at any size, for printers) and PNG (3000 px wide, transparent) versions of the logo on dark and light backgrounds, one-colour versions in green and white, the round stamp, the coin on its own and the app icon. Use the "on dark" files on the dark green and the "on light" files on white or cream.

## Updates

When a new version is put online, phones that have the app open show **A new version of the app is ready → Update now**. Otherwise they pick it up the next time the app is opened.

## Costs

- **Firebase (Spark plan)** is free for a club of this size.
- **Gemini card reading** (Upload card) uses the free tier of the Gemini Developer API. If you ever outgrow it, Google asks you to add billing first; it doesn't charge without it.
- **GitHub Pages** is free.

## Files

| File | What it is |
| --- | --- |
| `docs/index.html` | Page layout and design |
| `docs/app.js` | The app: competitions, scoring, signed cards, league, stats, admin |
| `docs/backend-firebase.js` | Sign-in, database and Gemini scanning via Firebase |
| `docs/backend-mock.js` | Sample mode (`?sample=1`), kept on the phone only |
| `docs/config.js` | Your Firebase details |
| `docs/sw.js`, `docs/manifest.webmanifest`, `docs/icons/` | Install and offline support, app icons and logo files |
| `brand/` | The logo for flyers and posters (SVG and PNG) |
| `firestore.rules` | Security rules for Firestore |
| `scripts/notify.mjs`, `.github/workflows/reminders.yml` | Golfers' phone reminders, sent each evening by GitHub |
| `scripts/results.mjs`, `.github/workflows/results.yml` | Round results to golfers' phones when a round is closed, results posted into Chat, and organiser announcements sent to phones |
| `scripts/backup.mjs`, `.github/workflows/backup.yml` | Nightly backup (restore in the app under More → Backups) |
| `scripts/rules-publish.mjs`, `.github/workflows/rules-publish.yml` | Publishes `firestore.rules` to Firebase (run by hand) |
