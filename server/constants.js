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
// Neighbourhoods offered for Hyderabad. Added on start-up if missing; admins can turn any off or add more.
export const HYDERABAD_AREAS = [
  'A S Rao Nagar', 'Abids', 'Adikmet', 'Afzal Gunj', 'Alkapuri', 'Alwal', 'Amberpet', 'Ameerpet', 'Attapur', 'Azamabad',
  'Bachupally', 'Badangpet', 'Bahadurpura', 'Balanagar', 'Banjara Hills', 'Barkatpura', 'Begum Bazaar', 'Begumpet',
  'BHEL', 'Bholakpur', 'Boduppal', 'Bolarum', 'Borabanda', 'Bowenpally', 'Chaderghat', 'Champapet', 'Chanda Nagar',
  'Chandrayangutta', 'Charminar', 'Chikkadpally', 'Chintal', 'Dilsukhnagar', 'Domalguda', 'Dundigal', 'ECIL', 'Erragadda',
  'Financial District', 'Gachibowli', 'Gajularamaram', 'Gandipet', 'Ghatkesar', 'Golconda', 'Gopanpally', 'Gowlidoddi',
  'Habsiguda', 'Hafeezpet', 'Hayathnagar', 'Himayatnagar', 'Hitech City', 'Hydernagar', 'Hyderguda', 'Jeedimetla',
  'Jubilee Hills', 'Kachiguda', 'Kakaguda', 'Kapra', 'Karkhana', 'Karmanghat', 'Khairatabad', 'Kokapet', 'Kompally',
  'Kondapur', 'Kothaguda', 'Kothapet', 'KPHB Colony', 'Kukatpally', 'Lakdikapul', 'Langar Houz', 'LB Nagar', 'Lingampally',
  'Lothkunta', 'Madhapur', 'Madinaguda', 'Malakpet', 'Malkajgiri', 'Mallapur', 'Manikonda', 'Marredpally', 'Masab Tank',
  'Medchal', 'Meerpet', 'Mehdipatnam', 'Miyapur', 'Moosapet', 'Moti Nagar', 'Moula Ali', 'Musheerabad', 'Nacharam',
  'Nagole', 'Nallagandla', 'Nampally', 'Nanakramguda', 'Narayanguda', 'Narsingi', 'Neknampur', 'Neredmet', 'Nizampet',
  'Old Bowenpally', 'Padmarao Nagar', 'Panjagutta', 'Paradise', 'Patancheru', 'Peerzadiguda', 'Pragathi Nagar',
  'Puppalaguda', 'Quthbullapur', 'Rajendranagar', 'Ramanthapur', 'Ramnagar', 'RC Puram', 'Sainikpuri', 'Saidabad',
  'Sanath Nagar', 'Santosh Nagar', 'Saroor Nagar', 'Secunderabad', 'Serilingampally', 'Shaikpet', 'Shamirpet',
  'Shamshabad', 'Somajiguda', 'SR Nagar', 'Suchitra', 'Sun City', 'Tarnaka', 'Tellapur', 'Tirumalagiri', 'Tolichowki', 'Trimulgherry', 'Uppal', 'Vanasthalipuram', 'Vidyanagar', 'West Marredpally',
  'Yapral', 'Yousufguda',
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
