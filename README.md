# Coach Trainer App

[coachtrainerapp.com](https://coachtrainerapp.com) is a multi-tier fitness coaching web app. Trainers build workouts, schedule programs, run group circuits, and track clients. Clients and enthusiasts run sessions, message their trainer, and use the Trainer Hub.

Plain HTML, CSS, and JavaScript. No build step. Accounts, workouts, messages, and billing live in Supabase (Postgres, Auth, and Edge Functions). Paid plans use Stripe. Exercise animations are served from Bunny (`https://kinisiexercises.b-cdn.net`). Program calendars can sync to Google Calendar.

## Memberships

- **Free Client** — invite only. Run sessions from a trainer’s program, message that trainer, view history and shared dashboards, and find a trainer in the Trainer Hub.
- **Enthusiast** — build a limited set of personal workouts, plan them on a calendar, and keep a live tracking dashboard.
- **Trainer** — send workouts and programs, invite clients, share tracking dashboards, and get listed in Trainer Hub search.
- **Master Trainer** — a larger roster, a verified certification, and Group Circuit Training.

A signed-out visit to `#/` shows the public landing page. A signed-in visit opens Account.

## What the app includes

- Workout builder: sets and reps, intervals, timers, cardio, and supersets.
- Workout player, history, and tracking dashboards a trainer can freeze and share with a client.
- Program calendar, with a private calendar feed and Google Calendar sync.
- Exercise library animations, plus images a person adds for their own exercises (saved privately to the account, with a local IndexedDB cache `wb.exercise-images`).
- Messages, invites, and the Trainer Hub forum. Free Clients and Enthusiasts can search for a trainer online or near them.
- Group Circuit Training for Master Trainers.
- Account, profile, data download, and account deletion.

This browser keeps a local cache in `localStorage` key `wb.data.v1` (workouts, finished sessions, and programs). That cache is not the account of record. Signed-in data syncs with Supabase.

## Run it locally

```
python3 -m http.server 8787
```

Open `http://127.0.0.1:8787/`.

## Tests

Each file under `tests/` is its own Node script. There is no package manifest and no single runner.

```
node tests/test.js http://127.0.0.1:8787/
node tests/shares-ui.test.js http://127.0.0.1:8787/
```

UI tests need `puppeteer-core` and Chrome. They stub Supabase and do not call the live project. Pass the site URL as the first argument when a file accepts one. The default in those files is `http://127.0.0.1:8787/`.
