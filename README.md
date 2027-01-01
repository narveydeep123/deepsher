# deepu sher

Web video calling & live annotation canvas application — built with **React (Vite) + Tailwind CSS**, **Node.js + Express + Socket.IO**, and native **WebRTC Mesh**.

## Features

- **Home (`/`)**
  - Clean dark card (`deepu sher` / `Join with your name`), segmented tabs (`Start call` | `Join room`).
  - Name validation (`Please enter your name without numbers.`).
  - Profile photo uploader with interactive drag/pan & zoom crop modal (`Adjust profile photo`). Required to host, optional to join.
  - Room ID lookup via `/api/rooms/:roomId` before joining.
- **Host Lobby (`/host`)**
  - Top-right `Participants` slide-over drawer with waiting-room approval (`Allow` / `Decline`).
  - Square camera preview with avatar fallback and live mic/cam circular buttons.
  - Camera & Microphone selectors + **Meeting duration** radio pills (`1 hour`, `2 hours`, `3 hours`).
  - Copyable invite link (`/join/<ROOM_ID>`) and `Start Call` button.
- **Active Call Room**
  - Top header with `ROOM ID` copy button, green live indicator + countdown timer, zoom controls (`50%`–`200%`), `Hide`/`Show` toolbar toggle, `+ Image` library button, `Participants` drawer, and 3-dot `Audio & camera` settings modal.
  - **4 Synced Call Modes** (*Changes for everyone*):
    - **Video only** — Centered responsive square video tiles with green active-speaker border and frosted bottom-left name/mic chip.
    - **Explain** — 5-page white interactive annotation canvas (`Undo`/`Redo`, `1/5` stepper, `Erase All`, `Draw` tools: Select, Hand, Pen, Eraser, Arrow, Text, Rectangle, Note, Image, 3 stroke widths, 7 colors + custom picker, Export PNG/JPEG).
    - **Letterhead** — Upload an A4 portrait letterhead and annotate across 5 synced pages on top of it.
    - **Image Board** — Display and annotate images saved in your device's **Images** library (up to 10 images via IndexedDB, prev/next slide steppers).
  - Bottom footer with 5 icon-above-label controls: `Mute`/`Unmute`, `Start Video`/`Stop Video`, `Call mode` selector popover, `More` popover (`Audio & camera`, `Copy join link`), and red `End` pill with confirmation dialog.
- **Invite Link & Resume (`/join/:roomId`)**
  - Supports host session resume with live `Time remaining` card.
  - Supports guest knock-to-join waiting room approval.

## Run Locally

Requires **Node.js 18+** (Node.js 20 LTS recommended).

```bash
npm install
npm run build
npm start
# Open http://localhost:3000
```

For hot-reload development:
```bash
npm run dev
```

## Instant Free Public HTTPS URL (Cloudflare Tunnel)

```bash
# macOS / Linux
./start-public.sh --tunnel

# Windows PowerShell
.\start-public.ps1 -Tunnel
```

## Deploy Free on Render.com

Push this repository to GitHub and deploy using the included [`render.yaml`](./render.yaml) blueprint. Optional `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` environment variables can be added in the Render Dashboard for strict mobile/corporate NATs.
