=== UploadFit - Client-Side Image Resizer ===
Contributors: jcianci12
Tags: upload, image, resize, downsample, media
Requires at least: 5.8
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 1.0.6
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Downsamples large images in the browser before upload, so files always fit your WordPress media upload limit. No server-side image processing.

== Description ==

WordPress rejects uploads that exceed the server upload limit (`upload_max_filesize` / `post_max_size`). Most resize plugins fix this server-side with PHP and GD, which costs CPU and needs the image toolchain configured correctly.

Client-Side Image Resizer works differently. It reads the real upload limit from your server, then downsamples oversized images in the browser with canvas **before the file is uploaded**. The server only ever receives a file it can accept.

* Reads the actual PHP upload limit (`upload_max_filesize` / `post_max_size`) directly — no manual size guessing.
* Only touches images larger than the limit. Small files upload untouched.
* Never upscales. Only shrinks dimensions or lowers JPEG/WebP quality.
* Preserves PNG transparency. Non-image files pass through untouched.
* Works in the post editor (block + classic), media library, and customizer uploads.
* No server-side image processing at all.

== Installation ==

1. Upload the plugin folder to `/wp-content/plugins/`, or install the zip via Plugins → Add New → Upload Plugin.
2. Activate the plugin.
3. Optional: adjust Settings → Image Resizer (quality, safety margin, minimum dimension).

== Frequently Asked Questions ==

= Which screens does this cover? =

The post editor (including the block editor), the media library, the legacy media pages, and customizer uploads. The script intercepts the lowest-level upload funnels: `window.fetch` (REST uploads) and the plupload uploader constructor (media modal).

== Screenshots ==

1. Settings page (Settings -> Image Resizer)

= What happens when an image cannot be shrunk enough? =

The original file is passed through unchanged. WordPress shows its normal "file exceeds the limit" error for that file.

= Does it convert PNG files to JPEG? =

No. The format is kept. PNG ignores quality settings, so large PNG files are shrunk by reducing dimensions only.

= Does it work when JavaScript is disabled? =

No. This is a client-side plugin by design. The browser uploader fallback (no JavaScript) is not intercepted.

== Changelog ==

= 1.0.6 =
* Fix: read the real PHP upload limit (upload_max_filesize / post_max_size) instead of wp_max_upload_size(). Plugins can filter upload_size_limit cosmetically (e.g. wp-maximum-upload-file-size) while PHP still rejects larger files. Override via the csir_max_upload_size filter.

= 1.0.5 =
* Fix: load the script in the page head so the fetch patch runs before Gutenberg's bundle captures window.fetch. Bundled apiFetch keeps a closure reference, so patching fetch after page load missed block editor uploads.

= 1.0.4 =
* Fix: patch window.fetch instead of wp.apiFetch. Gutenberg bundles its own apiFetch, so the global patch missed block editor uploads. fetch is the common funnel for both.

= 1.0.3 =
* Add: patch wp.apiFetch so Gutenberg block editor uploads (REST POST wp/v2/media) are resized too. The block editor uploads via REST, not plupload.

= 1.0.2 =
* Fix: WP 6.8 defines plupload addFile as an instance method. Wrap the plupload.Uploader constructor and patch each instance.

= 1.0.1 =
* Fix: patch plupload addFile directly (WP 6.3+ removed the old wp.Uploader upload method).

= 1.0.0 =
* Initial release.
