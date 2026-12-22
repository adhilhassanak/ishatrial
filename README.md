# Startathon Participant Portal

A server-backed application portal for Startathon, with participant registration, admin approval, and participant dashboards. The public page includes the event information provided for the September 5–6, 2026 edition. It uses only Node.js built-ins and stores account records in `data/users.json`.

## Run locally

1. Install Node.js 20 or newer.
2. Run `npm start`.
3. Open http://localhost:3000.

On the first start, an admin account is created with:

- Email: `isha@gmail.com`
- Password: `Isha@123`

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before the first start to seed a different admin credential. The admin account is only seeded when it does not already exist. To change the password of an existing account, update the account through an account-management feature rather than deleting stored user data.

Participants can apply, but their dashboard remains inaccessible until an admin approves them. Admins can approve, decline, or revoke participant access from the review panel.

## Deploy to Vercel

The site is served as static files, while the `/api/*` endpoints run as Vercel Functions. Participant records must use persistent Redis storage; Vercel's temporary function filesystem is not used.

1. In Vercel, choose **Add New → Project** and import `adhilhassanak/ishatrial`.
2. Attach an Upstash Redis database using the Vercel Marketplace, or add `KV_REST_API_URL` and `KV_REST_API_TOKEN` (alternatively `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) to the Vercel project's environment variables.
3. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `SESSION_SECRET` in Vercel. Use a unique admin password and a long random session secret. Admin credentials are checked on the server from these environment variables, so admin sign-in and opening the dashboard do not read participant records. Participant records are fetched only after choosing **Load registrations**. [`.env.example`](./.env.example) lists the required variable names; never commit actual secrets.
4. Redeploy after adding or changing environment variables.

Until Redis is configured, the public landing page still works, but API requests return a setup error and registration/login are unavailable.

## Before deployment

The requested default admin password is intentionally convenient for local setup, not safe for a public deployment. Configure a unique `ADMIN_PASSWORD` before first start, use HTTPS, and back up the local `data` directory. Locally, sessions are kept in memory and end when the server restarts. On Vercel, sessions are signed and stored in secure cookies.

The supplied event dates (September 5–6, 2026) have passed. The supplied timeline also lists three separate milestones on August 1. Verify and update the dates in `public/index.html` before using this for a future edition.
