<?php
/**
 * Plugin Name: Web Solution Monitoring Agent
 * Description: Authenticated telemetry for Web Solution — handshake, users, logins, file integrity and malware heuristics. Never stores WordPress admin passwords on Web Solution.
 * Version: 1.3.2
 * Author: Web Solution
 */

if (!defined('ABSPATH')) exit;

class Web_Solution_Agent {
  const OPTION = 'web_solution_agent';
  const STATUS = 'web_solution_agent_status';
  const VERSION = '1.3.2';

  public static function init() {
    add_filter('cron_schedules', [__CLASS__, 'schedules']);
    add_action('admin_menu', [__CLASS__, 'menu']);
    add_action('admin_init', [__CLASS__, 'register']);
    add_action('add_option_' . self::OPTION, [__CLASS__, 'on_add'], 10, 2);
    add_action('update_option_' . self::OPTION, [__CLASS__, 'on_save'], 10, 2);
    add_action('wp_ajax_ws_heartbeat', [__CLASS__, 'ajax_heartbeat']);
    add_action('wp_ajax_ws_handshake', [__CLASS__, 'ajax_handshake']);
    add_action('user_register', [__CLASS__, 'on_user_register'], 10, 1);
    add_action('set_user_role', [__CLASS__, 'on_role'], 10, 3);
    add_action('delete_user', [__CLASS__, 'on_delete_user'], 10, 1);
    add_action('wp_login', [__CLASS__, 'on_login'], 10, 2);
    add_action('wp_login_failed', [__CLASS__, 'on_login_failed'], 10, 1);
    add_action('init', [__CLASS__, 'maybe_magic_login'], 0);
    add_action('login_init', [__CLASS__, 'maybe_magic_login'], 0);
    add_action('init', [__CLASS__, 'maybe_heartbeat'], 20);
    if (!wp_next_scheduled('ws_agent_malware')) wp_schedule_event(time(), 'daily', 'ws_agent_malware');
    add_action('ws_agent_cron', [__CLASS__, 'heartbeat']);
    add_action('ws_agent_malware', [__CLASS__, 'malware_scan']);
    self::ensure_cron();
  }

  public static function schedules($schedules) {
    $schedules['ws_five_minutes'] = ['interval' => 300, 'display' => 'Every 5 minutes'];
    return $schedules;
  }

  public static function ensure_cron() {
    $ev = function_exists('wp_get_scheduled_event') ? wp_get_scheduled_event('ws_agent_cron') : false;
    $interval = is_object($ev) ? (int) ($ev->interval ?? 0) : 0;
    if ($interval !== 300) {
      $next = wp_next_scheduled('ws_agent_cron');
      if ($next) wp_unschedule_event($next, 'ws_agent_cron');
      wp_schedule_event(time() + 45, 'ws_five_minutes', 'ws_agent_cron');
    }
  }

  public static function maybe_magic_login() {
    if (empty($_GET['ws_agent_login'])) return;
    $ticket = sanitize_text_field(wp_unslash($_GET['ws_agent_login']));
    if ($ticket === '') return;
    $res = self::post(['kind' => 'login-redeem', 'ticket' => $ticket]);
    $status = self::interpret($res);
    if (empty($status['ok'])) {
      wp_die(esc_html($status['detail'] ?? 'Login link expired or invalid. Create a new WP Admin link from Web Solution.'), 'Web Solution login', ['response' => 401]);
    }
    $admins = get_users(['role' => 'administrator', 'number' => 1, 'orderby' => 'ID', 'order' => 'ASC']);
    if (!$admins) {
      wp_die('No administrator user exists on this WordPress site.', 'Web Solution login', ['response' => 500]);
    }
    $user = $admins[0];
    wp_set_current_user($user->ID);
    wp_set_auth_cookie($user->ID, true, is_ssl());
    nocache_headers();
    wp_safe_redirect(admin_url());
    exit;
  }

