# PRJ 542 — Women Safety Monitoring & Emergency Response Platform (Academic PoC)

An academic proof-of-concept Progressive Web Application (PWA) for personal safety monitoring, manual SOS dispatch, offline-first incident queuing, and real-time incident updates.

## Tech Stack
- **Frontend (`frontend/frontend/`)**: React 19, Vite 8, `socket.io-client`, `idb` (IndexedDB), `lucide-react`
- **Backend (`backend/`)**: Node.js, Express 5, Socket.IO 4, Mongoose 9, `mongodb-memory-server`
- **Optional CV Engine (`cv_engine/`)**: Python, OpenCV (Farnebäck optical flow), Flask

## Windows Setup & Run Instructions

```powershell
# 1. Install dependencies
npm --prefix backend ci
npm --prefix frontend/frontend ci

# 2. Start Backend (http://127.0.0.1:5005)
npm --prefix backend start

# 3. Start Frontend (https://localhost:5173)
npm --prefix frontend/frontend run dev
```

## Verification Commands
```powershell
npm --prefix backend test
npm --prefix frontend/frontend run lint
npm --prefix frontend/frontend run build
```

## Key Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Demo Guide](docs/DEMO_GUIDE.md)
- [Deployment Guide](docs/DEPLOYMENT_GUIDE.md)
- [Test Report](docs/TEST_REPORT.md)
- [Aligned Report Summary](docs/FINAL_REPORT_ALIGNED.md)
