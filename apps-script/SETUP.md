# Setup guide

This site uses **two Google spreadsheets**:

| Spreadsheet | Who can see it | What's in it |
|---|---|---|
| **Private** (e.g. "Ministering – Private") | Only you | The LCR paste (including households), calendars, name fixes, review list |
| **Public** (e.g. "Ministering – Public") | Anyone, via "Publish to web" | Only names, Calendar ID and the presidency member's button name |

You paste into the private one and click **Ministering → Update public list**. The script fills the public one, and the website reads it.

Allow about 30 minutes for the first setup. After that, each update is a paste and a click.

---

## 1. Create the two spreadsheets

1. In Google Drive, create a blank spreadsheet named **Ministering – Private**.
2. Create a second blank spreadsheet named **Ministering – Public**.
3. Open **Ministering – Public** and copy its ID from the address bar. It's the long part between `/d/` and `/edit`:
   `https://docs.google.com/spreadsheets/d/`**`1AbC...xyz`**`/edit`

Don't share either file with anyone. The public one gets published to the web in step 5, which is different from sharing.

## 2. Install the script in the private spreadsheet

1. Open **Ministering – Private**.
2. Go to **Extensions → Apps Script**.
3. Delete everything in the `Code.gs` editor. Paste in the full contents of [`apps-script/Code.gs`](Code.gs) from this repo.
4. Click **Save** (the disk icon), then close the Apps Script tab.
5. Reload the spreadsheet. A **Ministering** menu appears after a few seconds.
6. Click **Ministering → Set up tabs**.
7. Google asks for permission the first time:
   - Click **Continue** and choose your account.
   - You'll see "Google hasn't verified this app". This is normal for a script you added yourself. Click **Advanced → Go to (project name)**, then **Allow**.
   - Run **Ministering → Set up tabs** again if it didn't finish.

You now have these tabs: **LCR Paste**, **Calendars**, **Name Fixes**, **Review** and **Settings**.

## 3. Fill in Settings and Calendars

**Settings tab:** paste the public spreadsheet ID from step 1 into cell **B1**.

**Calendars tab:** add one row per presidency member who holds interviews.

| Presidency Member (as shown in LCR) | Button Name | Calendar ID |
|---|---|---|
| Smith, John | President Smith | `abc12345-...` |
| Doe, Bob | Brother Doe | `def67890-...` |

- **Presidency Member:** the name exactly as it appears after "Presidency Member:" in LCR. `Smith, John` and `John Smith` both work.
- **Button Name:** shown on the website button, e.g. "Schedule Ministering Interview with **President Smith**".
- **Calendar ID:** in NeetoCal, open that person's interview booking page. The Calendar ID is the part of the link after `.neetocal.com/`:
  `https://your-org.neetocal.com/`**`abc12345-...`**

## 4. Paste from LCR and update

1. In LCR, open the Elders Quorum **ministering companionships** page.
2. Select from the first **"District 1 – …"** heading down to the end of the last district's list, then copy (Ctrl+C, or Cmd+C on a Mac).
   - The selection must include every **District** heading and **Presidency Member** line. The script uses them to match calendars.
   - Including the **Count:** line at the end of each district is recommended. The script checks it against the companionships it reads and warns you if any are missing.
   - Extra text like percentages, "Move to" and interview totals is ignored. Household names in the paste are never read or published.
3. In the private spreadsheet:
   - Click **Ministering → Clear paste tab**.
   - Click cell **A1** of **LCR Paste**.
   - Paste with a normal paste (Ctrl+V or Cmd+V), not "paste values only".
4. Click **Ministering → Check paste only (no publishing)**. Read the summary, then open the **Review** tab:
   - **OK**: read correctly.
   - **CHECK** (yellow): the name split was a guess. Confirm it.
   - **ERROR** (red): must be fixed before publishing.
5. When it looks right, click **Ministering → Update public list**.

If you'd rather select the whole LCR page instead of part of it, try it and run **Check paste only**. If the Review tab looks right, that works too.

### Fixing a name the script splits wrong
LCR pastes companionships with names run together, like `Smith, JohnDoe, Bob`. The script splits them where a lowercase letter meets a capital, and it handles names like **McManus** and **DeShawn**. If it still gets one wrong:

1. Copy the **Pasted text** cell for that row from the **Review** tab.
2. On the **Name Fixes** tab, paste it in column A, then type each person as *First Last* in columns B, C and D.
3. Run the update again. The fix is reused on every future paste until that companionship changes.

## 5. Publish the public spreadsheet

Do this once, after your first **Update public list**. The **Public** tab only exists after that.

1. Open **Ministering – Public**.
2. Go to **File → Share → Publish to web**.
3. Under **Link**, choose the **Public** tab (not "Entire document") and **Comma-separated values (.csv)**.
4. Click **Publish** and copy the link.

## 6. Point the website at your data

At the top of the script in `index.html`, in the **SETTINGS FOR THIS QUORUM** block, fill in:

```js
const QUORUM_NAME = 'Your Ward Elders Quorum';
const ORG_SLUG = 'your-neetocal-org';       // from https://your-neetocal-org.neetocal.com
const INTERVIEW_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/.../pub?gid=...&single=true&output=csv';
const SERVICE_CSV_URL = '';                  // optional; leave empty to hide the Service tab
```

Until these are filled in, the site shows "This page is not set up yet."

### Service tab (optional)
Create a separate spreadsheet with these column headers in row 1:

`Assignment, Location, Date, Day, Shift Time, # of People, Unit Assigned, # per ward, Sign up, # Signed Up`

- Use dates like `3/15/2027`.
- For "All Wards" events, put this quorum's share in `# per ward`.
- Publish its tab as CSV the same way as step 5, and put the link in `SERVICE_CSV_URL`.

---

## Each time assignments change

1. Copy the companionships from LCR.
2. In the private spreadsheet: **Ministering → Clear paste tab**, click A1, paste.
3. **Ministering → Check paste only** and look over the Review tab.
4. **Ministering → Update public list**.

The website shows the change within about 5 minutes. That's how often Google refreshes published sheets.
