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

## Before deployment

The requested default admin password is intentionally convenient for local setup, not safe for a public deployment. Configure a unique `ADMIN_PASSWORD` before first start, use HTTPS, set `NODE_ENV=production` so session cookies are marked `Secure`, and back up the `data` directory. This starter is designed for a single Node.js process; sessions are kept in memory and will end when the server restarts.

The supplied event dates (September 5–6, 2026) have passed. The supplied timeline also lists three separate milestones on August 1. Verify and update the dates in `public/index.html` before using this for a future edition.
