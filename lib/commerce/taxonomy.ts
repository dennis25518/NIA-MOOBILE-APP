/**
 * NIA MOBILE — Category Taxonomy & Attribute Registry
 * Matches NIA-RAILS Core Engine taxonomy model.
 * 
 * Source of Truth: docs/nia-category-taxonomy-data-model.md
 */

export interface SubcategoryItem {
  id: string;
  label: string;
  swahiliLabel?: string;
  icon?: string;
}

export interface MainCategoryItem {
  id: string;
  label: string;
  swahiliLabel: string;
  icon: string; // Ionicons icon name
  subcategories: SubcategoryItem[];
}

export const CANONICAL_CATEGORIES: MainCategoryItem[] = [
  // 1. Electronics & Technology
  {
    id: 'electronics_technology',
    label: 'Electronics & Technology',
    swahiliLabel: 'Kielektroniki & Teknolojia',
    icon: 'phone-portrait-outline',
    subcategories: [
      { id: 'mobile_phones', label: 'Mobile Phones', swahiliLabel: 'Simu za Mkononi', icon: 'phone-portrait-outline' },
      { id: 'tablets', label: 'Tablets', swahiliLabel: 'Kompyuta Mkononi (Tablets)', icon: 'tablet-portrait-outline' },
      { id: 'phone_accessories', label: 'Phone Accessories', swahiliLabel: 'Vifaa vya Simu', icon: 'headset-outline' },
      { id: 'smartwatches', label: 'Smartwatches', swahiliLabel: 'Saa Janja (Smartwatches)', icon: 'watch-outline' },
      { id: 'laptops', label: 'Laptops', swahiliLabel: 'Kompyuta Mpakato (Laptops)', icon: 'laptop-outline' },
      { id: 'desktop_computers', label: 'Desktop Computers', swahiliLabel: 'Kompyuta za Mezani', icon: 'desktop-outline' },
      { id: 'computer_accessories', label: 'Computer Accessories', swahiliLabel: 'Vifaa vya Kompyuta', icon: 'hardware-chip-outline' },
      { id: 'computer_parts', label: 'Computer Parts & Components', swahiliLabel: 'Vipuri vya Kompyuta', icon: 'cube-outline' },
      { id: 'televisions', label: 'Televisions', swahiliLabel: 'Runinga (TVs)', icon: 'tv-outline' },
      { id: 'audio_speakers', label: 'Audio & Speakers', swahiliLabel: 'Mifumo ya Sauti & Spika', icon: 'volume-high-outline' },
      { id: 'cameras_photography', label: 'Cameras & Photography', swahiliLabel: 'Kamera & Picha', icon: 'camera-outline' },
      { id: 'gaming_consoles', label: 'Gaming & Consoles', swahiliLabel: 'Michezo ya Video & Consoles', icon: 'game-controller-outline' },
      { id: 'networking_equipment', label: 'Networking Equipment', swahiliLabel: 'Vifaa vya Mtandao', icon: 'wifi-outline' },
      { id: 'electronic_components', label: 'Electronic Components', swahiliLabel: 'Vipuri vya Kielektroniki', icon: 'flash-outline' },
    ],
  },

  // 2. Vehicles & Transportation
  {
    id: 'vehicles',
    label: 'Vehicles & Transportation',
    swahiliLabel: 'Vyombo vya Moto & Usafiri',
    icon: 'car-sport-outline',
    subcategories: [
      { id: 'cars', label: 'Cars', swahiliLabel: 'Magari', icon: 'car-outline' },
      { id: 'motorcycles_scooters', label: 'Motorcycles & Scooters', swahiliLabel: 'Pikipiki & Skuta', icon: 'bicycle-outline' },
      { id: 'three_wheelers', label: 'Three-Wheelers (Bajaj)', swahiliLabel: 'Bajaji (Miguu Mitatu)', icon: 'car-sport-outline' },
      { id: 'commercial_vehicles', label: 'Commercial Vehicles', swahiliLabel: 'Magari ya Biashara', icon: 'bus-outline' },
      { id: 'trucks_trailers', label: 'Trucks & Trailers', swahiliLabel: 'Malori & Trela', icon: 'trail-sign-outline' },
      { id: 'buses_vans', label: 'Buses & Vans', swahiliLabel: 'Mabasi & Vani', icon: 'bus-outline' },
      { id: 'heavy_machinery', label: 'Heavy Machinery', swahiliLabel: 'Mitambo Mizito', icon: 'construct-outline' },
      { id: 'tractors', label: 'Tractors', swahiliLabel: 'Matrekta', icon: 'cog-outline' },
      { id: 'vehicle_parts_accessories', label: 'Vehicle Parts & Accessories', swahiliLabel: 'Vipuri & Vifaa vya Magari', icon: 'build-outline' },
      { id: 'tyres_wheels', label: 'Tyres & Wheels', swahiliLabel: 'Matairi & Rimu', icon: 'disc-outline' },
      { id: 'boats_marine_equipment', label: 'Boats & Marine Equipment', swahiliLabel: 'Boti & Vifaa vya Majini', icon: 'boat-outline' },
    ],
  },

  // 3. Home, Furniture & Appliances
  {
    id: 'home_furniture',
    label: 'Home, Furniture & Appliances',
    swahiliLabel: 'Samani & Vifaa vya Nyumbani',
    icon: 'home-outline',
    subcategories: [
      { id: 'sofas_living_room', label: 'Sofas & Living Room', swahiliLabel: 'Masofa & Samani za Sebule', icon: 'bed-outline' },
      { id: 'beds_mattresses', label: 'Beds & Mattresses', swahiliLabel: 'Vitanda & Magodoro', icon: 'bed-outline' },
      { id: 'tables_chairs', label: 'Tables & Chairs', swahiliLabel: 'Meza & Viti', icon: 'grid-outline' },
      { id: 'wardrobes_storage', label: 'Wardrobes & Storage', swahiliLabel: 'Kabati za Nguo', icon: 'file-tray-stacked-outline' },
      { id: 'office_furniture', label: 'Office Furniture', swahiliLabel: 'Samani za Ofisi', icon: 'briefcase-outline' },
      { id: 'refrigerators_freezers', label: 'Refrigerators & Freezers', swahiliLabel: 'Friji & Friza', icon: 'snow-outline' },
      { id: 'washing_machines', label: 'Washing Machines', swahiliLabel: 'Mashine za Kufulia', icon: 'water-outline' },
      { id: 'cookers_ovens', label: 'Cookers & Ovens', swahiliLabel: 'Majiko & Tanuri (Ovens)', icon: 'flame-outline' },
      { id: 'microwaves', label: 'Microwaves', swahiliLabel: 'Tanuri ya Microwave', icon: 'radio-outline' },
      { id: 'blenders_mixers', label: 'Blenders & Mixers', swahiliLabel: 'Blenda & Mashine za Kusagia', icon: 'refresh-outline' },
      { id: 'air_conditioners', label: 'Air Conditioners (AC)', swahiliLabel: 'Kiyoyozi (AC)', icon: 'thermometer-outline' },
      { id: 'fans', label: 'Fans', swahiliLabel: 'Panka za Upepo', icon: 'aperture-outline' },
      { id: 'kitchenware_utensils', label: 'Kitchenware & Utensils', swahiliLabel: 'Vyombo vya Jikoni', icon: 'restaurant-outline' },
      { id: 'home_decor', label: 'Home Décor', swahiliLabel: 'Mapambo ya Nyumba', icon: 'color-palette-outline' },
      { id: 'lighting_fixtures', label: 'Lighting & Fixtures', swahiliLabel: 'Taa & Mifumo ya Mwangaza', icon: 'bulb-outline' },
    ],
  },

  // 4. Property & Real Estate
  {
    id: 'property',
    label: 'Property & Real Estate',
    swahiliLabel: 'Nyumba, Viwanja & Majengo',
    icon: 'business-outline',
    subcategories: [
      { id: 'houses_for_sale', label: 'Houses for Sale', swahiliLabel: 'Nyumba Zinazouzwa', icon: 'home-outline' },
      { id: 'houses_for_rent', label: 'Houses for Rent', swahiliLabel: 'Nyumba za Kupanga', icon: 'key-outline' },
      { id: 'apartments_for_sale', label: 'Apartments for Sale', swahiliLabel: 'Apartment Zinazouzwa', icon: 'business-outline' },
      { id: 'apartments_for_rent', label: 'Apartments for Rent', swahiliLabel: 'Apartment za Kupanga', icon: 'business-outline' },
      { id: 'rooms_for_rent', label: 'Rooms for Rent', swahiliLabel: 'Vyumba vya Kupanga', icon: 'enter-outline' },
      { id: 'land_plots', label: 'Land & Plots', swahiliLabel: 'Viwanja & Mashamba', icon: 'map-outline' },
      { id: 'commercial_property', label: 'Commercial Property', swahiliLabel: 'Majengo ya Biashara', icon: 'storefront-outline' },
      { id: 'shops_business_premises', label: 'Shops & Business Premises', swahiliLabel: 'Fremu za Maduka & Biashara', icon: 'cart-outline' },
      { id: 'offices', label: 'Offices', swahiliLabel: 'Ofisi za Kupanga', icon: 'briefcase-outline' },
      { id: 'warehouses', label: 'Warehouses', swahiliLabel: 'Maghala (Godown)', icon: 'cube-outline' },
      { id: 'hotels_lodges', label: 'Hotels & Lodges', swahiliLabel: 'Hoteli & Nyumba za Wageni', icon: 'bed-outline' },
      { id: 'property_management', label: 'Property Management', swahiliLabel: 'Usimamizi wa Majengo (Dalali)', icon: 'person-outline' },
    ],
  },

  // 5. Fashion, Clothing & Accessories
  {
    id: 'fashion',
    label: 'Fashion, Clothing & Accessories',
    swahiliLabel: 'Mitindo, Mavazi & Viatu',
    icon: 'shirt-outline',
    subcategories: [
      { id: 'mens_clothing', label: "Men's Clothing", swahiliLabel: 'Nguo za Kiume', icon: 'shirt-outline' },
      { id: 'womens_clothing', label: "Women's Clothing", swahiliLabel: 'Nguo za Kike', icon: 'woman-outline' },
      { id: 'childrens_clothing', label: "Children's Clothing", swahiliLabel: 'Nguo za Watoto', icon: 'happy-outline' },
      { id: 'mens_shoes', label: "Men's Shoes", swahiliLabel: 'Viatu vya Kiume', icon: 'footsteps-outline' },
      { id: 'womens_shoes', label: "Women's Shoes", swahiliLabel: 'Viatu vya Kike', icon: 'footsteps-outline' },
      { id: 'childrens_shoes', label: "Children's Shoes", swahiliLabel: 'Viatu vya Watoto', icon: 'footsteps-outline' },
      { id: 'bags_handbags', label: 'Bags & Handbags', swahiliLabel: 'Mikoba & Mabegi', icon: 'bag-handle-outline' },
      { id: 'watches', label: 'Watches', swahiliLabel: 'Saa za Mkononi', icon: 'time-outline' },
      { id: 'jewelry', label: 'Jewelry', swahiliLabel: 'Pete, Mikufu & Cheni', icon: 'diamond-outline' },
      { id: 'fashion_accessories', label: 'Fashion Accessories', swahiliLabel: 'Vifaa vya Mitindo (Mikanda, Kofia)', icon: 'glasses-outline' },
      { id: 'sunglasses', label: 'Sunglasses', swahiliLabel: 'Miwani ya Jua', icon: 'glasses-outline' },
    ],
  },

  // 6. Beauty & Personal Care
  {
    id: 'beauty_personal_care',
    label: 'Beauty & Personal Care',
    swahiliLabel: 'Urembo & Usafi Binafsi',
    icon: 'sparkles-outline',
    subcategories: [
      { id: 'skincare', label: 'Skincare', swahiliLabel: 'Utunzaji wa Ngozi', icon: 'flower-outline' },
      { id: 'haircare_products', label: 'Haircare Products', swahiliLabel: 'Bidhaa za Nywele', icon: 'cut-outline' },
      { id: 'wigs_hair_extensions', label: 'Wigs & Hair Extensions', swahiliLabel: 'Mawigi & Nywele za Kubandika', icon: 'sparkles-outline' },
      { id: 'makeup_cosmetics', label: 'Makeup & Cosmetics', swahiliLabel: 'Vipodozi (Make-up)', icon: 'color-palette-outline' },
      { id: 'perfumes_fragrances', label: 'Perfumes & Fragrances', swahiliLabel: 'Manukato & Pafyumu', icon: 'flask-outline' },
      { id: 'personal_hygiene', label: 'Personal Hygiene', swahiliLabel: 'Usafi Binafsi', icon: 'body-outline' },
      { id: 'grooming_products', label: 'Grooming Products', swahiliLabel: 'Vifaa vya Kunyolea & Usafi', icon: 'cut-outline' },
      { id: 'salon_spa_equipment', label: 'Salon & Spa Equipment', swahiliLabel: 'Vifaa vya Saluni & Spa', icon: 'medkit-outline' },
    ],
  },

  // 7. Commercial, Industrial & Business Equipment
  {
    id: 'commercial_equipment',
    label: 'Commercial, Industrial & Business',
    swahiliLabel: 'Vifaa vya Biashara, Viwanda & Uwekezaji',
    icon: 'briefcase-outline',
    subcategories: [
      { id: 'restaurant_catering_equipment', label: 'Restaurant & Catering Equipment', swahiliLabel: 'Vifaa vya Mgahawa & Upishi', icon: 'restaurant-outline' },
      { id: 'retail_shop_equipment', label: 'Retail & Shop Equipment', swahiliLabel: 'Vifaa vya Maduka & Supermarket', icon: 'cart-outline' },
      { id: 'pos_payment_equipment', label: 'POS & Payment Equipment', swahiliLabel: 'Mashine za Malipo (POS)', icon: 'card-outline' },
      { id: 'office_equipment', label: 'Office Equipment', swahiliLabel: 'Mashine za Ofisi (Printers, Photocopy)', icon: 'print-outline' },
      { id: 'industrial_machinery', label: 'Industrial Machinery', swahiliLabel: 'Mitambo ya Viwanda', icon: 'construct-outline' },
      { id: 'generators_power_equipment', label: 'Generators & Power Equipment', swahiliLabel: 'Jenereta & Mifumo ya Umeme', icon: 'flash-outline' },
      { id: 'power_tools', label: 'Power Tools', swahiliLabel: 'Vifaa vya Umeme (Drill, Grinder)', icon: 'hardware-chip-outline' },
      { id: 'hand_tools', label: 'Hand Tools', swahiliLabel: 'Zana za Mikono', icon: 'hammer-outline' },
      { id: 'welding_equipment', label: 'Welding Equipment', swahiliLabel: 'Mashine za Kulehemu (Welding)', icon: 'flame-outline' },
      { id: 'safety_equipment', label: 'Safety Equipment (PPE)', swahiliLabel: 'Vifaa vya Usalama Kazini (PPE)', icon: 'shield-outline' },
      { id: 'businesses_for_sale', label: 'Businesses for Sale', swahiliLabel: 'Biashara Zinazouzwa', icon: 'storefront-outline' },
    ],
  },

  // 8. Building, Construction & Materials
  {
    id: 'repair_construction',
    label: 'Building, Construction & Materials',
    swahiliLabel: 'Ujenzi, Vifaa vya Ujenzi & Ukarabati',
    icon: 'hammer-outline',
    subcategories: [
      { id: 'cement_concrete', label: 'Cement & Concrete Products', swahiliLabel: 'Saruji & Bidhaa za Zege', icon: 'layers-outline' },
      { id: 'roofing_materials', label: 'Roofing Materials', swahiliLabel: 'Mabati & Vifaa vya Kuezeka', icon: 'shield-outline' },
      { id: 'steel_reinforcement_bars', label: 'Steel & Reinforcement Bars (Nondo)', swahiliLabel: 'Nondo & Chuma za Ujenzi', icon: 'barbell-outline' },
      { id: 'bricks_blocks', label: 'Bricks & Blocks', swahiliLabel: 'Tofali & Vitalu vya Ujenzi', icon: 'square-outline' },
      { id: 'timber_wood', label: 'Timber & Wood', swahiliLabel: 'Mbao & Bidhaa za Mbao', icon: 'file-tray-outline' },
      { id: 'sand_aggregates', label: 'Sand & Aggregates', swahiliLabel: 'Mchanga & Kokoto', icon: 'cube-outline' },
      { id: 'tiles_flooring', label: 'Tiles & Flooring', swahiliLabel: 'Tiles & Marumaru', icon: 'grid-outline' },
      { id: 'paints_finishes', label: 'Paints & Finishes', swahiliLabel: 'Rangi za Nyumba', icon: 'color-fill-outline' },
      { id: 'doors_windows', label: 'Doors & Windows', swahiliLabel: 'Milango & Madirisha', icon: 'exit-outline' },
      { id: 'plumbing_materials', label: 'Plumbing Materials', swahiliLabel: 'Vifaa vya Mabomba (Maji / Choo)', icon: 'water-outline' },
      { id: 'electrical_materials', label: 'Electrical Materials', swahiliLabel: 'Vifaa vya Umeme & Nyaya', icon: 'flash-outline' },
      { id: 'water_tanks_pumps', label: 'Water Tanks & Pumps', swahiliLabel: 'Matanki ya Maji & Pampu', icon: 'funnel-outline' },
    ],
  },

  // 9. Services & Professional Work
  {
    id: 'services',
    label: 'Services & Professional Work',
    swahiliLabel: 'Huduma & Kazi za Kitaalamu',
    icon: 'construct-outline',
    subcategories: [
      { id: 'cleaning_services', label: 'Cleaning Services', swahiliLabel: 'Huduma za Usafi', icon: 'sparkles-outline' },
      { id: 'plumbing_services', label: 'Plumbing Services', swahiliLabel: 'Fundi Bomba', icon: 'water-outline' },
      { id: 'electrical_services', label: 'Electrical Services', swahiliLabel: 'Fundi Umeme', icon: 'flash-outline' },
      { id: 'repair_maintenance_services', label: 'Repair & Maintenance', swahiliLabel: 'Ukarabati & Matengenezo', icon: 'build-outline' },
      { id: 'computer_it_services', label: 'Computer & IT Services', swahiliLabel: 'Huduma za Tehama & Kompyuta', icon: 'laptop-outline' },
      { id: 'phone_electronics_repair', label: 'Phone & Electronics Repair', swahiliLabel: 'Matengenezo ya Simu', icon: 'phone-portrait-outline' },
      { id: 'photography_videography', label: 'Photography & Video', swahiliLabel: 'Upigaji Picha & Video', icon: 'camera-outline' },
      { id: 'graphic_design_creative', label: 'Graphic Design & Creative', swahiliLabel: 'Ubunifu wa Picha & Nembo', icon: 'brush-outline' },
      { id: 'web_development_digital', label: 'Web Development & Digital', swahiliLabel: 'Kutengeneza Tovuti & Mifumo', icon: 'code-slash-outline' },
      { id: 'transport_logistics_services', label: 'Transport & Logistics', swahiliLabel: 'Usafirishaji wa Mizigo', icon: 'car-outline' },
      { id: 'moving_delivery_services', label: 'Moving & Delivery', swahiliLabel: 'Kuhama & Delivery', icon: 'cube-outline' },
      { id: 'events_entertainment_services', label: 'Events & MC/DJ', swahiliLabel: 'Sherehe & Matukio', icon: 'mic-outline' },
    ],
  },

  // 10. Agriculture, Food & Farming
  {
    id: 'food_agriculture',
    label: 'Agriculture, Food & Farming',
    swahiliLabel: 'Kilimo, Chakula & Mifugo',
    icon: 'leaf-outline',
    subcategories: [
      { id: 'agricultural_machinery', label: 'Agricultural Machinery', swahiliLabel: 'Mitambo ya Kilimo', icon: 'cog-outline' },
      { id: 'tractors_farm_equipment', label: 'Tractors & Farm Equipment', swahiliLabel: 'Matrekta & Vifaa vya Shamba', icon: 'car-sport-outline' },
      { id: 'seeds_seedlings', label: 'Seeds & Seedlings', swahiliLabel: 'Mbegu & Miche', icon: 'leaf-outline' },
      { id: 'animal_feed', label: 'Animal Feed', swahiliLabel: 'Chakula cha Mifugo', icon: 'fast-food-outline' },
      { id: 'livestock', label: 'Livestock', swahiliLabel: 'Mifugo (Ng’ombe, Mbuzi)', icon: 'paw-outline' },
      { id: 'poultry_chicks', label: 'Poultry & Chicks', swahiliLabel: 'Kuku & Vifaranga', icon: 'egg-outline' },
      { id: 'farm_produce', label: 'Farm Produce', swahiliLabel: 'Mazao ya Shamba', icon: 'nutrition-outline' },
      { id: 'grains_cereals', label: 'Grains & Cereals', swahiliLabel: 'Nafaka (Mchele, Mahindi)', icon: 'basket-outline' },
      { id: 'fruits_vegetables', label: 'Fruits & Vegetables', swahiliLabel: 'Matunda & Mbogamboga', icon: 'nutrition-outline' },
      { id: 'honey_bee_products', label: 'Honey & Bee Products', swahiliLabel: 'Asali & Mazao ya Nyuki', icon: 'beaker-outline' },
    ],
  },

  // 11. Animals & Pets
  {
    id: 'animals_pets',
    label: 'Animals & Pets',
    swahiliLabel: 'Wanyama & Pets',
    icon: 'paw-outline',
    subcategories: [
      { id: 'dogs', label: 'Dogs & Puppies', swahiliLabel: 'Mbwa & Watoto wa Mbwa', icon: 'paw-outline' },
      { id: 'cats', label: 'Cats & Kittens', swahiliLabel: 'Paka & Watoto wa Paka', icon: 'heart-outline' },
      { id: 'birds', label: 'Birds', swahiliLabel: 'Ndege wa Mapambo (Kasuku)', icon: 'navigate-outline' },
      { id: 'fish_aquarium_animals', label: 'Fish & Aquarium Animals', swahiliLabel: 'Samaki wa Mapambo (Aquarium)', icon: 'water-outline' },
      { id: 'pet_food', label: 'Pet Food', swahiliLabel: 'Chakula cha Mbwa & Paka', icon: 'fast-food-outline' },
      { id: 'pet_accessories_supplies', label: 'Pet Accessories & Supplies', swahiliLabel: 'Mifungo, Cages & Vifaa', icon: 'cube-outline' },
    ],
  },

  // 12. Sports, Leisure & Entertainment
  {
    id: 'leisure_activities',
    label: 'Sports, Leisure & Entertainment',
    swahiliLabel: 'Michezo, Burudani & Vifaa vya Muziki',
    icon: 'football-outline',
    subcategories: [
      { id: 'sports_equipment', label: 'Sports Equipment', swahiliLabel: 'Vifaa vya Michezo (Mipira, Jezi)', icon: 'football-outline' },
      { id: 'gym_fitness_equipment', label: 'Gym & Fitness Equipment', swahiliLabel: 'Vifaa vya Gym & Mazoezi', icon: 'barbell-outline' },
      { id: 'bicycles', label: 'Bicycles', swahiliLabel: 'Baiskeli', icon: 'bicycle-outline' },
      { id: 'outdoor_camping_equipment', label: 'Outdoor & Camping', swahiliLabel: 'Vifaa vya Kambi & Safari', icon: 'bonfire-outline' },
      { id: 'musical_instruments', label: 'Musical Instruments', swahiliLabel: 'Vyombo vya Muziki (Gitaa, Kinanda)', icon: 'musical-notes-outline' },
      { id: 'music_equipment_accessories', label: 'Studio & Music Equipment', swahiliLabel: 'Vifaa vya Studio', icon: 'headset-outline' },
      { id: 'games_toys_recreation', label: 'Games & Board Games', swahiliLabel: 'Michezo ya Bodi & Burudani', icon: 'game-controller-outline' },
    ],
  },

  // 13. Babies & Kids
  {
    id: 'babies_kids',
    label: 'Babies & Kids',
    swahiliLabel: 'Watoto & Vitu vya Watoto',
    icon: 'happy-outline',
    subcategories: [
      { id: 'baby_strollers_prams', label: 'Baby Strollers & Prams', swahiliLabel: 'Baiskeli ya Kusukumia Mtoto', icon: 'cart-outline' },
      { id: 'baby_cots_beds', label: 'Baby Cots & Beds', swahiliLabel: 'Vitanda vya Watoto (Cots)', icon: 'bed-outline' },
      { id: 'car_seats_travel_gear', label: 'Car Seats & Travel Gear', swahiliLabel: 'Viti vya Gari vya Watoto', icon: 'car-outline' },
      { id: 'baby_feeding_products', label: 'Baby Feeding Products', swahiliLabel: 'Chupa za Maziwa & Vyombo', icon: 'nutrition-outline' },
      { id: 'diapers_baby_hygiene', label: 'Diapers & Baby Hygiene', swahiliLabel: 'Pampers & Usafi wa Mtoto', icon: 'water-outline' },
      { id: 'baby_clothing', label: 'Baby Clothing (0-2 Yrs)', swahiliLabel: 'Nguo za Watoto Wachanga', icon: 'shirt-outline' },
      { id: 'childrens_clothing_kids', label: "Children's Clothing (3-12 Yrs)", swahiliLabel: 'Nguo za Watoto', icon: 'shirt-outline' },
      { id: 'childrens_shoes_kids', label: "Children's Shoes", swahiliLabel: 'Viatu vya Watoto', icon: 'footsteps-outline' },
      { id: 'toys_games', label: 'Toys & Games', swahiliLabel: 'Midoli & Michezo ya Watoto', icon: 'rocket-outline' },
    ],
  },

  // 14. Jobs & Careers
  {
    id: 'jobs_careers',
    label: 'Jobs & Careers',
    swahiliLabel: 'Nafasi za Kazi & Wataalamu (CV)',
    icon: 'newspaper-outline',
    subcategories: [
      { id: 'full_time_jobs', label: 'Full-Time Jobs', swahiliLabel: 'Kazi za Kudumu', icon: 'briefcase-outline' },
      { id: 'part_time_jobs', label: 'Part-Time Jobs', swahiliLabel: 'Kazi za Muda Mfupi (Part-time)', icon: 'time-outline' },
      { id: 'contract_jobs', label: 'Contract Jobs', swahiliLabel: 'Kazi za Mkataba', icon: 'document-text-outline' },
      { id: 'internships_graduate_jobs', label: 'Internships & Graduate', swahiliLabel: 'Mafunzo Kazini (Internships)', icon: 'school-outline' },
      { id: 'remote_jobs', label: 'Remote Jobs', swahiliLabel: 'Kazi za Mtandaoni (Remote)', icon: 'globe-outline' },
      { id: 'skilled_professional_jobs', label: 'Skilled & Professional Jobs', swahiliLabel: 'Nafasi za Wataalamu', icon: 'person-outline' },
      { id: 'general_labour_jobs', label: 'General Labour Jobs', swahiliLabel: 'Kazi za Viburua & Madereva', icon: 'construct-outline' },
      { id: 'job_seekers', label: 'Job Seekers (Looking for Work)', swahiliLabel: 'Wanaotafuta Kazi', icon: 'search-outline' },
      { id: 'cvs_professional_profiles', label: 'CVs & Professional Profiles', swahiliLabel: 'Wasifu wa Wataalamu (CV)', icon: 'document-attach-outline' },
    ],
  },
];

