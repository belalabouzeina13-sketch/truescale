# BADH website: how it is set up

Belal Abouzeina Design House: https://belalabouzeina.pages.dev
Last updated: 30 November 2026. **No keys or passwords are stored in this repository.**

## The pieces

| Piece | Where | Notes |
|---|---|---|
| Website | `design/` folder in this repo | Static site, no build step |
| Hosting | Cloudflare Pages, project `belalabouzeina` (free plan) | Build output directory `design`, no build command, no environment variables. Every push to `main` goes live in about 1 minute; other branches get preview links (e.g. https://polish.belalabouzeina.pages.dev) |
| Prices, services, gallery | `design/data/catalog.json` | Edited from the back office; every save is a commit you can restore |
| Back office | https://belalabouzeina.pages.dev/admin/ | Finances, orders, prices, offers, gallery, visitors |
| Delivery studio | https://belalabouzeina.pages.dev/studio/ | Locked previews and unlock links for finished work |
| Order inbox | Google Apps Script project **"BADH Orders"**, code in `backend/orders.gs` | Saves orders to the sheet, emails you and the customer, checks prices |
| Orders sheet | Google Sheet "BADH Orders" + Drive folder "BADH Orders — files" | Private to the owner's Google account |
| Analytics | Microsoft Clarity project `zlqtpuqo1u`; Google Analytics 4 `G-BZQ7ZW2Z79`, property `566314798` | IDs are public by design (`design/assets/contact.js`) |

## Google Apps Script (order inbox)

- **Live deployment:** the active deployment of type **Web app** (currently untitled), Execute as **Me**, Who has access **Anyone**. Its URL is `orderEndpoint` in `design/assets/contact.js`.
- **Current version:** **Version 3** (30 Nov 2026, 5:30 PM), with the code from `backend/orders.gs` on `main` and `GA4_PROPERTY_ID = '566314798'`.
- **Ignore:** the archived **Library** deployment named "BADH orders" (Version 1). It isn't used.
- **Advanced service:** "Google Analytics Data API" (identifier `AnalyticsData`) is added.
- **Permissions approved:** Sheets, Drive, Gmail (send), and connect to an external service (reading the price list).

**To update the code** (the URL must never change):
1. Replace all of `Code.gs` with `backend/orders.gs` and click **Save**.
2. If a new permission is needed, run **setup** once and approve it. This is safe to re-run.
3. **Deploy → Manage deployments**, select the active **Web app** deployment (not the archived Library one), then **pencil (Edit) → Version: New version → Deploy**.
4. **Never** use "New deployment": it creates a new URL and the website would stop sending orders.

Optional: in step 3 you can type a description such as "BADH orders live" so the deployment is easy to recognise. Renaming doesn't change the URL.

## Keys (two, both private)

| Key | What it opens | Where it lives | Expires |
|---|---|---|---|
| **Back-office key** (`ADMIN_KEY`, 40 characters, 0–9 and a–f) | Orders, finances, visitor stats in the back office | Apps Script → ⚙️ Project Settings → Script Properties | Never |
| **GitHub key** "BADH back office live" (starts with `github_pat_`) | Saving prices, offers and gallery images; delivery studio | GitHub → Settings → Developer settings → Fine-grained tokens. Repository: `truescale` only. Contents: Read and write (Metadata: read-only) | **30 Nov 2027** |

- **Copy the back-office key:** Project Settings → Script Properties → click **Edit script properties** so the value can be selected and copied. Don't run `setupAdmin` to "see" it, because that creates a **new** key and disconnects every device.
- **Connect a device:** open the back office → Settings → paste both keys → tick **Remember on this device** → **Save & connect**. For a phone, use **Show QR code** on a connected computer and scan it.
- **Before 30 Nov 2027:** create a new GitHub key with the same settings and paste it into Settings on each device. After it expires, saving prices shows "The GitHub key is wrong or expired".
- **Lost or leaked a key:** delete the GitHub token on GitHub and create a new one. For the back-office key, run `setupAdmin` once (new key) and re-enter it on your devices.

## Working rules for changes

1. Changes go to the `polish` branch first and are checked on https://polish.belalabouzeina.pages.dev.
2. They go to `main` (live) only when the owner says **"publish"**.
3. No build step, framework or environment variables; no keys in the repo; Cloudflare/GitHub settings are not changed from code.

## Limits to know

- **Gmail:** about 100 emails per day on a free account. Each order uses 2 (customer + owner), so about 50 orders per day get emails. Orders are always saved even if email runs out.
- **Order spam limit:** 30 orders per hour and 150 per day (`MAX_ORDERS_PER_HOUR`, `MAX_ORDERS_PER_DAY` in `orders.gs`).
- **Google Analytics** numbers appear 24–48 hours after visits; "On the site now" is real time.
- **Price check:** each order is re-priced from `catalog.json` of the site it came from (live or preview). A mismatch shows "CHECK" in the sheet's **Price check** column and "⚠️ CHECK PRICE" in your email subject.

## Instagram

Instagram only lets you edit links in the mobile app. Add https://belalabouzeina.pages.dev as a link in the app (Edit profile → Links).
