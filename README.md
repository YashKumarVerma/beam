# Beam

Send files from your laptop to your phone with one scan. Drop or paste a file into the page, scan the QR code with your phone camera, and it downloads over your Wi-Fi. Nothing leaves your network.

![Beam with files ready to scan](docs/files.png)

<details>
<summary>Empty state</summary>

![Beam empty state](docs/empty.png)

</details>

## Run

Needs Go 1.22+ and Node 20+.

```sh
npm install
npm start
```

Open http://localhost:4321 on the laptop. Your phone must be on the same Wi-Fi.

`npm start` builds the React UI into `dist/`, which the Go server embeds, then runs the server. Uploaded files live in `uploads/`.

| Env | Default | |
| --- | --- | --- |
| `PORT` | `4321` | Port to listen on |
| `HOST` | auto-detected LAN IP | Address the QR codes point at |

## How it works

- **Laptop only:** the UI, file list, uploads and deletes answer only to `localhost`.
- **Phone:** downloads a file at `/f/<id>`, where the id is 11 random characters, so links can't be guessed. Range requests work, so interrupted downloads resume.
- **Thumbnails:** shown for raster images (png, jpg, gif, webp, avif, bmp).

Traffic is plain HTTP on your local network, so avoid untrusted Wi-Fi.

## Stack

Go standard library server, React + Vite + Tailwind + shadcn/ui frontend, `qrcode.react` for QR codes.