  public static function maybe_heartbeat() {
    if (get_transient('ws_agent_hb_lock')) return;
    $o = self::opts();
    if (empty($o['endpoint']) || empty($o['token']) || empty($o['site_id'])) return;
    set_transient('ws_agent_hb_lock', 1, 4 * MINUTE_IN_SECONDS);
    self::heartbeat(false);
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
    if (!empty($_GET['settings-updated'])) {
      self::remember_status(self::handshake());
    }
    $o = self::opts();
    $st = get_option(self::STATUS, []);
    echo '<div class="wrap"><h1>Web Solution Monitoring Agent</h1>';
    echo '<p>Paste the Ingest URL, Site ID and API token from the Web Solution connection wizard. Save, then send a handshake. "Settings saved" only means WordPress stored the fields — it is not a successful connection.</p>';
    if (!empty($st['detail'])) {
      $ok = !empty($st['ok']);
      echo '<div class="notice notice-'.($ok ? 'success' : 'error').'"><p><strong>'.($ok ? 'Handshake succeeded.' : 'Handshake failed.').'</strong> '.esc_html($st['detail']).'</p></div>';
    }
    echo '<form method="post" action="options.php">';
    settings_fields(self::OPTION);
    echo '<table class="form-table">';
    echo '<tr><th>Ingest URL</th><td><input class="regular-text" name="'.self::OPTION.'[endpoint]" value="'.esc_attr($o['endpoint']).'" placeholder="https://websolution.avonixai.com/api/v1/agent/ingest"></td></tr>';
    echo '<tr><th>Site ID</th><td><input class="regular-text" name="'.self::OPTION.'[site_id]" value="'.esc_attr($o['site_id']).'" placeholder="ws_..."></td></tr>';
    echo '<tr><th>API token</th><td><input class="regular-text" type="password" name="'.self::OPTION.'[token]" value="'.esc_attr($o['token']).'"></td></tr>';
    echo '</table>';
    submit_button('Save connection');
    echo '</form>';
    echo '<form method="post" action="'.esc_url(admin_url('admin-ajax.php')).'">';
    echo '<input type="hidden" name="action" value="ws_handshake">';
    wp_nonce_field('ws_handshake');
    submit_button('Send handshake now', 'secondary');
    echo '</form></div>';
  }

  public static function on_add($_name, $value) {
    self::remember_status(self::handshake($value));
  }

  public static function on_save($old, $new) {
    self::remember_status(self::handshake($new));
  }

  public static function handshake($override = null) {
    return self::interpret(self::post(['kind' => 'handshake', 'usersBaseline' => true, 'users' => self::users_payload()], $override));
  }

  public static function remember_status($status) {
    update_option(self::STATUS, array_merge($status, ['at' => time()]), false);
    return $status;
  }

  public static function interpret($res) {
    if (is_wp_error($res)) {
      return ['ok' => false, 'detail' => $res->get_error_message()];
    }
    $code = (int) wp_remote_retrieve_response_code($res);
    $body = (string) wp_remote_retrieve_body($res);
    $json = json_decode($body, true);
    $msg = is_array($json) && !empty($json['error']) ? (string) $json['error'] : ($body ? substr($body, 0, 240) : 'Empty response');
    if ($code >= 200 && $code < 300) return ['ok' => true, 'detail' => 'Web Solution accepted the handshake (HTTP '.$code.').'];
    return ['ok' => false, 'detail' => 'HTTP '.$code.': '.$msg];
  }

  public static function post($payload, $override = null) {
    $o = wp_parse_args(is_array($override) ? $override : [], self::opts());
    if (!$o['endpoint'] || !$o['token'] || !$o['site_id']) return new WP_Error('ws_missing', 'Agent is not configured');
    $payload = array_merge([
      'siteId' => $o['site_id'],
      'ts' => (int) round(microtime(true) * 1000),
      'nonce' => wp_generate_uuid4(),
      'pluginVersion' => self::VERSION,
      'wpVersion' => get_bloginfo('version'),
      'phpVersion' => PHP_VERSION,
      'homeUrl' => home_url(),
      'theme' => wp_get_theme()->get('Name'),
      'token' => $o['token'],
    ], $payload);
    return wp_remote_post($o['endpoint'], [
      'headers' => [
        'Authorization' => 'Bearer '.$o['token'],
        'X-Agent-Token' => $o['token'],
        'Content-Type' => 'application/json',
      ],
      'body' => wp_json_encode($payload),
      'timeout' => 20,
    ]);
  }

