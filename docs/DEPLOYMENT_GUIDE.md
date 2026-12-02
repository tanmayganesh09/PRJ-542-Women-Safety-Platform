# PRJ 542 — Production Deployment Guide

## 1. Database (MongoDB Atlas)
1. Create a free M0 cluster in MongoDB Atlas.
2. Create a database user and allow network access from your backend host (e.g. Render/Railway outbound IPs or `0.0.0.0/0` with strong credentials).
3. Copy the connection string (`mongodb+srv://...`) as `MONGODB_URI`.

## 2. Backend (Render / Railway — Persistent Node.js Process)
- **Root Directory:** `backend`
- **Build Command:** `npm ci`
- **Start Command:** `npm start`
- **Health Check:** `/health`
- **Environment Variables:**
  - `PORT=5005`
  - `MONGODB_URI=<your-atlas-uri>`
  - `ALLOWED_ORIGINS=https://<your-vercel-app>.vercel.app`
  - `ENABLE_SUBNET_SCAN=false`

## 3. Frontend (Vercel)
- **Root Directory:** `frontend/frontend`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variables:**
  - `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com`

## 4. Android PWA Installation
- Open the deployed HTTPS Vercel URL in **Android Chrome**.
- Tap **Menu (⋮) → Install app** (or **Add to Home screen**) to install the PWA.
- Camera, Geolocation, and `sms:` URI handoff work natively over HTTPS on Android Chrome.
