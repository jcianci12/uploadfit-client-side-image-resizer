<?php
/**
 * Plugin Name: UploadFit - Client-Side Image Resizer
 * Plugin URI: https://www.tekonline.com.au/client-side-image-resizer-wordpress-plugin/
 * Description: Downsamples large images in the browser before they upload, so files always fit your WordPress media upload limit. No server-side image processing.
 * Version: 1.0.6
 * Author: TekOnline
 * Author URI: https://www.tekonline.com.au/
 * License: GPL-2.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Requires at least: 5.8
 * Requires PHP: 7.4
 * Text Domain: uploadfit-client-side-image-resizer
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class CSIR_Plugin {

	const VERSION      = '1.0.6';
	const OPTION_KEY   = 'csir_settings';
	const SETTINGS_URL = 'csir-settings';

	/**
	 * Hook everything up.
	 */
	public static function init(): void {
		add_action( 'admin_enqueue_scripts', [ __CLASS__, 'enqueue_upload_scripts' ] );
		add_action( 'admin_menu', [ __CLASS__, 'register_settings_menu' ] );
		add_action( 'admin_init', [ __CLASS__, 'register_settings' ] );
		add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), [ __CLASS__, 'settings_link' ] );
	}

	/**
	 * Default option values.
	 *
	 * @return array
	 */
	public static function defaults(): array {
		return [
			'enabled'       => 1,
			'quality'       => 0.82,
			'safety_margin' => 95,
			'min_dimension' => 100,
		];
	}

	/**
	 * Read one option value.
	 *
	 * @param string $key     Option key.
	 * @param mixed  $default Fallback value.
	 * @return mixed
	 */

	public static function get_option( string $key, $default = null ) {
		$settings = get_option( self::OPTION_KEY, [] );

		if ( is_array( $settings ) && array_key_exists( $key, $settings ) ) {
			return $settings[ $key ];
		}

		return $default;
	}

	/**
	 * Real upload limit in bytes.
	 *
	 * wp_max_upload_size() can be inflated by plugins that filter
	 * 'upload_size_limit' (e.g. wp-maximum-upload-file-size) without
	 * changing the PHP ini values. The server still rejects files over
	 * min( upload_max_filesize, post_max_size ). Read those directly.
	 *
	 * @return int
	 */
	public static function real_max_upload_size(): int {
		$upload = wp_convert_hr_to_bytes( (string) ini_get( 'upload_max_filesize' ) );
		$post   = wp_convert_hr_to_bytes( (string) ini_get( 'post_max_size' ) );

		if ( $upload <= 0 ) {
			$upload = wp_max_upload_size();
		}

		if ( $post <= 0 ) {
			$post = $upload;
		}

		return (int) apply_filters( 'csir_max_upload_size', min( $upload, $post ) );
	}

	/**
	 * Load the resizer script on admin screens that use the media uploader.
	 */
	public static function enqueue_upload_scripts(): void {
		if ( ! is_admin() ) {
			return;
		}

		$screen = get_current_screen();

		if ( ! $screen || ! $screen->base ) {
			return;
		}

		// post editor, media library, legacy media pages, customizer uploads.
		$upload_bases = [ 'post', 'upload', 'media', 'media-new', 'media-upload', 'customize' ];

		if ( ! in_array( $screen->base, $upload_bases, true ) ) {
			return;
		}

		$asset_url = plugin_dir_url( __FILE__ ) . 'assets/js/client-side-image-resizer.js';

		// No dependencies and printed in <head>: the fetch/apiFetch patches
		// must run before Gutenberg's bundle captures window.fetch. plupload
		// is patched later on DOMContentLoaded by the script itself.
		wp_enqueue_script(
			'csir-resizer',
			$asset_url,
			[],
			self::VERSION,
			false
		);

		wp_localize_script( 'csir-resizer', 'csirResizerSettings', [
			'maxUploadSize' => self::real_max_upload_size(),
			'enabled'       => (int) self::get_option( 'enabled', 1 ),
			'maxQuality'    => (float) self::get_option( 'quality', 0.82 ),
			'safetyMargin'  => (float) self::get_option( 'safety_margin', 95 ),
			'minDimension'  => (int) self::get_option( 'min_dimension', 100 ),
		] );
	}

	/**
	 * Settings page entry under Settings.
	 */
	public static function register_settings_menu(): void {
		add_options_page(
			__( 'Client-Side Image Resizer', 'uploadfit-client-side-image-resizer' ),
			__( 'Image Resizer', 'uploadfit-client-side-image-resizer' ),
			'manage_options',
			self::SETTINGS_URL,
			[ __CLASS__, 'render_settings_page' ]
		);
	}

	/**
	 * Register settings, section and fields.
	 */
	public static function register_settings(): void {
		register_setting( 'csir_settings_group', self::OPTION_KEY, [
			'sanitize_callback' => [ __CLASS__, 'sanitize_settings' ],
		] );

		add_settings_section( 'csir_main', __( 'Resize behaviour', 'uploadfit-client-side-image-resizer' ), '__return_false', self::SETTINGS_URL );

		add_settings_field(
			'csir_enabled',
			__( 'Enable client-side resizing', 'uploadfit-client-side-image-resizer' ),
			[ __CLASS__, 'render_enabled_field' ],
			self::SETTINGS_URL,
			'csir_main'
		);

		add_settings_field(
			'csir_quality',
			__( 'JPEG / WebP quality', 'uploadfit-client-side-image-resizer' ),
			[ __CLASS__, 'render_quality_field' ],
			self::SETTINGS_URL,
			'csir_main'
		);

		add_settings_field(
			'csir_safety_margin',
			__( 'Target size (% of upload limit)', 'uploadfit-client-side-image-resizer' ),
			[ __CLASS__, 'render_safety_field' ],
			self::SETTINGS_URL,
			'csir_main'
		);

		add_settings_field(
			'csir_min_dimension',
			__( 'Minimum dimension (px)', 'uploadfit-client-side-image-resizer' ),
			[ __CLASS__, 'render_min_dimension_field' ],
			self::SETTINGS_URL,
			'csir_main'
		);
	}

	/**
	 * Sanitize submitted settings.
	 *
	 * @param array $input Raw input.
	 * @return array
	 */
	public static function sanitize_settings( $input ): array {
		$defaults = self::defaults();

		if ( ! is_array( $input ) ) {
			return $defaults;
		}

		$quality = isset( $input['quality'] ) ? (float) $input['quality'] : $defaults['quality'];
		$margin  = isset( $input['safety_margin'] ) ? (int) $input['safety_margin'] : $defaults['safety_margin'];
		$min_dim = isset( $input['min_dimension'] ) ? (int) $input['min_dimension'] : $defaults['min_dimension'];

		return [
			'enabled'       => ! empty( $input['enabled'] ) ? 1 : 0,
			'quality'       => round( min( 0.95, max( 0.5, $quality ) ), 2 ),
			'safety_margin' => min( 100, max( 80, $margin ) ),
			'min_dimension' => min( 1000, max( 32, $min_dim ) ),
		];
	}

	/**
	 * Render the settings page.
	 */
	public static function render_settings_page(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}

		$limit_kb = (int) round( self::real_max_upload_size() / 1024 );
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'Client-Side Image Resizer', 'uploadfit-client-side-image-resizer' ); ?></h1>
			<p>
				<?php
				printf(
					/* translators: %d: upload limit in KB. */
					esc_html__( 'Your server upload limit is %d KB. Images larger than this are resized in the browser before upload.', 'uploadfit-client-side-image-resizer' ),
					esc_html( number_format_i18n( $limit_kb ) )
				);
				?>
			</p>
			<form action="options.php" method="post">
				<?php settings_fields( 'csir_settings_group' ); ?>
				<?php do_settings_sections( self::SETTINGS_URL ); ?>
				<?php submit_button(); ?>
			</form>
		</div>
		<?php
	}

	public static function render_enabled_field(): void {
		$enabled = (int) self::get_option( 'enabled', 1 );
		printf(
			'<label><input type="checkbox" name="%1$s[enabled]" value="1" %2$s /> %3$s</label>',
			esc_attr( self::OPTION_KEY ),
			checked( $enabled, 1, false ),
			esc_html__( 'Resize images that exceed the upload limit.', 'uploadfit-client-side-image-resizer' )
		);
	}

	public static function render_quality_field(): void {
		$quality = (float) self::get_option( 'quality', 0.82 );
		printf(
			'<input type="range" min="0.5" max="0.95" step="0.01" value="%1$s" name="%2$s[quality]" /> <span>%1$s</span>',
			esc_attr( number_format( $quality, 2, '.', '' ) ),
			esc_attr( self::OPTION_KEY )
		);
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo '<p class="description">' . esc_html__( 'Lower values produce smaller files with more compression artifacts.', 'uploadfit-client-side-image-resizer' ) . '</p>';
	}

	public static function render_safety_field(): void {
		$margin = (int) self::get_option( 'safety_margin', 95 );
		printf(
			'<input type="number" min="80" max="100" step="1" value="%1$s" name="%2$s[safety_margin]" /> %%',
			esc_attr( (string) $margin ),
			esc_attr( self::OPTION_KEY )
		);
		echo '<p class="description">' . esc_html__( 'A safety margin leaves room for multipart form overhead.', 'uploadfit-client-side-image-resizer' ) . '</p>';
	}

	public static function render_min_dimension_field(): void {
		$min_dim = (int) self::get_option( 'min_dimension', 100 );
		printf(
			'<input type="number" min="32" max="1000" step="1" value="%1$s" name="%2$s[min_dimension]" /> px',
			esc_attr( (string) $min_dim ),
			esc_attr( self::OPTION_KEY )
		);
		echo '<p class="description">' . esc_html__( 'Never shrink an image below this width or height.', 'uploadfit-client-side-image-resizer' ) . '</p>';
	}

	/**
	 * Add a Settings link on the plugins page.
	 *
	 * @param array $links Existing links.
	 * @return array
	 */
	public static function settings_link( array $links ): array {
		$url = add_query_arg( 'page', self::SETTINGS_URL, admin_url( 'options-general.php' ) );
		array_unshift( $links, sprintf(
			'<a href="%s">%s</a>',
			esc_url( $url ),
			esc_html__( 'Settings', 'uploadfit-client-side-image-resizer' )
		) );

		return $links;
	}
}

CSIR_Plugin::init();