  public static function users_payload() {
    $users = get_users(['fields' => 'all']);
    return array_map(function ($u) {
      $roles = is_array($u->roles) ? $u->roles : [];
      return [
        'wpUserId' => (string) $u->ID,
        'username' => $u->user_login,
        'email' => $u->user_email,
        'role' => implode(',', $roles),
        'createdAt' => $u->user_registered,
      ];
    }, $users);
  }

  public static function heartbeat($full = null) {
    $last_full = (int) get_option('ws_agent_last_full', 0);
    $do_full = $full === true || ($full !== false && $last_full < time() - 50 * 60);
    $payload = [
      'kind' => 'heartbeat',
      'heartbeat' => true,
    ];
    if ($do_full) {
      $active = wp_get_active_and_valid_plugins();
      $plugins = [];
      foreach ($active as $file) {
        $data = get_plugin_data($file, false, false);
        $plugins[] = ['name' => $data['Name'] ?? basename($file), 'version' => $data['Version'] ?? '', 'active' => true];
      }
      $payload['plugins'] = $plugins;
      $payload['files'] = self::file_payload();
      $payload['users'] = self::users_payload();
      $payload['backups'] = self::backups_payload();
      update_option('ws_agent_last_full', time(), false);
    }
    self::post($payload);
  }

  public static function file_payload() {
    $paths = [
      'wp-config.php' => ABSPATH.'wp-config.php',
      'index.php' => ABSPATH.'index.php',
      '.htaccess' => ABSPATH.'.htaccess',
    ];
    foreach (['wp-admin', 'wp-includes'] as $dir) {
      $root = ABSPATH.$dir;
      if (!is_dir($root)) continue;
      $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
      $n = 0;
      foreach ($it as $file) {
        if (!$file->isFile()) continue;
        $rel = str_replace(ABSPATH, '', $file->getPathname());
        if (!preg_match('/\.(php|js|html?|htaccess)$/i', $rel)) continue;
        if ($file->getSize() > 2000000) continue;
        $paths[$rel] = $file->getPathname();
        if (++$n > 400) break;
      }
    }
    foreach (['wp-content/plugins', 'wp-content/themes', 'wp-content/mu-plugins'] as $dir) {
      $root = ABSPATH.$dir;
      if (!is_dir($root)) continue;
      $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
      $n = 0;
      foreach ($it as $file) {
        if (!$file->isFile() || $file->getSize() > 1500000) continue;
        $rel = str_replace(ABSPATH, '', $file->getPathname());
        if (!preg_match('/\.(php|js)$/i', $rel)) continue;
        $paths[$rel] = $file->getPathname();
        if (++$n > 250) break;
      }
    }
    $out = [];
    foreach ($paths as $rel => $abs) {
      if (!file_exists($abs)) continue;
      $out[] = ['path' => $rel, 'hash' => md5_file($abs), 'size' => filesize($abs), 'kind' => 'MODIFIED'];
    }
    return $out;
  }

  public static function malware_scan() {
    $samples = [];
    $scanned = 0;
    $roots = [ABSPATH.'wp-content/uploads', ABSPATH.'wp-content/plugins', ABSPATH.'wp-content/themes'];
    foreach ($roots as $root) {
      if (!is_dir($root)) continue;
      $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
      foreach ($it as $file) {
        if (!$file->isFile()) continue;
        $rel = str_replace(ABSPATH, '', $file->getPathname());
        if (!preg_match('/\.(php|phtml|js)$/i', $rel)) continue;
        if (strpos($rel, 'web-solution-agent') !== false) continue;
        if ($file->getSize() > 400000) continue;
        $scanned++;
        $content = @file_get_contents($file->getPathname(), false, null, 0, 80000);
        if ($content === false) continue;
        $fixture = 'WS-MALWARE-TEST-' . 'FIXTURE';
        if (preg_match('/eval\s*\(\s*base64_decode|gzinflate\s*\(\s*base64_decode|FilesMan|c99shell|assert\s*\(\s*\$_|system\s*\(\s*\$_|passthru\s*\(\s*\$_/i', $content) || strpos($content, $fixture) !== false || preg_match('#wp-content/uploads/.+\.php$#i', $rel)) {
          $samples[] = ['path' => $rel, 'content' => $content];
        }
        if ($scanned > 300) break 2;
      }
    }
    self::post([
      'kind' => 'malware-scan',
      'malwareScan' => [
        'status' => 'Completed',
        'filesScanned' => $scanned,
        'threats' => count($samples),
        'samples' => $samples,
      ],
    ]);
  }

