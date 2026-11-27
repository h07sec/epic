import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const PINCODE_REGEX = /^[1-9][0-9]{5}$/;

interface ShippingItemInput {
  productId?: string;
  name?: string;
  weightKg: number;
  lengthCm?: number;
  breadthCm?: number;
  heightCm?: number;
  quantity: number;
  priceInr: number;
}

interface CourierOption {
  courierCompanyId: number;
  courierName: string;
  rateInr: number;
  freightCharge: number;
  estimatedDeliveryDays: string;
  etd: string;
  rating: number;
  isRecommended: boolean;
}

// Cached Shiprocket JWT token in memory (never exposed to browser)
let cachedToken: string | null = null;
let cachedTokenExpiresAt = 0;

async function getShiprocketToken(forceRefresh = false): Promise<string | null> {
  const email = process.env.SHIPROCKET_EMAIL?.trim();
  const password = process.env.SHIPROCKET_PASSWORD?.trim();
  if (!email || !password) {
    return null;
  }

  const now = Date.now();
  if (!forceRefresh && cachedToken && now < cachedTokenExpiresAt) {
    return cachedToken;
  }

  const response = await fetch('https://apiv2.shiprocket.in/v1/external/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Shiprocket auth failed (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as { token?: string };
  if (!data.token) {
    throw new Error('Shiprocket auth response missing token');
  }

  cachedToken = data.token;
  // Shiprocket tokens last 10 days; refresh every 8 days proactively
  cachedTokenExpiresAt = now + 8 * 24 * 60 * 60 * 1000;
  return cachedToken;
}

function getZoneMultiplier(pickupPincode: string, deliveryPincode: string): {
  zoneLabel: string;
  baseRate500g: number;
  per500gStep: number;
  baseDays: number;
} {
  const p2 = pickupPincode.slice(0, 2);
  const d2 = deliveryPincode.slice(0, 2);
  const p3 = pickupPincode.slice(0, 3);
  const d3 = deliveryPincode.slice(0, 3);

  // Same city (e.g. Indore 452xxx -> 452xxx)
  if (p3 === d3) {
    return { zoneLabel: 'Intra-City', baseRate500g: 75, per500gStep: 35, baseDays: 2 };
  }
  // Same state / MP circle (45x - 48x)
  const pNum = Number(p2);
  const dNum = Number(d2);
  if (pNum >= 45 && pNum <= 48 && dNum >= 45 && dNum <= 48) {
    return { zoneLabel: 'Regional MP', baseRate500g: 95, per500gStep: 42, baseDays: 3 };
  }
  // North-East / J&K / Special zones (18, 19, 78, 79, 737, 744)
  if ([18, 19, 78, 79].includes(dNum) || deliveryPincode.startsWith('744')) {
    return { zoneLabel: 'Special / Remote', baseRate500g: 160, per500gStep: 78, baseDays: 6 };
  }
  // Major Metro hubs (Delhi NCR 11/20, Mumbai 40, Pune 41, Ahmedabad 38, Bengaluru 56, Hyderabad 50, Chennai 60, Kolkata 70)
  if ([11, 20, 38, 40, 41, 50, 56, 60, 70].includes(dNum)) {
    return { zoneLabel: 'Metro Corridor', baseRate500g: 115, per500gStep: 52, baseDays: 4 };
  }
  // Rest of India
  return { zoneLabel: 'Rest of India', baseRate500g: 130, per500gStep: 60, baseDays: 5 };
}

function buildFallbackRates(
  pickupPincode: string,
  deliveryPincode: string,
  chargeableWeightKg: number,
  totalQuantity: number
): CourierOption[] {
  const zone = getZoneMultiplier(pickupPincode, deliveryPincode);
  // 0.5 kg slab increments so every additional roll/panel increases the shipping charge cleanly
  const slabs = Math.max(1, Math.ceil(chargeableWeightKg / 0.5));
  const extraSlabs = slabs - 1;
  const surfaceRate = Math.round(zone.baseRate500g + extraSlabs * zone.per500gStep + (totalQuantity > 1 ? (totalQuantity - 1) * 12 : 0));
  const expressRate = Math.round(surfaceRate * 1.28);
  const priorityAirRate = Math.round(surfaceRate * 1.48);

  const makeEtd = (days: number) => {
    const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  return [
    {
      courierCompanyId: 101,
      courierName: `Delhivery Surface (${zone.zoneLabel})`,
      rateInr: surfaceRate,
      freightCharge: surfaceRate,
      estimatedDeliveryDays: `${zone.baseDays}-${zone.baseDays + 2} days`,
      etd: makeEtd(zone.baseDays + 1),
      rating: 4.6,
      isRecommended: true,
    },
    {
      courierCompanyId: 102,
      courierName: 'Xpressbees Standard',
      rateInr: expressRate,
      freightCharge: expressRate,
      estimatedDeliveryDays: `${Math.max(2, zone.baseDays - 1)}-${zone.baseDays + 1} days`,
      etd: makeEtd(zone.baseDays),
      rating: 4.5,
      isRecommended: false,
    },
    {
      courierCompanyId: 103,
      courierName: 'Blue Dart Air',
      rateInr: priorityAirRate,
      freightCharge: priorityAirRate,
      estimatedDeliveryDays: `${Math.max(1, zone.baseDays - 2)}-${zone.baseDays} days`,
      etd: makeEtd(Math.max(2, zone.baseDays - 1)),
      rating: 4.8,
      isRecommended: false,
    },
  ];
}

async function fetchShiprocketLiveRates(params: {
  pickupPincode: string;
  deliveryPincode: string;
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  declaredValue: number;
}): Promise<CourierOption[] | null> {
  const token = await getShiprocketToken(false);
  if (!token) return null;

  const query = new URLSearchParams({
    pickup_postcode: params.pickupPincode,
    delivery_postcode: params.deliveryPincode,
    weight: params.weightKg.toFixed(2),
    cod: '0',
    declared_value: String(Math.round(params.declaredValue)),
    length: String(Math.round(params.lengthCm)),
    breadth: String(Math.round(params.breadthCm)),
    height: String(Math.round(params.heightCm)),
  });

  const callApi = async (bearerToken: string) =>
    fetch(`https://apiv2.shiprocket.in/v1/external/courier/serviceability/?${query.toString()}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
      },
    });

  let resp = await callApi(token);
  if (resp.status === 401) {
    const freshToken = await getShiprocketToken(true);
    if (!freshToken) return null;
    resp = await callApi(freshToken);
  }

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Shiprocket serviceability error (${resp.status}): ${text}`);
  }

  const json = (await resp.json()) as {
    status?: number;
    data?: {
      recommended_courier_company_id?: number;
      available_courier_companies?: Array<{
        courier_company_id: number;
        courier_name: string;
        rate: number;
        freight_charge?: number;
        estimated_delivery_days?: string;
        etd?: string;
        rating?: number;
      }>;
    };
  };

  const companies = json.data?.available_courier_companies ?? [];
  if (companies.length === 0) {
    return [];
  }

  const recommendedId = json.data?.recommended_courier_company_id;
  const sorted = [...companies]
    .filter((c) => typeof c.rate === 'number' && c.rate > 0)
    .sort((a, b) => a.rate - b.rate)
    .slice(0, 6);

  return sorted.map((c, idx) => ({
    courierCompanyId: c.courier_company_id,
    courierName: c.courier_name,
    rateInr: Math.ceil(c.rate),
    freightCharge: Math.ceil(c.freight_charge ?? c.rate),
    estimatedDeliveryDays: c.estimated_delivery_days ? `${c.estimated_delivery_days} days` : '3-5 days',
    etd: c.etd || '3-5 business days',
    rating: Number(c.rating ?? 4.5),
    isRecommended: recommendedId ? c.courier_company_id === recommendedId : idx === 0,
  }));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'epic-walls-api' });
  });

  app.get('/api/shipping/status', async (_req: Request, res: Response) => {
    const configured = Boolean(
      process.env.SHIPROCKET_EMAIL?.trim() && process.env.SHIPROCKET_PASSWORD?.trim()
    );
    const defaultPickupPincode = process.env.SHIPROCKET_PICKUP_PINCODE?.trim() || '452014';

    if (!configured) {
      res.json({
        configured: false,
        authenticated: false,
        defaultPickupPincode,
      });
      return;
    }

    try {
      const token = await getShiprocketToken(false);
      res.json({
        configured: true,
        authenticated: Boolean(token),
        defaultPickupPincode,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Shiprocket authentication failed.';
      res.json({
        configured: true,
        authenticated: false,
        authError: msg.includes('422') || msg.includes('incorrect')
          ? 'Shiprocket rejected the login credentials (HTTP 422). Ensure you created a dedicated API User under Settings → API → Configure in Shiprocket and entered that API User email & password.'
          : msg,
        defaultPickupPincode,
      });
    }
  });

  app.post('/api/shipping/rates', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        pickupPincode?: unknown;
        deliveryPincode?: unknown;
        items?: unknown;
      };

      const pickupPincode =
        typeof body.pickupPincode === 'string' && PINCODE_REGEX.test(body.pickupPincode.trim())
          ? body.pickupPincode.trim()
          : process.env.SHIPROCKET_PICKUP_PINCODE?.trim() || '452014';

      const deliveryPincode =
        typeof body.deliveryPincode === 'string' ? body.deliveryPincode.trim() : '';

      if (!PINCODE_REGEX.test(deliveryPincode)) {
        res.status(400).json({ error: 'Please enter a valid 6-digit Indian pin code.' });
        return;
      }

      if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 25) {
        res.status(400).json({ error: 'Cart must contain between 1 and 25 line items.' });
        return;
      }

      let totalQuantity = 0;
      let actualWeightKg = 0;
      let declaredValue = 0;
      let maxLength = 53;
      let maxBreadth = 10;
      let maxHeight = 10;

      for (const rawItem of body.items as ShippingItemInput[]) {
        const qty = Number(rawItem?.quantity);
        const weight = Number(rawItem?.weightKg);
        const price = Number(rawItem?.priceInr);

        if (!Number.isInteger(qty) || qty < 1 || qty > 500) {
          res.status(400).json({ error: 'Invalid item quantity.' });
          return;
        }
        if (!Number.isFinite(weight) || weight < 0.05 || weight > 200) {
          res.status(400).json({ error: 'Invalid item weight.' });
          return;
        }
        if (!Number.isFinite(price) || price < 1 || price > 500000) {
          res.status(400).json({ error: 'Invalid item price.' });
          return;
        }

        totalQuantity += qty;
        actualWeightKg += weight * qty;
        declaredValue += price * qty;

        const l = Number(rawItem?.lengthCm) || 53;
        const b = Number(rawItem?.breadthCm) || 10;
        const h = Number(rawItem?.heightCm) || 10;
        maxLength = Math.max(maxLength, Math.min(500, l));
        maxBreadth = Math.max(maxBreadth, Math.min(500, b));
        maxHeight = Math.max(maxHeight, Math.min(500, h));
      }

      // Bundle dimensions scale cleanly as wallpaper rolls / panels increase
      const cols = Math.ceil(Math.sqrt(totalQuantity));
      const rows = Math.ceil(totalQuantity / cols);
      const bundleLengthCm = Math.round(maxLength);
      const bundleBreadthCm = Math.round(maxBreadth * cols);
      const bundleHeightCm = Math.round(maxHeight * rows);

      const volumetricWeightKg = Number(
        ((bundleLengthCm * bundleBreadthCm * bundleHeightCm) / 5000).toFixed(2)
      );
      const chargeableWeightKg = Math.max(
        0.5,
        Number(Math.max(actualWeightKg, volumetricWeightKg).toFixed(2))
      );

      let couriers: CourierOption[] = [];
      let source: 'shiprocket_live' | 'estimated_rate_card' = 'estimated_rate_card';
      let notice: string | undefined;

      try {
        const liveRates = await fetchShiprocketLiveRates({
          pickupPincode,
          deliveryPincode,
          weightKg: chargeableWeightKg,
          lengthCm: bundleLengthCm,
          breadthCm: bundleBreadthCm,
          heightCm: bundleHeightCm,
          declaredValue,
        });

        if (liveRates !== null && liveRates.length > 0) {
          couriers = liveRates;
          source = 'shiprocket_live';
        } else if (liveRates !== null && liveRates.length === 0) {
          res.status(404).json({
            error: `No Shiprocket courier currently services pin code ${deliveryPincode} from ${pickupPincode}.`,
          });
          return;
        } else {
          couriers = buildFallbackRates(pickupPincode, deliveryPincode, chargeableWeightKg, totalQuantity);
          source = 'estimated_rate_card';
          notice = 'Using weight-and-zone rate estimator. Add SHIPROCKET_EMAIL & SHIPROCKET_PASSWORD in Secrets for live carrier quotes.';
        }
      } catch (srErr) {
        console.error('Shiprocket live API error, falling back to zone rate card:', srErr);
        const srMsg = srErr instanceof Error ? srErr.message : '';
        couriers = buildFallbackRates(pickupPincode, deliveryPincode, chargeableWeightKg, totalQuantity);
        source = 'estimated_rate_card';
        notice = srMsg.includes('422') || srMsg.includes('incorrect')
          ? 'Shiprocket API login rejected (check API User email/password in Secrets); showing zone-calibrated estimate.'
          : 'Shiprocket live API temporarily unreachable; showing zone-calibrated shipping estimate.';
      }

      res.json({
        pickupPincode,
        deliveryPincode,
        totalQuantity,
        actualWeightKg: Number(actualWeightKg.toFixed(2)),
        volumetricWeightKg,
        chargeableWeightKg,
        dimensionsCm: {
          length: bundleLengthCm,
          breadth: bundleBreadthCm,
          height: bundleHeightCm,
        },
        source,
        notice,
        couriers,
      });
    } catch (error) {
      console.error('Shipping calculation error:', error);
      res.status(500).json({ error: 'Unable to calculate shipping rates right now.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));

  if (isProd) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Epic Walls server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Epic Walls server:', err);
  process.exit(1);
});
