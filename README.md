# Dharti Agri Rentals — Equipment Rental Management System

An end-to-end, full-stack agriculture equipment rental management platform replacing phone calls, diaries, paper slips, and the khata credit book for **Dharti Agri Rentals** (serving 1,200 small farmers across 40 villages near Indore).

Built with **React + Vite + Tailwind CSS**, **Express**, and a dual **Supabase (PostgreSQL) / SQLite** database layer.

## Portals & Roles

- **Owner / Admin (`/admin`)**: Today / Week / Season profitability dashboard, revenue vs. cost per machine chart, idle time tracking, dues grouped by village (with CSV export), fleet master (8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers), operator payroll, tractor/harvester loan EMIs, 40% govt subsidy claim tracking, 0% GST billing & Khata reminders, configurable local bigha-to-acre factor, and Harvest-to-Mandi credit dates.
- **Operations Manager (`/manager`)**: Omnichannel booking intake (phone calls, missed-call callbacks, Hindi WhatsApp voice-note drafts, bulk/Sarpanch group bookings), fair FIFO queue, **hard double-booking lock** with village travel-time buffers, availability calendar with **weather-aware rain alerts & bulk Hindi rescheduling**, **auto-bundled Straw Reaper** after Combine Harvester bookings, farmer CRM & saved fields in acres, small-tool inventory (sprayers & water pumps) with printable **waterproof QR stickers** and automated **₹1,000 security deposit refund/deduction settlement**, engine-hour preventive maintenance, breakdowns, and low-stock spare alerts.
- **Field Operator (`/operator`)**: Mobile-first app with **offline-first queue & auto-sync**, start/end engine hour meters, idle/stuck hour deduction, actual area covered, finished-field photo capture, **digital farmer signature pad**, diesel fuel ledger, one-tap breakdown alert (alerts mechanic + notifies waiting farmers in Hindi), and hours/payroll history.
- **Farmer / Customer (`/customer`)**: Mobile-friendly Hindi/English portal to book equipment using saved fields, live queue ETA links, small tool catalog & rental requests, consolidated **0% GST bills** with UPI/Cash payments, and Hindi WhatsApp/SMS message inbox.
- **Public Live Queue Tracker (`/track/:token`)**: Shareable link showing queue position, assigned machine/operator, ETA, weather warnings, and Hindi confirmation message.

## Default Pricing (0% GST Exempt)

| Equipment / Service | Default Rate | Unit | Notes |
| --- | --- | --- | --- |
| Tractor + Rotavator | ₹1,000 | Per Hour | Includes operator & diesel |
| Seed Drill | ₹900 | Per Acre | Pulled by tractor + operator |
| Combine Harvester | ₹2,000 | Per Acre | Includes operator; auto-bundles Straw Reaper |
| Straw Reaper | ₹800 | Per Acre | Prevents stubble burning fines |
| Small Tools (Sprayers / Pumps) | ₹300 | Per Day | ₹1,000 refundable security deposit |

## Quick Start (Local — SQLite out of the box)

```bash
npm install
npm run seed   # seeds Indore demo dataset
npm run build  # builds React frontend into dist/
npm start      # starts API + frontend at http://localhost:5000
```

For hot-reload development (`:5173` frontend + `:5000` API):
```bash
npm run dev
```

### Demo Accounts (password: `dharti123`)
| Role | Mobile |
| --- | --- |
| Owner / Admin | `9826000001` |
| Operations Manager | `9826000002` |
| Field Operator | `9826000101` |
| Farmer / Customer | `9826000201` |

## Connecting Supabase (PostgreSQL)

1. Copy `.env.example` to `.env`.
2. Paste your Supabase PostgreSQL URI into `DATABASE_URL`.
3. Run [`supabase/schema.sql`](./supabase/schema.sql) in the Supabase SQL Editor (creates 22 tables, indexes, and RLS policies), or let `npm start` auto-initialize on boot.
4. Optional: Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET` to upload field photos and signatures to Supabase Storage.

See [`supabase/README.md`](./supabase/README.md) for full details.
