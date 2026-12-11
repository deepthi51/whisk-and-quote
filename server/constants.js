// Shared reference data. Served to the frontend through /api/config so both sides agree.
export const BRAND = process.env.BRAND_NAME || 'Whisk and Quote';

// Cake occasions/styles. A request for a cake uses one of these as its type.
export const CAKE_CATEGORIES = [
  'Birthday', 'Wedding', 'Anniversary', 'Kids theme', 'Photo cake', 'Fondant / sculpted',
  'Baby shower', 'Corporate', 'Cupcakes / dessert table', 'Other',
];
// Other baked goods customers can ask for. These are counted in pieces, not kg.
export const BAKED_ITEMS = [
  'Cupcakes', 'Brownies', 'Cookies', 'Pastries', 'Donuts', 'Jar cakes & desserts', 'Dessert box / hamper', 'Breads & buns',
];
export const CATEGORIES = [...CAKE_CATEGORIES, ...BAKED_ITEMS];
export const isBakedItem = (type) => BAKED_ITEMS.includes(type);
export const FLAVORS = [
  'Chocolate truffle', 'Black forest', 'Red velvet', 'Vanilla', 'Butterscotch', 'Pineapple',
  'Fresh fruit', 'Strawberry', 'Mango', 'Coffee / mocha', 'Biscoff / lotus', 'Cheesecake', 'Other / custom',
];
export const SHAPES = ['Round', 'Square', 'Heart', 'Rectangle', 'Tiered', 'Number / letter', 'Custom shape'];
export const EGG_PREFS = ['egg', 'eggless', 'either'];
export const FULFILMENT = ['delivery', 'pickup', 'either'];
export const BAKERY_TYPES = ['shop', 'home'];

export const ORDER_STATUSES = [
  'pending_booking', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'completed', 'cancelled',
];

// 1 kg of cake is commonly quoted as serving ~10 people. Used only to compare servings with weight.
export const SERVINGS_PER_KG = 10;

export const DEFAULT_SETTINGS = {
  pilot_free: 'true',               // while true, no commission is ever charged
  commission_enabled: 'false',
  commission_percent: '8',          // applied to completed orders only, and only when enabled and pilot is over
  subscriptions_enabled: 'false',
  promoted_enabled: 'true',         // promoted listings are always labelled "Promoted"
  quote_window_hours: '48',         // how long bakeries may quote
  min_lead_hours: '12',             // earliest delivery from now
  max_bakeries_per_request: '15',
  booking_hold_minutes: '120',      // time a customer has to complete booking after accepting a quote
  timezone_offset_minutes: '330',   // Asia/Kolkata. Delivery dates/times are interpreted in this offset.
  auto_complete_hours: '24',        // delivered orders complete automatically after this long
};
