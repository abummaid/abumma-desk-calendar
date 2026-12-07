# Abumma Desk Calendar

Public homepage and admin content dashboard for Abumma Desk Calendar 2027, built with Next.js App Router, TypeScript, Tailwind CSS, and Supabase.

## Requirements

- Node.js 20 or later
- A Supabase project with the migrations in `supabase/migrations/` applied

## Environment variables

Copy `.env.example` to `.env.local` and fill in the values from your Supabase project dashboard:

```
NEXT_PUBLIC_SUPABASE_URL=        # Your Supabase project URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=   # Your Supabase publishable (anon) key
```

`.env.local` is ignored by Git and should never be committed. Never force-add this file to the repository.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the public homepage.

## Admin dashboard

The admin dashboard is at [http://localhost:3000/admin](http://localhost:3000/admin).

Authentication uses Supabase Auth (email and password). To grant admin access:

1. Create a user account in the Supabase Authentication dashboard.
2. Add that user's UUID to the `public.admin_users` table using the Supabase SQL Editor.

The `is_abumma_admin()` RPC enforces membership on every admin request. No application-level bypass exists.

## Database migrations

Migrations are in `supabase/migrations/`. Apply them in order using the Supabase SQL Editor or the Supabase CLI before running the application.

| File | Purpose |
|---|---|
| `001_initial_schema.sql` | Tables, RLS policies, Storage bucket, seed data |
| `002_add_preview_columns.sql` | Watermark preview path columns |
| `004_publish_design_rpc.sql` | `publish_design_with_previews()` RPC |

## Checks

```bash
npm run lint
npm run build
```

## Deploy to Netlify

1. Push the repository to GitHub.
2. Connect the GitHub repository to a new Netlify site.
3. Netlify auto-detects Next.js — no `netlify.toml` is required.
4. Set the following environment variables in the Netlify dashboard under **Site configuration → Environment variables**:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
5. After the first deploy, update **Site URL** and **Redirect URLs** in the Supabase Authentication dashboard to match your Netlify domain.