  public static function backups_payload() {
    $out = [];
    if (function_exists('is_plugin_active') && is_plugin_active('updraftplus/updraftplus.php')) {
      $hist = get_option('updraft_backup_history', []);
      if (is_array($hist)) {
        foreach ($hist as $key => $job) {
          $ts = is_numeric($key) ? (int) $key : (isset($job['backup_time']) ? (int) $job['backup_time'] : 0);
          if (!$ts) continue;
          $out[] = [
            'kind' => 'full',
            'success' => true,
            'takenAt' => gmdate('c', $ts),
            'provider' => 'UpdraftPlus',
            'sizeBytes' => isset($job['size']) ? (int) $job['size'] : null,
          ];
        }
      }
    }
    $dir = WP_CONTENT_DIR . '/updraft';
    if (is_dir($dir)) {
      $latest = 0;
      $size = 0;
      foreach (glob($dir.'/*') ?: [] as $f) {
        if (!is_file($f)) continue;
        $mtime = filemtime($f);
        if ($mtime > $latest) { $latest = $mtime; $size = filesize($f); }
      }
      if ($latest && !$out) {
        $out[] = ['kind' => 'file', 'success' => true, 'takenAt' => gmdate('c', $latest), 'provider' => 'UpdraftPlus', 'sizeBytes' => $size];
      }
    }
    return $out;
  }

  public static function on_user_register($user_id) {
    $u = get_userdata($user_id);
    if (!$u) return;
    self::post(['kind' => 'user-event', 'userEvents' => [[
      'type' => 'created',
      'username' => $u->user_login,
      'email' => $u->user_email,
      'role' => implode(',', $u->roles),
      'ip' => $_SERVER['REMOTE_ADDR'] ?? '',
    ]]]);
  }

  public static function on_role($user_id, $role, $old) {
    $prev = is_array($old) ? array_filter($old) : array_filter([(string) $old]);
    if (!$prev) return;
    $u = get_userdata($user_id);
    self::post(['kind' => 'user-event', 'userEvents' => [[
      'type' => 'role',
      'username' => $u ? $u->user_login : (string) $user_id,
      'role' => $role,
      'previousRole' => is_array($old) ? implode(',', $old) : (string) $old,
    ]]]);
  }

  public static function on_delete_user($user_id) {
    $u = get_userdata($user_id);
    self::post(['kind' => 'user-event', 'userEvents' => [[
      'type' => 'deleted',
      'username' => $u ? $u->user_login : (string) $user_id,
      'role' => $u ? implode(',', $u->roles) : '',
    ]]]);
  }

  public static function on_login($user_login, $user) {
    self::post(['kind' => 'login', 'loginEvents' => [[
      'type' => 'Success',
      'username' => $user_login,
      'wpUserId' => (string) $user->ID,
      'role' => implode(',', (array) $user->roles),
      'ip' => $_SERVER['REMOTE_ADDR'] ?? '',
      'userAgent' => $_SERVER['HTTP_USER_AGENT'] ?? '',
    ]]]);
  }

  public static function on_login_failed($username) {
    self::post(['kind' => 'login', 'loginEvents' => [[
      'type' => 'Failed',
      'username' => $username,
      'ip' => $_SERVER['REMOTE_ADDR'] ?? '',
      'userAgent' => $_SERVER['HTTP_USER_AGENT'] ?? '',
    ]]]);
  }

  public static function ajax_heartbeat() {
    if (!current_user_can('manage_options')) wp_die();
    self::heartbeat();
    wp_send_json_success(['ok' => true]);
  }

  public static function ajax_handshake() {
    if (!current_user_can('manage_options')) wp_die();
    check_admin_referer('ws_handshake');
    $status = self::remember_status(self::handshake());
    wp_safe_redirect(add_query_arg(['page' => 'web-solution-agent', 'handshake' => $status['ok'] ? 'ok' : 'fail'], admin_url('options-general.php')));
    exit;
  }
}

add_action('plugins_loaded', ['Web_Solution_Agent', 'init']);
