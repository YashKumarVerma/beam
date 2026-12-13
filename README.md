# Beam

Send files from your laptop to your phone with one scan. Drop or paste files into the page, or pass a folder to offer its files. Point your phone camera at the QR code and the file downloads over your Wi-Fi. Nothing leaves your network.

![Beam with files ready to scan](docs/files.png)

## Run

No install needed, just Node 20+:

```sh
npx beam-qr
```

Beam opens in your browser. Drop a file in and scan its QR code; your phone must be on the same Wi-Fi.

To also offer files that are already on disk, pass a folder. Nothing on disk is shared unless you do this:

```sh
npx beam-qr .            # the current folder
npx beam-qr ~/Downloads  # any folder
```

Folder files are served from where they are, never copied.

Or install it once with `npm i -g beam-qr` and run `beam`.

```
beam-qr [FOLDER] [--port N] [--dir PATH] [--no-open]

  FOLDER       also offer this folder's files for download
  --port N     port to listen on (default 4321, or PORT env; moves up if taken)
  --dir PATH   where dropped files are stored (default: system temp dir)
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

- **Folder files:** top-level files only. Hidden files, subfolders and symlinks are skipped, and Beam never deletes them. Lists up to 1,000 files.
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
