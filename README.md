# UploadFit - Client-Side Image Resizer

Downsamples large images **in the browser** before they upload, so files always fit your server's real upload limit. Zero server-side image processing.

WordPress rejects uploads over `upload_max_filesize` / `post_max_size`. Most resize plugins fix this server-side with PHP and GD — which costs CPU and needs the image toolchain configured. UploadFit instead reads the **real** PHP limit and re-encodes oversized images on a canvas, iteratively shrinking them until they fit, **before the file ever leaves the browser**.

**Status: submitted to WordPress.org, awaiting review** — https://wordpress.org/plugins/uploadfit-client-side-image-resizer/

## Features

- Reads the actual PHP upload limit (`upload_max_filesize` / `post_max_size`) — immune to plugins that cosmetically inflate `wp_max_upload_size()` (override via the `csir_max_upload_size` filter)
- Only touches images larger than the limit. Small files upload untouched. Never upscales
- Preserves PNG transparency (PNG shrinks by dimensions only)
- Works in the block editor, classic editor, media library, and customizer uploads
- No server-side image processing at all

## Installation

1. Upload the plugin folder to `/wp-content/plugins/`, or install the zip via Plugins → Add New → Upload Plugin
2. Activate the plugin
3. Optional: Settings → Image Resizer (quality, safety margin, minimum dimension)

## How it works

The script loads in the page head and intercepts the lowest-level upload funnels:

- `window.fetch` — Gutenberg's bundled apiFetch funnels through it (must be patched before the bundle captures fetch, hence the head load)
- `window.wp.apiFetch` — classic editor scripts
- `plupload.Uploader` constructor — the media modal uploader (WP 6.8 defines `addFile` as an instance method, so the constructor is wrapped)

Oversized images are decoded (`createImageBitmap`, EXIF orientation honored), re-encoded on canvas, and shrunk in a loop — quality −8%/step for JPEG/WebP, then dimensions ×0.88 — until the blob fits `limit × safetyMargin` (default 95%).

## Requirements

- WordPress 5.8+
- PHP 7.4+
- A modern browser (Canvas API, `fetch`, `Promise`)

## Development

```
client-side-image-resizer.php   # hooks, settings, real limit -> JS
assets/js/client-side-image-resizer.js  # canvas downsample + fetch/apiFetch/plupload patches
uninstall.php                   # removes the option on delete
```

Tested with the Plugin Check (PCP) plugin — no errors.

## License

GPL-2.0-or-later. See [LICENSE](LICENSE).
