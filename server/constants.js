// Shared reference data. Served to the frontend through /api/config so both sides agree.
export const BRAND = process.env.BRAND_NAME || 'Whisk and Quote';

// Cake occasions/styles. A request for a cake uses one of these as its type.
export const CAKE_CATEGORIES = [
  'Birthday', 'Wedding', 'Anniversary', 'Kids theme', 'Photo cake', 'Fondant / sculpted',
  'Baby shower', 'Corporate', 'Other',
];
// Other baked goods customers can ask for. These are counted in pieces, not kg.
export const BAKED_ITEMS = [
  'Cupcakes', 'Brownies', 'Cookies', 'Pastries', 'Donuts', 'Jar cakes & desserts', 'Dessert box / hamper', 'Breads & buns',
];
// Used to be a separate choice next to "Cupcakes", so bakers who picked it missed cupcake requests. Saved uses still count as Cupcakes.
export const OLD_CUPCAKES = 'Cupcakes / dessert table';
export const CATEGORIES = [...CAKE_CATEGORIES, ...BAKED_ITEMS];
export const isBakedItem = (type) => BAKED_ITEMS.includes(type);
export const FLAVORS = [
  'Chocolate truffle', 'Black forest', 'Red velvet', 'Vanilla', 'Butterscotch', 'Pineapple',
  'Fresh fruit', 'Strawberry', 'Mango', 'Coffee / mocha', 'Biscoff / lotus', 'Cheesecake', 'Other / custom',
];
// Neighbourhoods offered for Hyderabad (GHMC and surrounding suburbs). Added on start-up if missing; admins can turn any off or add more.
export const HYDERABAD_AREAS = [
  'A S Rao Nagar', 'Abids', 'Addagutta', 'Adibatla', 'Adikmet', 'Afzal Gunj', 'Aghapura', 'Aliabad', 'Alkapuri',
  'Allapur', 'Allwyn Colony', 'Almasguda', 'Alwal', 'Ambedkar Nagar', 'Amberpet', 'Ameenpur', 'Ameerpet',
  'Anandbagh', 'Annojiguda', 'Appa Junction', 'Aramghar', 'Ashok Nagar', 'Asif Nagar', 'Attapur', 'Auto Nagar',
  'Azamabad', 'Azampura', 'Aziz Nagar', 'Bachupally', 'Badangpet', 'Bagh Amberpet', 'Bagh Lingampally',
  'Bahadurguda', 'Bahadurpally', 'Bahadurpura', 'Bairamalguda', 'Bakaram', 'Balanagar', 'Balapur', 'Balkampet',
  'Bandlaguda', 'Bandlaguda Jagir', 'Banjara Hills', 'Bank Colony', 'Bansilalpet', 'Barkas', 'Barkatpura',
  'Basheerbagh', 'Beeramguda', 'Begum Bazaar', 'Begumpet', 'Bharat Nagar', 'Bhavani Nagar', 'BHEL', 'Bhoiguda',
  'Bholakpur', 'Boduppal', 'Bolarum', 'Bollaram', 'Borabanda', 'Botanical Garden', 'Bowenpally', 'Bowrampet',
  'Budvel', 'Chaderghat', 'Chaitanyapuri', 'Champapet', 'Chanchalguda', 'Chanda Nagar', 'Chandrayangutta',
  'Chappal Bazaar', 'Charlapally', 'Charminar', 'Chatta Bazaar', 'Chengicherla', 'Cherlapally', 'Chevella',
  'Chikkadpally', 'Chilkalguda', 'Chintal', 'Chintalkunta', 'Chintalmet', 'Dabeerpura', 'Dammaiguda', 'Darulshifa',
  'Devender Nagar', 'Dhoolpet', 'Dilsukhnagar', 'Domalguda', 'Dulapally', 'Dundigal', 'East Marredpally', 'ECIL',
  'Edi Bazaar', 'Erragadda', 'Erramanzil', 'Falaknuma', 'Fateh Nagar', 'Feelkhana', 'Film Nagar',
  'Financial District', 'Gachibowli', 'Gaddiannaram', 'Gagan Mahal', 'Gaganpahad', 'Gajularamaram', 'Gandhi Nagar',
  'Gandimaisamma', 'Gandipet', 'Gautam Nagar', 'Ghatkesar', 'Golconda', 'Golnaka', 'Gopanpally', 'Gosha Mahal',
  'Gowlidoddi', 'Gudimalkapur', 'Gulzar Houz', 'Gundlapochampally', 'Gunfoundry', 'Habsiguda', 'Hafeezpet',
  'Hakimpet', 'Hasmathpet', 'Hastinapuram', 'Hayathnagar', 'Himayat Sagar', 'Himayatnagar', 'Hitech City',
  'Humayun Nagar', 'Hussaini Alam', 'Hyderguda', 'Hyderguda (Attapur)', 'Hydernagar', 'Hydershakote',
  'Ibrahimpatnam', 'IDA Bollaram', 'IDA Jeedimetla', 'IDA Uppal', 'Indira Nagar', 'Isnapur', 'Jagadgirigutta',
  'Jahanuma', 'Jalpally', 'Jambagh', 'Jawahar Nagar', 'Jeedimetla', 'Jillelguda', 'Jiyaguda', 'Jubilee Hills',
  'Kachiguda', 'Kakaguda', 'Kakatiya Nagar', 'Kalasiguda', 'Kali Kabar', 'Kalyan Nagar', 'Kamala Nagar',
  'Kanchanbagh', 'Kandlakoya', 'Kapra', 'Karkhana', 'Karmanghat', 'Karwan', 'Katedan', 'Kavadiguda', 'Keesara',
  'Khairatabad', 'Khajaguda', 'Khanamet', 'King Koti', 'Kishanbagh', 'Kismatpur', 'Kistareddypet', 'Kokapet',
  'Kollur', 'Kompally', 'Kondapur', 'Kongara Kalan', 'Korremula', 'Kothaguda', 'Kothapet', 'Kothur', 'Koti',
  'Kowkur', 'KPHB Colony', 'Kukatpally', 'Kundanbagh', 'Kushaiguda', 'Lakdikapul', 'Lal Bazaar', 'Lal Darwaza',
  'Lalaguda', 'Langar Houz', 'LB Nagar', 'Lingampally', 'Lothkunta', 'Macha Bolarum', 'Macha Bollaram', 'Madannapet',
  'Madhapur', 'Madhura Nagar', 'Madinaguda', 'Maheshwaram', 'Mailardevpally', 'Maisaram', 'Majidpur', 'Malakpet',
  'Malkajgiri', 'Mallampet', 'Mallapur', 'Mallepally', 'Manchirevula', 'Mangalhat', 'Mangalpally', 'Manikonda',
  'Mansoorabad', 'Marredpally', 'Masab Tank', 'Masjid Banda', 'Medchal', 'Medipally', 'Meerpet', 'Mehdipatnam',
  'Mettuguda', 'Minister Road', 'Mir Alam Tank', 'Mir Chowk', 'Miyapur', 'Moghalpura', 'Moinabad', 'Mokila',
  'Monda Market', 'Moosapet', 'Moosarambagh', 'Moti Nagar', 'Moula Ali', 'Mozamjahi Market', 'Murad Nagar',
  'Musheerabad', 'Mustaidpura', 'Nacharam', 'Nadergul', 'Nagaram', 'Nagole', 'Nallagandla', 'Nallakunta', 'Nampally',
  'Nanakramguda', 'Nanal Nagar', 'Narapally', 'Narayanguda', 'Narsingi', 'Neknampur', 'Neredmet', 'New Bowenpally',
  'New Malakpet', 'New Nallakunta', 'Nizampet', 'Old Alwal', 'Old Bowenpally', 'Old Malakpet', 'Osman Gunj',
  'Osman Nagar', 'Padma Colony', 'Padmarao Nagar', 'Pahadi Shareef', 'Panjagutta', 'Paradise', 'Paramount Colony',
  'Parsigutta', 'Patancheru', 'Peerzadiguda', 'Pet Basheerabad', 'Pocharam', 'Pragathi Nagar', 'Prakash Nagar',
  'Puppalaguda', 'Puranapul', 'Purani Haveli', 'Quthbullapur', 'Rahmath Nagar', 'Raidurg', 'Rajendranagar',
  'Ramakrishnapuram', 'Ramanthapur', 'Ramkote', 'Ramnagar', 'Rampally', 'Rangareddy Nagar', 'Rasoolpura', 'RC Puram',
  'Red Hills', 'Regimental Bazaar', 'Risala Bazaar', 'Safilguda', 'Sagar Ring Road', 'Saidabad', 'Saifabad',
  'Sainikpuri', 'Sanath Nagar', 'Santosh Nagar', 'Saroor Nagar', 'Secunderabad', 'Serilingampally', 'Shadnagar',
  'Shah Ali Banda', 'Shaheen Nagar', 'Shaikpet', 'Shamirpet', 'Shamshabad', 'Shankarpally', 'Shanti Nagar',
  'Shapur Nagar', 'Shastripuram', 'Shivam Road', 'Siddiamber Bazaar', 'Sikh Village', 'Sindhi Colony',
  'Sitaphalmandi', 'Snehapuri Colony', 'Somajiguda', 'SR Nagar', 'Srinagar Colony', 'Sriram Nagar', 'St Johns Road',
  'Subhash Nagar', 'Suchitra', 'Sultan Bazaar', 'Sun City', 'Suraram', 'Tadbund', 'Talabkatta', 'Tappachabutra',
  'Tarnaka', 'Telecom Nagar', 'Tellapur', 'Thumkunta', 'Tilak Nagar', 'Tirumalagiri', 'Tolichowki', 'Trimulgherry',
  'Tukkuguda', 'Turkapally', 'Turkayamjal', 'Uppal', 'Upparpally', 'Vanasthalipuram', 'Vasavi Nagar',
  'Vengal Rao Nagar', 'Venkatapuram', 'Vidyanagar', 'Vijay Nagar Colony', 'Vijayanagar Colony', 'Vinayak Nagar',
  'Vivekananda Nagar', 'Walker Town', 'Warasiguda', 'West Marredpally', 'Whitefields', 'Yakutpura', 'Yamnampet',
  'Yapral', 'Yellareddyguda', 'Yousufguda', 'Zamistanpur', 'Ziaguda',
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
  delivery_fee: '100',              // rupees for a delivery up to delivery_base_km; also used when the distance is unknown
  delivery_base_km: '5',
  delivery_per_km: '0',             // rupees for each further km
  car_fee: '100',                   // the same for orders that need a car
  car_base_km: '5',
  car_per_km: '0',
  scooter_max_kg: '2',              // heavier or tiered cakes go by car
  scooter_max_pieces: '24',         // cupcakes, brownies…: larger orders go by car
  delivery_max_km: '60',
  rider_lead_hours: '3',            // with a delivery service: book the rider this long before the delivery time
  auto_complete_hours: '24',        // delivered orders complete automatically after this long
};
