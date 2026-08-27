<?php
/**
 * Client-Side Image Resizer uninstall handler.
 *
 * Removes the plugin option when the plugin is deleted from WordPress.
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

delete_option( 'csir_settings' );
