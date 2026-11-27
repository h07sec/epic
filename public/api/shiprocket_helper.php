<?php
declare(strict_types=1);

function load_shiprocket_config(): array
{
    $configFile = __DIR__ . '/config.php';
    $defaults = [
        'SHIPROCKET_EMAIL' => '',
        'SHIPROCKET_PASSWORD' => '',
        'SHIPROCKET_PICKUP_PINCODE' => '452014',
    ];

    if (file_exists($configFile)) {
        $loaded = include $configFile;
        if (is_array($loaded)) {
            return array_merge($defaults, $loaded);
        }
    }

    return $defaults;
}

function send_json(array $payload, int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

function get_shiprocket_token(array $config, bool $forceRefresh = false): ?string
{
    $email = trim((string)($config['SHIPROCKET_EMAIL'] ?? ''));
    $password = trim((string)($config['SHIPROCKET_PASSWORD'] ?? ''));

    if ($email === '' || $password === '') {
        return null;
    }

    $cacheFile = rtrim(sys_get_temp_dir(), '/\\') . '/epic_walls_sr_' . md5($email) . '.json';
    $now = time();

    if (!$forceRefresh && file_exists($cacheFile)) {
        $cached = json_decode((string)file_get_contents($cacheFile), true);
        if (is_array($cached) && !empty($cached['token']) && ($cached['expiresAt'] ?? 0) > $now) {
            return (string)$cached['token'];
        }
    }

    if (!function_exists('curl_init')) {
        throw new RuntimeException('PHP cURL extension is not enabled on this server.');
    }

    $ch = curl_init('https://apiv2.shiprocket.in/v1/external/auth/login');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode(['email' => $email, 'password' => $password]),
        CURLOPT_TIMEOUT => 15,
    ]);

    $body = curl_exec($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($body === false) {
        throw new RuntimeException('Shiprocket network error: ' . $curlErr);
    }

    if ($httpCode < 200 || $httpCode >= 300) {
        throw new RuntimeException("Shiprocket auth failed ({$httpCode}): {$body}");
    }

    $data = json_decode($body, true);
    if (!is_array($data) || empty($data['token'])) {
        throw new RuntimeException('Shiprocket auth response missing token.');
    }

    $token = (string)$data['token'];
    @file_put_contents($cacheFile, json_encode([
        'token' => $token,
        'expiresAt' => $now + 8 * 24 * 60 * 60,
    ]));

    return $token;
}

function get_zone_multiplier(string $pickupPincode, string $deliveryPincode): array
{
    $p2 = substr($pickupPincode, 0, 2);
    $d2 = substr($deliveryPincode, 0, 2);
    $p3 = substr($pickupPincode, 0, 3);
    $d3 = substr($deliveryPincode, 0, 3);

    if ($p3 === $d3) {
        return ['zoneLabel' => 'Intra-City', 'baseRate500g' => 75, 'per500gStep' => 35, 'baseDays' => 2];
    }

    $pNum = (int)$p2;
    $dNum = (int)$d2;
    if ($pNum >= 45 && $pNum <= 48 && $dNum >= 45 && $dNum <= 48) {
        return ['zoneLabel' => 'Regional MP', 'baseRate500g' => 95, 'per500gStep' => 42, 'baseDays' => 3];
    }

    if (in_array($dNum, [18, 19, 78, 79], true) || str_starts_with($deliveryPincode, '744')) {
        return ['zoneLabel' => 'Special / Remote', 'baseRate500g' => 160, 'per500gStep' => 78, 'baseDays' => 6];
    }

    if (in_array($dNum, [11, 20, 38, 40, 41, 50, 56, 60, 70], true)) {
        return ['zoneLabel' => 'Metro Corridor', 'baseRate500g' => 115, 'per500gStep' => 52, 'baseDays' => 4];
    }

    return ['zoneLabel' => 'Rest of India', 'baseRate500g' => 130, 'per500gStep' => 60, 'baseDays' => 5];
}

