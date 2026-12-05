# OverWatch frontends

This folder contains two separate apps:

- `web/` — the web app for the control plane (Vite + React)
- `mobile/` — the Expo app, intended to run in Expo Go

## Web

The web app talks to the control plane, which serves the built copy at `/`
(`scripts/run-local.sh` builds it). For development, run the control plane on
port 8000, then:

```sh
cd frontend/web
npm install
npm run dev   # proxies /api to http://127.0.0.1:8000
```

## Mobile (Expo Go)

```sh
cd frontend/mobile
npm install
npm start
```

Stop any existing Expo server first (`Ctrl+C`). Run `npm start` from `frontend/mobile`; it clears Metro's cache and starts the `OverWatch` app over LAN. Scan the **new QR code** with Expo Go (don't reopen an older entry in Development Sessions). If your phone can't connect over the same Wi-Fi, run `npm run start:tunnel` from `frontend/mobile` instead. In Expo Go, choose **Scan QR code** and reload after the new bundle opens.

The mobile app still uses local mock data and is not connected to a backend.
