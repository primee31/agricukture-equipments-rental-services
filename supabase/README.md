# Supabase (PostgreSQL) Setup Guide — Dharti Agri Rentals

This application is **fully compatible with Supabase (PostgreSQL)** AND includes an automatic local **SQLite** fallback for instant offline development.

## Quick Connect to Supabase (3 Steps)

1. **Create a Supabase project** at https://supabase.com/dashboard.
2. **Copy your PostgreSQL connection string**:
   - Go to **Project Settings → Database → Connection string → URI** (use **Session pooler** on port `5432` for IPv4 compatibility).
   - Copy `.env.example` to `.env` and paste it as `DATABASE_URL`:
     ```env
     DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
     DATABASE_SSL=true
     ```
3. **Run the server (or SQL Editor)**:
   - Either paste [`supabase/schema.sql`](./schema.sql) into the **Supabase SQL Editor** and click **Run** (recommended — also configures indexes & Row Level Security),
   - OR simply run `npm start` / `npm run dev` — the backend automatically creates any missing tables and seeds realistic Indore demo data on first boot!
   - To reset & re-seed the connected database (Supabase or SQLite), run:
     ```bash
     npm run seed
     ```

## Optional: Supabase Storage for Field Photos & Farmer Signatures

By default, photos and signatures upload to `server/uploads/`. If you want them persisted in **Supabase Storage** (recommended for stateless deployments):

1. Create a **Public** bucket named `dharti-uploads` in **Supabase → Storage**.
2. Set these in `.env`:
   ```env
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
   SUPABASE_STORAGE_BUCKET=dharti-uploads
   ```
The backend will automatically upload field photos, small-tool condition photos, and digital farmer signatures to Supabase Storage and store the public URLs in PostgreSQL!

## How the Dual-DB Adapter Works

- Located in [`server/db.js`](../server/db.js)
- When `DATABASE_URL` is present: uses `pg` connection pool with automatic `?` → `$1, $2, ...` parameter translation, SSL enabled for Supabase, `NUMERIC`/`BIGINT` parsed as JS numbers, and `RETURNING id` for inserts.
- When `DATABASE_URL` is empty: uses Node's built-in `node:sqlite` (`server/dharti.db`).
- All SQL queries across `server/` are written in portable ANSI/PostgreSQL-compatible SQL.
