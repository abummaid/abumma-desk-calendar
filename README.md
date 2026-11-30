# Abumma Desk Calendar

Homepage and lightweight content dashboard built with Next.js App Router, TypeScript, and Tailwind CSS.

## Run locally

```bash
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000) for the public homepage and [http://localhost:3000/admin](http://localhost:3000/admin) for the content dashboard.

## Content dashboard

Editable site copy and Design A–J titles/descriptions are seeded into the local SQLite database at `data/abumma.sqlite` the first time the site runs. Changes made through `/admin` are saved there and read by the public homepage on the next request.

The dashboard password is set by `ABUMMA_ADMIN_PASSWORD` in `.env.local`. A random local password is generated for this workspace. `.env.local` is ignored by Git. Use `.env.example` as a template if setting up another copy of the project.

The database uses Node.js's built-in `node:sqlite` module and does not require an extra package. Keep the local database file private and back it up if you need to preserve edits.

## Checks

```bash
npm.cmd run lint
npm.cmd run build
```
