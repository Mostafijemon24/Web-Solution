<?php
/**
 * Plugin Name: Web Solution Monitoring Agent
 * Description: Lightweight companion agent for the Web Solution platform. Reports health, users, file integrity and security events. Never stores WordPress admin passwords on Web Solution.
 * Version: 1.0.0
 * Author: Web Solution
 */

if (!defined('ABSPATH')) exit;

class Web_Solution_Agent {
  const OPTION = 'web_solution_agent';

  public static function init() {
    add_action('admin_menu', [__CLASS__, 'menu']);
    add_action('admin_init', [__CLASS__, 'register']);
    add_action('wp_ajax_ws_heartbeat', [__CLASS__, 'ajax_heartbeat']);
    if (!wp_next_scheduled('ws_agent_cron')) {
      wp_schedule_event(time(), 'hourly', 'ws_agent_cron');
    }
    add_action('ws_agent_cron', [__CLASS__, 'heartbeat']);
  }

  public static function menu() {
    add_options_page('Web Solution Agent', 'Web Solution', 'manage_options', 'web-solution-agent', [__CLASS__, 'page']);
  }

  public static function register() {
    register_setting(self::OPTION, self::OPTION);
  }

  public static function opts() {
    return wp_parse_args(get_option(self::OPTION, []), [
      'endpoint' => '',
      'token' => '',
      'site_id' => '',
    ]);
  }

  public static function page() {
    $o = self::opts();
    echo '<div class="wrap"><h1>Web Solution Monitoring Agent</h1>';
    echo '<form method="post" action="options.php">';
    settings_fields(self::OPTION);
    echo '<table class="form-table">';
    echo '<tr><th>Ingest URL</th><td><input class="regular-text" name="'.self::OPTION.'[endpoint]" value="'.esc_attr($o['endpoint']).'" placeholder="https://your-app/api/v1/agent/ingest"></td></tr>';
    echo '<tr><th>Site ID</th><td><input class="regular-text" name="'.self::OPTION.'[site_id]" value="'.esc_attr($o['site_id']).'"></td></tr>';
    echo '<tr><th>API token</th><td><input class="regular-text" type="password" name="'.self::OPTION.'[token]" value="'.esc_attr($o['token']).'"></td></tr>';
    echo '</table>';
    submit_button('Save connection');
    echo '</form></div>';
  }

  public static function heartbeat() {
    $o = self::opts();
    if (!$o['endpoint'] || !$o['token']) return;
    $users = get_users(['fields' => ['user_login', 'user_email', 'roles']]);
    $payload = [
      'kind' => 'heartbeat',
      'pluginVersion' => '1.0.0',
      'heartbeat' => true,
      'users' => array_map(function ($u) {
        return [
          'username' => $u->user_login,
          'email' => $u->user_email,
          'role' => is_array($u->roles) ? implode(',', $u->roles) : (string) $u->roles,
        ];
      }, $users),
      'files' => [
        ['path' => 'wp-config.php', 'hash' => file_exists(ABSPATH.'wp-config.php') ? md5_file(ABSPATH.'wp-config.php') : ''],
        ['path' => 'index.php', 'hash' => file_exists(ABSPATH.'index.php') ? md5_file(ABSPATH.'index.php') : ''],
      ],
    ];
    wp_remote_post($o['endpoint'], [
      'headers' => [
        'Authorization' => 'Bearer '.$o['token'],
        'Content-Type' => 'application/json',
      ],
      'body' => wp_json_encode($payload),
      'timeout' => 12,
    ]);
  }
}

add_action('plugins_loaded', ['Web_Solution_Agent', 'init']);
