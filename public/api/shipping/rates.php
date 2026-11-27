<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/shiprocket_helper.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    send_json(['error' => 'Method not allowed'], 405);
}

$raw = file_get_contents('php://input');
$body = json_decode($raw ?: '', true);
if (!is_array($body)) {
    send_json(['error' => 'Invalid JSON payload.'], 400);
}

$config = load_shiprocket_config();
$pincodeRegex = '/^[1-9][0-9]{5}$/';

$rawPickup = is_string($body['pickupPincode'] ?? null) ? trim($body['pickupPincode']) : '';
$pickupPincode = preg_match($pincodeRegex, $rawPickup)
    ? $rawPickup
    : (trim((string)($config['SHIPROCKET_PICKUP_PINCODE'] ?? '452014')) ?: '452014');

$deliveryPincode = is_string($body['deliveryPincode'] ?? null) ? trim($body['deliveryPincode']) : '';
if (!preg_match($pincodeRegex, $deliveryPincode)) {
    send_json(['error' => 'Please enter a valid 6-digit Indian pin code.'], 400);
}

$items = $body['items'] ?? null;
if (!is_array($items) || count($items) === 0 || count($items) > 25) {
    send_json(['error' => 'Cart must contain between 1 and 25 line items.'], 400);
}

$totalQuantity = 0;
$actualWeightKg = 0.0;
$declaredValue = 0.0;
$maxLength = 53.0;
$maxBreadth = 10.0;
$maxHeight = 10.0;

foreach ($items as $rawItem) {
    if (!is_array($rawItem)) {
        send_json(['error' => 'Invalid cart item payload.'], 400);
    }

    $qty = $rawItem['quantity'] ?? null;
    $weight = $rawItem['weightKg'] ?? null;
    $price = $rawItem['priceInr'] ?? null;

    if (!is_numeric($qty) || (int)$qty != $qty || (int)$qty < 1 || (int)$qty > 500) {
        send_json(['error' => 'Invalid item quantity.'], 400);
    }
    if (!is_numeric($weight) || (float)$weight < 0.05 || (float)$weight > 200) {
        send_json(['error' => 'Invalid item weight.'], 400);
    }
    if (!is_numeric($price) || (float)$price < 1 || (float)$price > 500000) {
        send_json(['error' => 'Invalid item price.'], 400);
    }

    $qtyInt = (int)$qty;
    $totalQuantity += $qtyInt;
    $actualWeightKg += (float)$weight * $qtyInt;
    $declaredValue += (float)$price * $qtyInt;

    $l = is_numeric($rawItem['lengthCm'] ?? null) ? (float)$rawItem['lengthCm'] : 53.0;
    $b = is_numeric($rawItem['breadthCm'] ?? null) ? (float)$rawItem['breadthCm'] : 10.0;
    $h = is_numeric($rawItem['heightCm'] ?? null) ? (float)$rawItem['heightCm'] : 10.0;

    $maxLength = max($maxLength, min(500.0, $l));
    $maxBreadth = max($maxBreadth, min(500.0, $b));
    $maxHeight = max($maxHeight, min(500.0, $h));
}

$cols = (int)ceil(sqrt($totalQuantity));
$rows = (int)ceil($totalQuantity / $cols);
$bundleLengthCm = (int)round($maxLength);
$bundleBreadthCm = (int)round($maxBreadth * $cols);
$bundleHeightCm = (int)round($maxHeight * $rows);

$volumetricWeightKg = round(($bundleLengthCm * $bundleBreadthCm * $bundleHeightCm) / 5000, 2);
$chargeableWeightKg = max(0.5, round(max($actualWeightKg, $volumetricWeightKg), 2));

$couriers = [];
$source = 'estimated_rate_card';
$notice = null;

try {
    $liveRates = fetch_shiprocket_live_rates($config, [
        'pickupPincode' => $pickupPincode,
        'deliveryPincode' => $deliveryPincode,
        'weightKg' => $chargeableWeightKg,
        'lengthCm' => $bundleLengthCm,
        'breadthCm' => $bundleBreadthCm,
        'heightCm' => $bundleHeightCm,
        'declaredValue' => $declaredValue,
    ]);

    if ($liveRates !== null && count($liveRates) > 0) {
        $couriers = $liveRates;
        $source = 'shiprocket_live';
    } elseif ($liveRates !== null && count($liveRates) === 0) {
        send_json([
            'error' => "No Shiprocket courier currently services pin code {$deliveryPincode} from {$pickupPincode}.",
        ], 404);
    } else {
        $couriers = build_fallback_rates($pickupPincode, $deliveryPincode, $chargeableWeightKg, $totalQuantity);
        $source = 'estimated_rate_card';
        $notice = 'Using weight-and-zone rate estimator. Configure api/config.php on InfinityFree for live carrier quotes.';
    }
} catch (Throwable $e) {
    $srMsg = $e->getMessage();
    $couriers = build_fallback_rates($pickupPincode, $deliveryPincode, $chargeableWeightKg, $totalQuantity);
    $source = 'estimated_rate_card';
    $notice = (str_contains($srMsg, '422') || stripos($srMsg, 'incorrect') !== false)
        ? 'Shiprocket API login rejected (check API User email/password in api/config.php); showing zone-calibrated estimate.'
        : 'Shiprocket live API temporarily unreachable; showing zone-calibrated shipping estimate.';
}

$response = [
    'pickupPincode' => $pickupPincode,
    'deliveryPincode' => $deliveryPincode,
    'totalQuantity' => $totalQuantity,
    'actualWeightKg' => round($actualWeightKg, 2),
    'volumetricWeightKg' => $volumetricWeightKg,
    'chargeableWeightKg' => $chargeableWeightKg,
    'dimensionsCm' => [
        'length' => $bundleLengthCm,
        'breadth' => $bundleBreadthCm,
        'height' => $bundleHeightCm,
    ],
    'source' => $source,
    'couriers' => $couriers,
];

if ($notice !== null) {
    $response['notice'] = $notice;
}

send_json($response);
