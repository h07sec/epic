<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/shiprocket_helper.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    send_json(['error' => 'Method not allowed'], 405);
}

$config = load_shiprocket_config();
$configured = trim((string)($config['SHIPROCKET_EMAIL'] ?? '')) !== ''
    && trim((string)($config['SHIPROCKET_PASSWORD'] ?? '')) !== '';
$defaultPickupPincode = trim((string)($config['SHIPROCKET_PICKUP_PINCODE'] ?? '452014')) ?: '452014';

if (!$configured) {
    send_json([
        'configured' => false,
        'authenticated' => false,
        'defaultPickupPincode' => $defaultPickupPincode,
    ]);
}

try {
    $token = get_shiprocket_token($config, false);
    send_json([
        'configured' => true,
        'authenticated' => !empty($token),
        'defaultPickupPincode' => $defaultPickupPincode,
    ]);
} catch (Throwable $e) {
    $msg = $e->getMessage();
    $is422 = str_contains($msg, '422') || stripos($msg, 'incorrect') !== false;
    send_json([
        'configured' => true,
        'authenticated' => false,
        'authError' => $is422
            ? 'Shiprocket rejected the login credentials (HTTP 422). Ensure you created a dedicated API User under Settings → API → Configure in Shiprocket and entered that API User email & password in api/config.php.'
            : $msg,
        'defaultPickupPincode' => $defaultPickupPincode,
    ]);
}
