# RoadGuard

RoadGuard is a static web frontend for civic complaint reporting, municipal repair evidence, citizen verification, and city-scoped community updates.

## Architecture

- Frontend: vanilla HTML, CSS, and JavaScript in `static/`.
- Authentication, database, row-level security, and private evidence storage: Supabase.
- Browser client: Supabase JS v2 CDN with the public publishable key in `static/supabase-client.js`.
- API compatibility layer: `static/supabase-api.js`; it preserves the existing UI's `/api/*` contract while using Supabase directly.
- Evidence bucket: private `complaint-proofs` (30 MB maximum; image and video MIME types only).

Never put a Supabase service-role or secret key in browser code, GitHub, or Netlify environment variables used by the frontend. The publishable key is designed to be public; RLS is the security boundary.

## Local preview

The frontend expects root-relative `/static/*` paths. From the repository root, run any static file server that serves the repository root and rewrites `/` to `/static/index.html`. The included `netlify.toml` provides that rewrite for Netlify.

## Netlify deployment

1. Import this repository in Netlify.
2. Select the `supabase-migration` branch while validating the migration.
3. Leave the build command empty.
4. Set the publish directory to `.`.
5. Deploy the static site. `netlify.toml` routes the root URL to `/static/index.html`.

Do not merge this branch into `main` until the authentication and end-to-end checks below pass.

## Supabase

Project URL: `https://oripgipqrmertgzuanjm.supabase.co`

The current Supabase project has the schema, RLS, helper functions, triggers, and private storage bucket already applied. Incremental changes are recorded under `supabase/migrations/`.

**Migration provenance note:** the initial schema and the first city-access/security migrations were applied to the hosted project before the migration files were added to this branch. Their SQL source is not yet present in this repository. Therefore this folder is not currently a complete fresh-project bootstrap history. Do not point a brand-new Supabase project at these incremental files and assume they create the entire database. Preserve the hosted project's existing schema; a complete baseline snapshot must be added before treating this repository as a reproducible fresh install.

Authorization helper functions used by RLS are stored in the non-API `private` schema; authenticated users receive only the schema/function privileges needed for policy evaluation. Keep `private` out of Supabase's exposed API schemas. The Security Advisor security findings were rechecked after this change and returned no findings.\n\nMunicipal registrations are created as pending (`approved = false`). An authorised project administrator must approve them in the Supabase dashboard/SQL editor after verifying the organisation and city. Never expose an approval endpoint to ordinary browser users.

## Complaint lifecycle

1. Citizen submits a complaint and optional original evidence.
2. Approved municipal staff in the same city can review the complaint and upload before/after evidence.
3. Uploading after-repair evidence moves the complaint to `Resolved – Awaiting Citizen Verification`.
4. The citizen chooses Completely Solved, Partially Solved, or Not Solved.
5. Completely Solved closes the complaint; the other outcomes reopen it.
6. An after-proof automatically publishes the repair in the same-city Community Feed. Citizen reactions and comments are optional and do not gate publication.

Complaint status changes and history entries are database-triggered. Notifications are generated server-side for new complaints and status changes.

## Validation checklist

Before production:
- Create one citizen and one municipal test account in the same test city.
- Approve the municipal account using an administrator-controlled process.
- Sign in as citizen, submit a complaint with a photo and confirm the complaint appears only in the citizen's list and authorised municipal queue.
- Sign in as municipal, upload before and after proof, and confirm the citizen receives a notification and can see the proof.
- Confirm a same-city citizen sees the repair in Community Feed; a different-city citizen does not.
- Test all three verification outcomes, including reopening and uploading a second repair proof.
- Test comments, reactions, notification read state, language preference, and sign-out.
- Confirm a municipal account cannot access another city's complaints or change its own role, approval state, or city.
- Check Supabase Security Advisor and browser console/network logs.

## Legacy Flask files

`app.py`, `requirements.txt`, and `seed_demo.py` are retained for reference and rollback during migration. The Netlify static deployment does not run the Flask/SQLite backend. Do not remove the legacy files until the Supabase frontend has passed the full test checklist.
