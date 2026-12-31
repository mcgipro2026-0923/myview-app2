# MyView — Wireless Screen Mirroring & Multi-Viewer Broadcast Studio

Cross-platform PC & mobile PWA for wireless screen mirroring, camera casting, multi-viewer watch rooms with viewer cameras & audio, synchronized whiteboard annotations, and instant captures.

## Deploy Free on Render (No Credit Card Required)
1. Upload the files inside this folder to a GitHub repository.
2. Go to [render.com](https://render.com), click **New +** -> **Blueprint** (or **Web Service**) and connect your GitHub repository.
3. Render automatically reads `render.yaml` (`npm install && npm run build`, `npm start`, `NODE_ENV=production`, Node 22).
4. Once live, open the generated `https://...onrender.com` URL on your PC and phones!

## Run Locally on PC (WiFi / Hotspot)
```bash
npm install
npm run build
npm start
```
Then open `http://localhost:3000` on your PC and scan the QR code from your phone on the same WiFi/Hotspot.