export interface DynamicFieldDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select';
  placeholder?: string;
  options?: string[];
  required?: boolean;
}

export const SUBCATEGORY_FIELDS_MAP: Record<string, DynamicFieldDef[]> = {
  mobile_phones: [
    { key: 'brand', label: 'Brand', type: 'select', options: ['Apple', 'Samsung', 'Tecno', 'Infinix', 'Xiaomi / Redmi', 'Google Pixel', 'Oppo', 'Vivo', 'Huawei', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. iPhone 16 Pro Max, Galaxy S25', required: true },
    { key: 'storage_gb', label: 'Storage', type: 'select', options: ['64 GB', '128 GB', '256 GB', '512 GB', '1 TB', 'Other'] },
    { key: 'ram_gb', label: 'RAM', type: 'select', options: ['4 GB', '6 GB', '8 GB', '12 GB', '16 GB', 'Other'] },
    { key: 'color', label: 'Color', type: 'text', placeholder: 'e.g. Natural Titanium, Midnight Black' },
  ],
  tablets: [
    { key: 'brand', label: 'Brand', type: 'select', options: ['Apple iPad', 'Samsung Galaxy Tab', 'Lenovo', 'Huawei', 'Xiaomi', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. iPad Pro 11, Tab S9', required: true },
    { key: 'storage_gb', label: 'Storage', type: 'select', options: ['64 GB', '128 GB', '256 GB', '512 GB', '1 TB'] },
  ],
  laptops: [
    { key: 'brand', label: 'Brand', type: 'select', options: ['Apple (MacBook)', 'HP', 'Dell', 'Lenovo', 'Asus', 'Acer', 'Toshiba', 'Microsoft Surface', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. MacBook Pro M3, HP EliteBook 840, ThinkPad T14', required: true },
    { key: 'processor', label: 'Processor', type: 'text', placeholder: 'e.g. Intel Core i7, Apple M3, Ryzen 7' },
    { key: 'ram_gb', label: 'RAM', type: 'select', options: ['8 GB', '16 GB', '32 GB', '64 GB'] },
    { key: 'storage_gb', label: 'Storage', type: 'select', options: ['256 GB SSD', '512 GB SSD', '1 TB SSD', '2 TB SSD', '1 TB HDD'] },
  ],
  cars: [
    { key: 'make', label: 'Make', type: 'select', options: ['Toyota', 'Nissan', 'Subaru', 'Mercedes-Benz', 'BMW', 'Land Rover', 'Honda', 'Suzuki', 'Mazda', 'Ford', 'Jetour', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. Harrier, IST, Prado, Crown, Forester', required: true },
    { key: 'year', label: 'Year of Manufacture', type: 'text', placeholder: 'e.g. 2021, 2018, 2015', required: true },
    { key: 'transmission', label: 'Transmission', type: 'select', options: ['Automatic', 'Manual'] },
    { key: 'fuel_type', label: 'Fuel Type', type: 'select', options: ['Petrol', 'Diesel', 'Hybrid', 'Electric'] },
    { key: 'mileage_km', label: 'Mileage (km)', type: 'text', placeholder: 'e.g. 45,000 km' },
  ],
  motorcycles_scooters: [
    { key: 'make', label: 'Make', type: 'select', options: ['Boxer', 'TVS', 'Haojue', 'Honda', 'Yamaha', 'Kingo', 'SanLG', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. BM 150, HLX 125, Kingo 150', required: true },
    { key: 'year', label: 'Year', type: 'text', placeholder: 'e.g. 2023, 2022' },
  ],
  three_wheelers: [
    { key: 'make', label: 'Make', type: 'select', options: ['Bajaj RE', 'TVS King', 'Piaggio Ape', 'Other'], required: true },
    { key: 'model', label: 'Model', type: 'text', placeholder: 'e.g. RE 4S, King Deluxe' },
    { key: 'year', label: 'Year', type: 'text', placeholder: 'e.g. 2023, 2022' },
  ],
  televisions: [
    { key: 'brand', label: 'Brand', type: 'select', options: ['Samsung', 'Hisense', 'LG', 'Sony', 'TCL', 'Boss', 'Skyworth', 'Other'], required: true },
    { key: 'screen_size_in', label: 'Screen Size', type: 'select', options: ['32"', '43"', '50"', '55"', '65"', '75"', '85"+'] },
    { key: 'smart_tv', label: 'Smart TV', type: 'select', options: ['Yes (Smart TV / Android / Google TV)', 'No (Digital TV)'] },
  ],
  houses_for_rent: [
    { key: 'bedrooms', label: 'Bedrooms', type: 'select', options: ['1 Bedroom', '2 Bedrooms', '3 Bedrooms', '4+ Bedrooms', 'Single Room / Studio'] },
    { key: 'bathrooms', label: 'Bathrooms', type: 'select', options: ['1 Bathroom', '2 Bathrooms', '3+ Bathrooms', 'Master En-suite'] },
    { key: 'furnishing', label: 'Furnishing', type: 'select', options: ['Unfurnished', 'Semi-Furnished', 'Fully Furnished'] },
  ],
  houses_for_sale: [
    { key: 'bedrooms', label: 'Bedrooms', type: 'select', options: ['2 Bedrooms', '3 Bedrooms', '4 Bedrooms', '5+ Bedrooms'] },
    { key: 'bathrooms', label: 'Bathrooms', type: 'select', options: ['2 Bathrooms', '3 Bathrooms', '4+ Bathrooms'] },
    { key: 'land_size_m2', label: 'Plot Size (sqm)', type: 'text', placeholder: 'e.g. 600 sqm, 1000 sqm' },
  ],
  apartments_for_rent: [
    { key: 'bedrooms', label: 'Bedrooms', type: 'select', options: ['1 Bedroom', '2 Bedrooms', '3 Bedrooms', '4 Bedrooms'] },
    { key: 'furnishing', label: 'Furnishing', type: 'select', options: ['Unfurnished', 'Semi-Furnished', 'Fully Furnished'] },
  ],
  land_plots: [
    { key: 'land_size_m2', label: 'Plot Size', type: 'text', placeholder: 'e.g. 20x20m, 500 sqm, 1 Hekta' },
    { key: 'title_deed', label: 'Survey / Title Deed', type: 'select', options: ['Hati Miliki (Clean Title Deed)', 'Surveyed (Imepimwa)', 'Local Government Agreement (Mkataba wa Serikali ya Mtaa)'] },
  ],
  mens_clothing: [
    { key: 'clothing_type', label: 'Type', type: 'select', options: ['Shirts', 'T-Shirts', 'Trousers / Jeans', 'Suits', 'Shorts', 'Jackets / Hoodies', 'Other'] },
    { key: 'size', label: 'Size', type: 'select', options: ['S', 'M', 'L', 'XL', '2XL', '3XL', 'Custom'] },
    { key: 'brand', label: 'Brand', type: 'text', placeholder: 'e.g. Zara, Nike, Ralph Lauren' },
  ],
  mens_shoes: [
    { key: 'shoe_type', label: 'Shoe Type', type: 'select', options: ['Sneakers', 'Loafers / Official', 'Boots', 'Sandals / Slippers', 'Other'] },
    { key: 'size', label: 'Shoe Size (EU)', type: 'select', options: ['40', '41', '42', '43', '44', '45', '46'] },
    { key: 'brand', label: 'Brand', type: 'text', placeholder: 'e.g. Nike, Adidas, Jordan, Clarks' },
  ],
  womens_clothing: [
    { key: 'clothing_type', label: 'Type', type: 'select', options: ['Dresses / Gauni', 'Tops / Blouses', 'Skirts', 'Trousers / Jeans', 'Abaya / Baibui', 'Dera / Kitenge', 'Other'] },
    { key: 'size', label: 'Size', type: 'select', options: ['S', 'M', 'L', 'XL', 'Free Size'] },
  ],
  womens_shoes: [
    { key: 'shoe_type', label: 'Shoe Type', type: 'select', options: ['Heels', 'Sneakers', 'Flats / Ballets', 'Sandals / Slippers', 'Boots'] },
    { key: 'size', label: 'Shoe Size (EU)', type: 'select', options: ['36', '37', '38', '39', '40', '41', '42'] },
  ],
};

// Default fallback dynamic fields for subcategories that don't have custom profiles
export const DEFAULT_DYNAMIC_FIELDS: DynamicFieldDef[] = [
  { key: 'brand', label: 'Brand / Manufacturer', type: 'text', placeholder: 'e.g. Sony, Samsung, Local Brand' },
  { key: 'model', label: 'Model / Variant', type: 'text', placeholder: 'e.g. Standard Model' },
];

export const CONDITION_OPTIONS = [
  { key: 'brand_new', label: 'Brand New', sub: 'Unused in original box / packaging' },
  { key: 'used_like_new', label: 'Used - Like New', sub: 'Flawless condition, barely used' },
  { key: 'used_good', label: 'Used - Good Condition', sub: 'Fully functional, normal signs of wear' },
  { key: 'refurbished', label: 'Refurbished', sub: 'Professionally restored & tested' },
];

export const REAL_COLORS: string[] = [
  'Black',
  'White',
  'Space Black',
  'Natural Titanium',
  'Desert Titanium',
  'Black Titanium',
  'White Titanium',
  'Space Gray',
  'Silver',
  'Gold',
  'Rose Gold',
  'Deep Purple',
  'Midnight',
  'Starlight',
  'Sierra Blue',
  'Alpine Green',
  'Pacific Blue',
  'Navy Blue',
  'Sky Blue',
  'Burgundy',
  'Wine Red',
  'Red',
  'Green',
  'Yellow',
  'Pink',
  'Orange',
  'Titanium Gray',
  'Graphite',
  'Blue',
  'Other / Custom',
];

export const STORAGE_OPTIONS: string[] = [
  '16 GB',
  '32 GB',
  '64 GB',
  '128 GB',
  '256 GB',
  '512 GB',
  '1 TB',
  '2 TB',
];

export const RAM_OPTIONS: string[] = [
  '2 GB',
  '3 GB',
  '4 GB',
  '6 GB',
  '8 GB',
  '12 GB',
  '16 GB',
  '24 GB',
  '32 GB',
  '64 GB',
];

export const APPLE_BATTERY_HEALTH_OPTIONS: string[] = [
  '100%',
  '99%',
  '98%',
  '97%',
  '96%',
  '95%',
  '94%',
  '93%',
  '92%',
  '91%',
  '90%',
  '89%',
  '88%',
  '87%',
  '86%',
  '85%',
  '84%',
  '83%',
  '82%',
  '81%',
  '80%',
  'Below 80%',
];

export const ANDROID_BATTERY_OPTIONS: string[] = [
  '4000 mAh',
  '4500 mAh',
  '5000 mAh',
  '5500 mAh',
  '6000 mAh',
  '7000 mAh',
];

export const SCREEN_SIZE_OPTIONS: string[] = [
  '6.1"',
  '6.3"',
  '6.7"',
  '6.9"',
  '11"',
  '12.9"',
  '13.3"',
  '14"',
  '15.6"',
  '16"',
  '32"',
  '43"',
  '50"',
  '55"',
  '65"',
  '75"',
];

export const POPULAR_LOCATIONS = [
  'Kariakoo, Dar es Salaam',
  'Kinondoni, Dar es Salaam',
  'Ilala, Dar es Salaam',
  'Mwenge, Dar es Salaam',
  'Sinza, Dar es Salaam',
  'Masaki, Dar es Salaam',
  'Oysterbay, Dar es Salaam',
  'Mikocheni, Dar es Salaam',
  'Posta / City Centre, Dar es Salaam',
  'Mbezi Beach, Dar es Salaam',
  'Tegeta, Dar es Salaam',
  'Ubungo, Dar es Salaam',
  'Temeke, Dar es Salaam',
  'Gerezani, Dar es Salaam',
  'Magomeni, Dar es Salaam',
  'Arusha CBD, Arusha',
  'Njiro, Arusha',
  'Mwanza City, Mwanza',
  'Dodoma CBD, Dodoma',
  'Zanzibar Town, Zanzibar',
];