function build_fallback_rates(
    string $pickupPincode,
    string $deliveryPincode,
    float $chargeableWeightKg,
    int $totalQuantity
): array {
    $zone = get_zone_multiplier($pickupPincode, $deliveryPincode);
    $slabs = max(1, (int)ceil($chargeableWeightKg / 0.5));
    $extraSlabs = $slabs - 1;
    $surfaceRate = (int)round(
        $zone['baseRate500g'] + $extraSlabs * $zone['per500gStep'] + ($totalQuantity > 1 ? ($totalQuantity - 1) * 12 : 0)
    );
    $expressRate = (int)round($surfaceRate * 1.28);
    $priorityAirRate = (int)round($surfaceRate * 1.48);

    $makeEtd = static function (int $days): string {
        return date('j M', time() + $days * 86400);
    };

    $baseDays = $zone['baseDays'];

    return [
        [
            'courierCompanyId' => 101,
            'courierName' => 'Delhivery Surface (' . $zone['zoneLabel'] . ')',
            'rateInr' => $surfaceRate,
            'freightCharge' => $surfaceRate,
            'estimatedDeliveryDays' => $baseDays . '-' . ($baseDays + 2) . ' days',
            'etd' => $makeEtd($baseDays + 1),
            'rating' => 4.6,
            'isRecommended' => true,
        ],
        [
            'courierCompanyId' => 102,
            'courierName' => 'Xpressbees Standard',
            'rateInr' => $expressRate,
            'freightCharge' => $expressRate,
            'estimatedDeliveryDays' => max(2, $baseDays - 1) . '-' . ($baseDays + 1) . ' days',
            'etd' => $makeEtd($baseDays),
            'rating' => 4.5,
            'isRecommended' => false,
        ],
        [
            'courierCompanyId' => 103,
            'courierName' => 'Blue Dart Air',
            'rateInr' => $priorityAirRate,
            'freightCharge' => $priorityAirRate,
            'estimatedDeliveryDays' => max(1, $baseDays - 2) . '-' . $baseDays . ' days',
            'etd' => $makeEtd(max(2, $baseDays - 1)),
            'rating' => 4.8,
            'isRecommended' => false,
        ],
    ];
}

function fetch_shiprocket_live_rates(array $config, array $params): ?array
{
    $token = get_shiprocket_token($config, false);
    if ($token === null) {
        return null;
    }

    $query = http_build_query([
        'pickup_postcode' => $params['pickupPincode'],
        'delivery_postcode' => $params['deliveryPincode'],
        'weight' => number_format((float)$params['weightKg'], 2, '.', ''),
        'cod' => '0',
        'declared_value' => (string)round((float)$params['declaredValue']),
        'length' => (string)round((float)$params['lengthCm']),
        'breadth' => (string)round((float)$params['breadthCm']),
        'height' => (string)round((float)$params['heightCm']),
    ]);

    $callApi = static function (string $bearerToken) use ($query): array {
        $ch = curl_init('https://apiv2.shiprocket.in/v1/external/courier/serviceability/?' . $query);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER => [
                'Content-Type: application/json',
                'Authorization: Bearer ' . $bearerToken,
            ],
            CURLOPT_TIMEOUT => 15,
        ]);
        $body = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        return ['code' => $code, 'body' => $body, 'err' => $err];
    };

    $resp = $callApi($token);
    if ($resp['code'] === 401) {
        $freshToken = get_shiprocket_token($config, true);
        if ($freshToken === null) {
            return null;
        }
        $resp = $callApi($freshToken);
    }

    if ($resp['body'] === false) {
        throw new RuntimeException('Shiprocket rate network error: ' . $resp['err']);
    }

    if ($resp['code'] < 200 || $resp['code'] >= 300) {
        throw new RuntimeException("Shiprocket serviceability error ({$resp['code']}): {$resp['body']}");
    }

    $json = json_decode((string)$resp['body'], true);
    $companies = $json['data']['available_courier_companies'] ?? [];
    if (!is_array($companies) || count($companies) === 0) {
        return [];
    }

    $recommendedId = $json['data']['recommended_courier_company_id'] ?? null;
    $filtered = array_values(array_filter($companies, static function ($c): bool {
        return isset($c['rate']) && is_numeric($c['rate']) && (float)$c['rate'] > 0;
    }));

    usort($filtered, static function ($a, $b): int {
        return (float)$a['rate'] <=> (float)$b['rate'];
    });

    $top = array_slice($filtered, 0, 6);
    $result = [];

    foreach ($top as $idx => $c) {
        $cid = (int)$c['courier_company_id'];
        $rate = (int)ceil((float)$c['rate']);
        $freight = isset($c['freight_charge']) ? (int)ceil((float)$c['freight_charge']) : $rate;
        $days = !empty($c['estimated_delivery_days']) ? $c['estimated_delivery_days'] . ' days' : '3-5 days';

        $result[] = [
            'courierCompanyId' => $cid,
            'courierName' => (string)$c['courier_name'],
            'rateInr' => $rate,
            'freightCharge' => $freight,
            'estimatedDeliveryDays' => $days,
            'etd' => !empty($c['etd']) ? (string)$c['etd'] : '3-5 business days',
            'rating' => isset($c['rating']) ? (float)$c['rating'] : 4.5,
            'isRecommended' => $recommendedId ? ($cid === (int)$recommendedId) : ($idx === 0),
        ];
    }

    return $result;
}
