# FC RIDE SQUAD 🚴

Registration + admin-approval + public board app for a 450km group bicycle ride.

- Riders fill out a form (contact info, emergency contact, blood group, T-shirt size, birth
  date) and upload a profile photo.
- Submissions sit as **pending** until an admin reviews them.
- Once **approved**, the rider is assigned a bib number and shows up on the public **Board**
  (name, blood group, T-shirt size, city only — no phone numbers or address are ever shown
  publicly).

## Stack

- `server/` — Node.js + Express, Supabase database, JWT admin auth, file uploads via `multer`.
- `client/` — React + Vite + Tailwind CSS.

## Setup

### 1. Backend

```
cd server
npm install
copy .env.example .env
```

Create a Supabase project, run [`server/supabase/schema.sql`](server/supabase/schema.sql) in
its SQL Editor, then set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in `server/.env`.
Use the project secret key as `SUPABASE_SECRET_KEY`; keep it on the server only and never put
it in the client. Also change
`ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `JWT_SECRET` before deploying.

```
npm run dev
```

Runs on http://localhost:4000.

### 2. Frontend

```
cd client
npm install
npm run dev
```

Runs on http://localhost:5173 and proxies `/api` requests to the backend.

## Using it

- **Join** (`/`) — public registration form for riders.
- **Board** (`/board`) — public list of approved riders.
- **Admin** (`/admin`) — log in with the credentials from `server/.env`, then approve/reject
  submissions from `/admin/dashboard`.

## Data storage

- Rider, ride, location, alert, audit, message, and bib-counter records live in Supabase.
- Uploaded profile photos remain in `server/uploads/photos/`; keep that folder persistent
  when deploying the backend.
- Run `server/scripts/migrate-sqlite-to-supabase.py` to copy the existing
  `server/data/fc_ride_squad.sqlite` records to Supabase. Set `SUPABASE_URL` and
  `SUPABASE_SECRET_KEY` in your shell first; pass a database path as the first argument
  to import a different SQLite file. The script can be rerun safely because it upserts by ID.

## Deploying

### GitHub Pages frontend

Pushing changes under `client/` to `main` automatically builds and deploys the frontend
to [https://jaydeep4s.github.io/Fc_R-de_Squad/](https://jaydeep4s.github.io/Fc_R-de_Squad/).
In the repository's **Settings → Pages**, set the build and deployment source to **GitHub Actions**
if Pages is not already enabled. GitHub Pages hosts only the static frontend; configure
`VITE_API_URL` in the workflow and deploy the Express API separately to enable server-backed
features.

### Vercel frontend + Render API

The React frontend can be deployed to Vercel, but the Express API should run on a Node host
such as Render. The API stores uploaded photos on disk, so configure a persistent disk for
the Render service.

1. Import this GitHub repository into Vercel.
2. Set Vercel's **Root Directory** to `client`, use `npm run build` as the build command, and
   `dist` as the output directory.
3. Add the Vercel environment variable `VITE_API_URL` with the Render API origin, for example
   `https://fc-ride-squad-api.onrender.com` (no trailing slash and no `/api`).
4. Create a Render Web Service from the same GitHub repository. Set **Root Directory** to
   `server`, **Build Command** to `npm ci`, and **Start Command** to `npm start`.
5. Add a Render persistent disk mounted at `/var/data` (persistent disks may require a paid
   plan), then set `UPLOADS_DIR=/var/data`. This keeps uploaded rider photos between deploys
   and restarts.
6. Configure these Render environment variables: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`,
   `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `JWT_SECRET`, and `CLIENT_ORIGIN`. Set `CLIENT_ORIGIN`
   to your Vercel site URL; comma-separated origins are supported for local development.
7. After deploying the API, use its URL as `VITE_API_URL` in Vercel and redeploy the frontend.

The Supabase secret key belongs only in Render's environment settings or local `server/.env`.
Never add it to Vercel's frontend variables or commit it to GitHub.
## Android app

`client/android` is an Android app built from the same React code with
[Capacitor](https://capacitorjs.com). Unlike the website, it keeps recording a ride with the
screen off, with another app open, or with no internet, the way Strava does. While a ride
is recording, Android shows a "tracking your ride" notification. Rides and locations queue
on the phone and sync once there's signal. The app's screens are built in, and the last
copy of the rider's data is kept on the phone, so it opens with no internet.

1. In `client/.env.android`, set `VITE_API_URL` to the live API's address (https).
2. `cd client` then `npm run android:build` (builds the app files and copies them into `android/`).
3. `npm run android:open` opens Android Studio. Press Run for a phone or emulator, or use
   **Build → Generate Signed App Bundle / APK** for an APK to share or a bundle for Google Play.

Run step 2 again after any change in `client/src`. Debug builds may use plain http (for
testing against the API on your PC); release builds need https.

## iPhone app

`client/ios` is the iPhone version of the same app (iOS 16 or newer). It also records with
the screen locked: iOS shows a blue location indicator while it does. Building it needs a Mac
with Xcode and an Apple Developer account ($99/year; to install on your own iPhone only,
a free Apple ID works for 7 days at a time).

On the Mac:

1. Copy the project, then `cd client` and `npm install`.
2. `npm run ios:build` (uses the same `client/.env.android` server address) and `npm run ios:open`.
3. In Xcode, select the **App** target → **Signing & Capabilities**, choose your team, and press
   Run with your iPhone connected. For riders, use **Product → Archive** and upload to
   TestFlight or the App Store.

## Running with Docker

```
copy server\.env.example server\.env   # set Supabase project credentials and admin secrets
docker compose up -d --build
```

| Container  | What it is                                        | URL                      |
|------------|---------------------------------------------------|--------------------------|
| `frontend` | nginx serving the built React app, proxies `/api` | http://localhost:8080    |
| `backend`  | Express API (internal only, port 4000)            | —                        |

The database is hosted by Supabase. Rider photos live in the `uploads` Docker volume and persist
across `docker compose down` (but not `docker compose down -v`).
