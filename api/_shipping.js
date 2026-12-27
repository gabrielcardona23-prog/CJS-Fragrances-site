
// Prices and weights are set here. Prices are in cents.
const SIZES = {
  '50ml':   { label: '50ml',          cents: 3000, oz: 9 },
  '100ml':  { label: '100ml',         cents: 5500, oz: 14 },
  'roll':   { label: '1/3oz roll-on', cents: 700,  oz: 3 },
};
const PACKAGING_OZ = 4;          // box, padding, mailer
const MAX_QTY_PER_LINE = 25;

function cleanItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 40) throw new Error('Your cart is empty.');
  return items.map((it) => {
    const size = SIZES[it.size];
    const qty = Math.floor(Number(it.qty));
    if (!size) throw new Error('Unknown size.');
    if (!(qty >= 1 && qty <= MAX_QTY_PER_LINE)) throw new Error('Invalid quantity.');
    return { code: String(it.code || '').slice(0, 40), name: String(it.name || '').slice(0, 120), size: it.size, qty };
  });
}

function totals(items) {
  let subtotal = 0, oz = PACKAGING_OZ, count = 0;
  for (const it of items) {
    subtotal += SIZES[it.size].cents * it.qty;
    oz += SIZES[it.size].oz * it.qty;
    count += it.qty;
  }
  return { subtotal, oz, count };
}

// Fallback estimate (USPS Ground Advantage retail, typical zones) used when live rates are unavailable.
function estimateCents(oz) {
  const lb = oz / 16;
  if (lb <= 1) return 1200;
  if (lb <= 2) return 1400;
  if (lb <= 3) return 1600;
  if (lb <= 5) return 1900;
  if (lb <= 10) return 2500;
  return 3500;
}

async function uspsToken() {
  const r = await fetch('https://apis.usps.com/oauth2/v3/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.USPS_CLIENT_ID,
      client_secret: process.env.USPS_CLIENT_SECRET,
      grant_type: 'client_credentials',
    }),
  });
  if (!r.ok) throw new Error('USPS auth ' + r.status);
  return (await r.json()).access_token;
}

async function uspsRateCents(oz, count, zip) {
  const token = await uspsToken();
  const big = count > 3;
  const body = {
    originZIPCode: process.env.ORIGIN_ZIP,
    destinationZIPCode: zip,
    weight: Math.max(0.1, Math.round((oz / 16) * 100) / 100),
    length: big ? 12 : 9,
    width: big ? 9 : 6,
    height: big ? 6 : 4,
    mailClass: 'USPS_GROUND_ADVANTAGE',
    processingCategory: 'MACHINABLE',
    rateIndicator: 'SP',
    destinationEntryFacilityType: 'NONE',
    priceType: 'RETAIL',
    mailingDate: new Date().toISOString().slice(0, 10),
  };
  const r = await fetch('https://apis.usps.com/prices/v3/base-rates/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error('USPS rates ' + r.status);
  const j = await r.json();
  const price = Number(j.totalBasePrice);
  if (!(price > 0)) throw new Error('USPS rates empty');
  return Math.round(price * 100);
}

// Connecticut sales tax: 6.35% on goods and shipping when the order ships to a Connecticut ZIP (060-069).
const TAX_RATE = Number(process.env.TAX_RATE || 0.0635);
function taxCents(zip, subtotal, shipping) {
  const z = Number(String(zip).slice(0, 3));
  return z >= 60 && z <= 69 ? Math.round((subtotal + shipping) * TAX_RATE) : 0;
}

async function quote(rawItems, zip) {
  const items = cleanItems(rawItems);
  zip = String(zip || '').trim().slice(0, 5);
  if (!/^\d{5}$/.test(zip)) throw new Error('Enter a valid 5-digit US ZIP code.');
  const t = totals(items);
  let ship, source = 'estimate';
  const live = process.env.USPS_CLIENT_ID && process.env.USPS_CLIENT_SECRET && process.env.ORIGIN_ZIP;
  if (live) {
    try { ship = await uspsRateCents(t.oz, t.count, zip); source = 'usps'; }
    catch (e) { console.error(e.message); }
  }
  if (ship === undefined) ship = estimateCents(t.oz);
  ship += Math.round(Number(process.env.HANDLING_FEE || 0) * 100);
  const tax = taxCents(zip, t.subtotal, ship);
  return { items, zip, subtotal: t.subtotal, shipping: ship, tax, total: t.subtotal + ship + tax, source };
}

module.exports = { SIZES, quote, taxCents, TAX_RATE };
