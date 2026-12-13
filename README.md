# Beam

Send files from your laptop to your phone with one scan. Drop or paste a file into the page, point your phone camera at the QR code, and it downloads over your Wi-Fi. Nothing leaves your network.

![Beam with files ready to scan](docs/files.png)

## Run

No install needed, just Node 20+:

```sh
npx github:YashKumarVerma/beam
```

Beam opens in your browser. Your phone must be on the same Wi-Fi.

The first run downloads and builds the UI, so it takes a minute; later runs start straight away.

```
beam [--port N] [--dir PATH] [--no-open]

  --port N     port to listen on (default 4321, or PORT env; moves up if taken)
  --dir PATH   where shared files are stored (default: system temp dir)
  --no-open    don't open the browser
  HOST env     address the QR codes point at (default: auto-detected LAN IP)
```

<table>
<tr>
<td width="62%"><img src="docs/empty.png" alt="Beam empty state"></td>
<td><img src="docs/mobile.png" alt="Beam on a narrow screen"></td>
</tr>
</table>

## How it works

- **Laptop only:** the UI, file list, thumbnails, uploads and deletes answer only to `localhost`.
- **Phone:** downloads a file at `/f/<id>`, where the id is 11 random characters, so links can't be guessed. Range requests work, so interrupted downloads resume.
- **Thumbnails:** shown for raster images (png, jpg, gif, webp, avif, bmp).
- **Server:** a single file, `bin/beam.js`, using only the Node standard library. No runtime dependencies.

Traffic is plain HTTP on your local network, so avoid untrusted Wi-Fi.

## Develop

```sh
npm install
npm start        # build the UI and run the server
npm run dev      # Vite dev server on :5173, proxying the API to :4321
```

React + Vite frontend with plain CSS, `qrcode.react` for QR codes.
