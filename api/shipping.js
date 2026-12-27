
const { quote } = require('./_shipping');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const { items, zip } = req.body || {};
    const q = await quote(items, zip);
    res.status(200).json({ subtotal: q.subtotal, shipping: q.shipping, tax: q.tax, total: q.total, source: q.source });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
