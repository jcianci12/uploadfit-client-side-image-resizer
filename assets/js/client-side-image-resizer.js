/* global wp, csirResizerSettings */
/**
 * Client-Side Image Resizer.
 *
 * Intercepts files before they reach the WordPress media uploader
 * (plupload addFile) and downsamples oversized images in the browser using
 * canvas. No server-side image processing is involved.
 */
( function () {
	'use strict';

	if ( typeof window === 'undefined' || typeof window.wp === 'undefined' ) {
		return;
	}

	var MAX_ITERATIONS = 15;
	var QUALITY_FLOOR = 0.5;

	/**
	 * Active settings object, or null when disabled.
	 */
	function getSettings() {
		var s = window.csirResizerSettings;

		if ( ! s || ! s.enabled ) {
			return null;
		}

		return s;
	}

	/**
	 * Unwrap a plupload file to its native File when possible.
	 */
	function getNativeFile( file ) {
		if ( file && typeof file.getNative === 'function' ) {
			return file.getNative();
		}

		return file;
	}

	function isImage( file ) {
		return !! file && typeof file.type === 'string' && file.type.indexOf( 'image/' ) === 0;
	}

	function getMaxBytes() {
		var s = getSettings();

		if ( ! s || ! s.maxUploadSize ) {
			return 0;
		}

		var margin = ( typeof s.safetyMargin === 'number' && s.safetyMargin > 0 ) ? s.safetyMargin : 95;

		return Math.floor( s.maxUploadSize * ( margin / 100 ) );
	}

	function getMinDimension() {
		var s = getSettings();

		if ( s && s.minDimension ) {
			return s.minDimension;
		}

		return 100;
	}

	function getMaxQuality() {
		var s = getSettings();
		var q = ( s && s.maxQuality ) ? s.maxQuality : 0.82;

		return Math.min( 0.95, Math.max( 0.5, q ) );
	}

	/**
	 * Decode a file into a drawable bitmap. Honors EXIF orientation.
	 */
	function loadBitmap( file ) {
		if ( typeof window.createImageBitmap === 'function' ) {
			return window.createImageBitmap( file, { imageOrientation: 'from-image' } );
		}

		return new Promise( function ( resolve, reject ) {
			var url = window.URL.createObjectURL( file );
			var img = new Image();

			img.onload = function () {
				window.URL.revokeObjectURL( url );
				resolve( img );
			};

			img.onerror = function () {
				window.URL.revokeObjectURL( url );
				reject( new Error( 'image decode failed' ) );
			};

			img.src = url;
		} );
	}

	/**
	 * Keep the original format where the browser can re-encode it.
	 */
	function pickFormat( mime ) {
		if ( mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp' ) {
			return mime;
		}

		return 'image/jpeg';
	}

	/**
	 * Draw the source onto a canvas of the given size and return a blob.
	 */
	function canvasToBlob( source, width, height, format, quality ) {
		var canvas = document.createElement( 'canvas' );
		var ctx;

		canvas.width = width;
		canvas.height = height;
		ctx = canvas.getContext( '2d' );

		if ( format === 'image/jpeg' ) {
			ctx.fillStyle = '#ffffff';
			ctx.fillRect( 0, 0, width, height );
		}

		ctx.drawImage( source, 0, 0, width, height );

		return new Promise( function ( resolve, reject ) {
			try {
				canvas.toBlob( function ( blob ) {
					if ( blob ) {
						resolve( blob );
					} else {
						reject( new Error( 'toBlob failed' ) );
					}
				}, format, quality );
			} catch ( err ) {
				reject( err );
			}
		} );
	}

	/**
	 * Wrap a blob as a File that keeps the original filename.
	 */
	function makeFile( blob, original ) {
		var name = ( original && original.name ) ? original.name : 'image';

		if ( typeof window.File === 'function' ) {
			try {
				return new window.File( [ blob ], name, { type: blob.type } );
			} catch ( e ) {
				// Fall through to the blob with a name property.
			}
		}

		blob.name = name;

		return blob;
	}

	/**
	 * Downsample the image until the encoded blob fits the upload limit.
	 *
	 * Returns the resized File on success, or the original file when the
	 * image cannot be shrunk enough (or something fails).
	 */
	function resizeToFit( file ) {
		if ( ! isImage( file ) ) {
			return Promise.resolve( file );
		}

		var limit = getMaxBytes();

		if ( limit <= 0 || file.size <= limit ) {
			return Promise.resolve( file );
		}

		var nativeFile = getNativeFile( file );

		return loadBitmap( nativeFile )
			.then( function ( source ) {
				var format = pickFormat( nativeFile.type || file.type );
				var minDim = getMinDimension();
				var width = source.width || source.naturalWidth || 1;
				var height = source.height || source.naturalHeight || 1;

				if ( ! width || ! height ) {
					return file;
				}

				var density = file.size / ( width * height );
				var targetPixels = limit / Math.max( density, 0.05 );
				var scale = 1;

				if ( targetPixels < width * height ) {
					scale = Math.sqrt( targetPixels / ( width * height ) );
				}

				var quality = getMaxQuality();
				var result = file;

				return reduceSize( source, width, height, format, limit, minDim, scale, quality )
					.then( function ( blob ) {
						if ( blob ) {
							result = makeFile( blob, file );
						}

						return result;
					} );
			} )
			.catch( function () {
				return file;
			} );
	}

	/**
	 * Iteratively re-encode smaller until the blob fits the limit.
	 *
	 * @returns {Promise<Blob|null>} Fitted blob, or null when impossible.
	 */
	function reduceSize( source, width, height, format, limit, minDim, scale, quality ) {
		var iteration = 0;

		function step() {
			var w = Math.max( 1, Math.round( width * scale ) );
			var h = Math.max( 1, Math.round( height * scale ) );

			return canvasToBlob( source, w, h, format, quality ).then( function ( blob ) {
				if ( blob.size <= limit ) {
					return blob;
				}

				if ( w <= minDim || h <= minDim || iteration >= MAX_ITERATIONS ) {
					return null;
				}

				// PNG ignores the quality parameter, so shrink dimensions.
				// JPEG / WebP exhaust quality first, then shrink dimensions.
				if ( format === 'image/png' || quality <= QUALITY_FLOOR ) {
					scale *= 0.88;
				} else {
					quality -= 0.08;
				}

				iteration += 1;

				return step();
			} );
		}

		return step();
	}

	/**
	 * Wrap the plupload.Uploader constructor so every media upload passes
	 * through the resizer first.
	 *
	 * WP 6.3+ media views call `pluploadInstance.addFile( files )` directly.
	 * Older WP funnels files through `wp.Uploader.prototype.upload`, which
	 * itself calls plupload's addFile. Modern WP (6.8) defines addFile as an
	 * instance method (plupload.Uploader.prototype is only moxie's
	 * EventTarget), so the constructor is the reliable interception point.
	 */
	function patchUploader() {
		if ( ! window.plupload || typeof window.plupload.Uploader !== 'function' ) {
			return;
		}

		var OriginalUploader = window.plupload.Uploader;

		if ( OriginalUploader.__csirPatched ) {
			return;
		}

		window.plupload.Uploader = function ( options ) {
			var instance = new OriginalUploader( options );

			if ( instance && typeof instance.addFile === 'function' ) {
				var originalAddFile = instance.addFile;

				instance.addFile = function ( files ) {
					var list = Array.isArray( files ) ? files : [ files ];

					Promise.all( list.map( function ( file ) {
						return Promise.resolve( resizeToFit( file ) );
					} ) ).then( function ( outputs ) {
						originalAddFile.call( instance, outputs );
					} ).catch( function () {
						originalAddFile.call( instance, files );
					} );
				};
			}

			return instance;
		};

		window.plupload.Uploader.prototype = OriginalUploader.prototype;
		window.plupload.Uploader.__csirPatched = true;
	}

	/**
	 * Patch wp.apiFetch so Gutenberg REST media uploads (POST wp/v2/media)
	 * also pass through the resizer. The block editor uploads files via the
	 * REST API, not plupload.
	 */
	function patchApiFetch() {
		if ( ! window.wp || typeof window.wp.apiFetch !== 'function' ) {
			return;
		}

		var original = window.wp.apiFetch;

		window.wp.apiFetch = function ( options ) {
			if (
				options &&
				typeof options === 'object' &&
				typeof options.method === 'string' &&
				typeof options.path === 'string' &&
				options.path.indexOf( 'wp/v2/media' ) !== -1 &&
				typeof window.FormData === 'function' &&
				options.body instanceof window.FormData
			) {
				return processFormData( options.body ).then( function ( body ) {
					return original.call( this, Object.assign( {}, options, { body: body } ) );
				}.bind( this ) );
			}

			return original.apply( this, arguments );
		};
	}

	/**
	 * Resize every File inside a FormData body, preserving other fields.
	 */
	function processFormData( formData ) {
		var entries = [];
		var files = [];

		formData.forEach( function ( value, key ) {
			entries.push( [ key, value ] );

			if ( value instanceof window.File ) {
				files.push( value );
			}
		} );

		if ( ! files.length ) {
			return Promise.resolve( formData );
		}

		return Promise.all( files.map( function ( file ) {
			return Promise.resolve( resizeToFit( file ) );
		} ) ).then( function ( outputs ) {
			var out = new window.FormData();
			var idx = 0;

			entries.forEach( function ( pair ) {
				var key = pair[ 0 ];
				var value = pair[ 1 ];

				if ( value instanceof window.File ) {
					var file = outputs[ idx ] || value;
					out.append( key, file, file.name || value.name );
					idx += 1;
				} else {
					out.append( key, value );
				}
			} );

			return out;
		} );
	}

	/**
	 * Patch window.fetch — the lowest-level REST funnel.
	 *
	 * Gutenberg bundles its own apiFetch instance, so patching
	 * window.wp.apiFetch does not cover block editor uploads. Both the
	 * classic and bundled apiFetch call window.fetch internally with the
	 * REST URL and a FormData body, so this patch catches every
	 * POST /wp/v2/media upload.
	 */
	function patchFetch() {
		if ( typeof window.fetch !== 'function' ) {
			return;
		}

		var original = window.fetch;

		window.fetch = function ( url, options ) {
			if (
				options &&
				typeof options === 'object' &&
				typeof options.method === 'string' &&
				/wp\/v2\/media/.test( String( url ) ) &&
				typeof window.FormData === 'function' &&
				options.body instanceof window.FormData
			) {
				return processFormData( options.body ).then( function ( body ) {
					return original.call( window, url, Object.assign( {}, options, { body: body } ) );
				} );
			}

			return original.apply( window, arguments );
		};
	}

	if ( document.readyState !== 'loading' ) {
		patchUploader();
		patchApiFetch();
		patchFetch();
	} else {
		// Script runs in <head> before Gutenberg loads. Patch fetch and
		// apiFetch NOW so the block editor bundle captures the patched
		// versions instead of the native ones. plupload loads later in the
		// footer, so patch it on DOMContentLoaded.
		patchFetch();
		patchApiFetch();

		document.addEventListener( 'DOMContentLoaded', function () {
			patchUploader();
			patchFetch();
			patchApiFetch();
		} );
	}

	// Exposed for testing and for other plugins.
	window.csirResizer = {
		resizeToFit: resizeToFit,
	};
} )();
