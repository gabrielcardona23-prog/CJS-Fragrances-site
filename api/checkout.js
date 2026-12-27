
const Stripe = require('stripe');
const { SIZES, quote, TAX_RATE } = require('./_shipping');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('Checkout is not configured yet.');
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const { items, zip } = req.body || {};
    const q = await quote(items, zip);
    const origin = process.env.SITE_URL || ('https://' + req.headers.host);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: q.items.map((it) => ({
        quantity: it.qty,
        price_data: {
          currency: 'usd',
          unit_amount: SIZES[it.size].cents,
          product_data: { name: (it.code + ' ' + SIZES[it.size].label).trim(), description: it.name || undefined },
        },
      })).concat(q.tax > 0 ? [{
        quantity: 1,
        price_data: { currency: 'usd', unit_amount: q.tax, product_data: { name: 'Connecticut sales tax (' + (TAX_RATE * 100).toFixed(2) + '%)', description: 'On merchandise and shipping' } },
      }] : []),
      shipping_address_collection: { allowed_countries: ['US'] },
      shipping_options: [{
        shipping_rate_data: {
          type: 'fixed_amount',
          fixed_amount: { amount: q.shipping, currency: 'usd' },
          display_name: 'USPS Ground Advantage',
          delivery_estimate: { minimum: { unit: 'business_day', value: 2 }, maximum: { unit: 'business_day', value: 7 } },
        },
      }],
      phone_number_collection: { enabled: true },
      metadata: { ship_zip: q.zip, rate_source: q.source, tax_cents: String(q.tax) },
      success_url: origin + '/success',
      cancel_url: origin + '/#collection',
    });
    res.status(200).json({ url: session.url });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
};
