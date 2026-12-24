import type { CategoryDefinition } from '../types.js';

export const SHOPPING_CATEGORIES: CategoryDefinition[] = [
  {
    name: 'Lehengas',
    description:
      'Lehenga, lehenga choli, ghagra choli, bridal lehenga, festive lehenga sets',
    keywords: [
      'lehenga',
      'lehanga',
      'lehnga',
      'choli',
      'ghagra',
      'gaghracholi',
      'bridal lehenga'
    ]
  },
  {
    name: 'Sarees',
    description:
      'Saree, sari, silk saree, banarasi saree, organza saree, georgette saree, ready to wear saree, saree blouse',
    keywords: [
      'saree',
      'sarees',
      'sari',
      'banarasi',
      'kanjivaram',
      'kanchipuram',
      'paithani',
      'pre-stitched',
      'drape saree',
      'pallu'
    ]
  },
  {
    name: 'Kurtas & Suits',
    description:
      'Kurta, kurti, kurta set, anarkali, salwar suit, sharara, gharara, palazzo kurta set, chikankari kurta, ethnic suit, dupatta',
    keywords: [
      'kurta',
      'kurti',
      'kurtis',
      'kurta set',
      'anarkali',
      'salwar',
      'kameez',
      'sharara',
      'gharara',
      'chikankari',
      'chanderi',
      'ethnic set',
      'ethnic suit',
      'dupatta',
      'kaftan',
      'angrakha',
      'indo-western suit'
    ],
    storeHints: ['biba', 'libas', 'fabindia']
  },
  {
    name: 'Dresses & Gowns',
    description:
      'Western dresses, midi dress, maxi dress, mini dress, bodycon, A-line dress, evening gown, jumpsuit, romper, co-ord set',
    keywords: [
      'dress',
      'dresses',
      'gown',
      'gowns',
      'maxi',
      'midi',
      'mini dress',
      'bodycon',
      'sundress',
      'wrap dress',
      'slip dress',
      'jumpsuit',
      'romper',
      'playsuit',
      'co-ord',
      'coord',
      'cord set'
    ],
    storeHints: ['savana', 'urbanic', 'oyela', 'zara']
  },
  {
    name: 'Tops, Tees & Shirts',
    description:
      'Tops, crop tops, shirts, t-shirts, tunics, corsets, hoodies, sweaters, cardigans, blazers, jackets, shrugs',
    keywords: [
      'top',
      'tops',
      'crop top',
      'shirt',
      't-shirt',
      'tshirt',
      'tee',
      'tunic',
      'corset',
      'camisole',
      'bodysuit',
      'blouse',
      'hoodie',
      'sweatshirt',
      'sweater',
      'cardigan',
      'pullover',
      'jacket',
      'blazer',
      'shrug',
      'coat'
    ]
  },
  {
    name: 'Jeans, Trousers & Skirts',
    description:
      'Jeans, denim, trousers, pants, wide leg pants, palazzo pants, skirts, shorts, joggers, leggings',
    keywords: [
      'jeans',
      'denim',
      'trouser',
      'trousers',
      'pant',
      'pants',
      'cargo',
      'palazzo',
      'skirt',
      'skirts',
      'shorts',
      'joggers',
      'leggings',
      'culottes'
    ]
  },
  {
    name: 'Footwear',
    description:
      'Heels, sandals, sneakers, shoes, flats, juttis, loafers, boots, wedges, slippers, sliders',
    keywords: [
      'shoe',
      'shoes',
      'sneaker',
      'sneakers',
      'heel',
      'heels',
      'sandal',
      'sandals',
      'flat',
      'flats',
      'jutti',
      'mojari',
      'kolhapuri',
      'wedge',
      'wedges',
      'boot',
      'boots',
      'loafer',
      'loafers',
      'slipper',
      'sliders',
      'stiletto',
      'footwear',
      'mules'
    ],
    storeHints: ['nike', 'adidas', 'puma', 'bata', 'metro', 'mochi', 'inc5', 'crocs']
  },
  {
    name: 'Jewelry & Accessories',
    description:
      'Earrings, necklaces, jhumkas, bangles, bracelets, rings, anklets, watches, sunglasses, hair clips, maang tikka',
    keywords: [
      'earring',
      'earrings',
      'jhumka',
      'chandbali',
      'necklace',
      'choker',
      'pendant',
      'bangle',
      'bracelet',
      'ring',
      'anklet',
      'payal',
      'mangalsutra',
      'watch',
      'watches',
      'sunglass',
      'sunglasses',
      'hair clip',
      'claw clip',
      'scrunchie',
      'jewellery',
      'jewelry',
      'maang tikka',
      'oxidised',
      'kundan',
      'pearl',
      'kamarbandh'
    ],
    storeHints: ['giva', 'kushals', 'tanishq', 'bluestone', 'titan', 'fastrack', 'lenskart']
  },
  {
    name: 'Skincare & Beauty',
    description:
      'Lipstick, foundation, serum, moisturizer, sunscreen, perfume, fragrance, makeup, haircare, facewash',
    keywords: [
      'lipstick',
      'lip gloss',
      'lip balm',
      'lip tint',
      'mascara',
      'eyeliner',
      'kajal',
      'eyeshadow',
      'foundation',
      'concealer',
      'blush',
      'serum',
      'moisturizer',
      'sunscreen',
      'cleanser',
      'face wash',
      'toner',
      'perfume',
      'fragrance',
      'mist',
      'shampoo',
      'conditioner',
      'hair oil',
      'skincare',
      'makeup',
      'cosmetic',
      'nail polish'
    ],
    storeHints: ['nykaa', 'purplle', 'sephora', 'tira', 'mamaearth', 'minimalist', 'dotandkey', 'plum']
  },
  {
    name: 'Bags & Wallets',
    description:
      'Handbags, tote bags, sling bags, potlis, clutches, backpacks, wallets, purses, luggage',
    keywords: [
      'bag',
      'bags',
      'handbag',
      'tote',
      'sling',
      'clutch',
      'potli',
      'wallet',
      'purse',
      'backpack',
      'satchel',
      'crossbody',
      'duffel',
      'suitcase',
      'luggage',
      'pouch'
    ],
    storeHints: ['miraggio', 'zouk', 'lavie', 'baggit', 'caprese', 'aldo', 'mokobara']
  },
  {
    name: 'Home & Decor',
    description:
      'Bedsheets, curtains, lamps, candles, kitchenware, mugs, wall art, cushions, organizers, furniture',
    keywords: [
      'bedsheet',
      'curtain',
      'cushion',
      'pillow',
      'lamp',
      'fairy light',
      'candle',
      'vase',
      'planter',
      'mug',
      'bottle',
      'flask',
      'tumbler',
      'kitchen',
      'organizer',
      'storage',
      'mirror',
      'rug',
      'carpet',
      'blanket',
      'decor',
      'furniture'
    ],
    storeHints: ['ikea', 'pepperfry', 'chumbak', 'nestasia', 'homecentre', 'wakefit']
  },
  {
    name: 'Electronics & Gadgets',
    description:
      'Earbuds, headphones, phone cases, chargers, powerbanks, smartwatches, cameras, laptops, tablets, hair tools',
    keywords: [
      'earbud',
      'earbuds',
      'airpods',
      'headphone',
      'headphones',
      'speaker',
      'iphone',
      'phone case',
      'charger',
      'cable',
      'powerbank',
      'power bank',
      'smartwatch',
      'camera',
      'tripod',
      'ring light',
      'laptop',
      'tablet',
      'ipad',
      'keyboard',
      'mouse',
      'hair dryer',
      'straightener',
      'curler'
    ],
    storeHints: ['apple', 'boat', 'croma', 'reliancedigital', 'oneplus']
  },
  {
    name: 'Gifts & Flowers',
    description:
      'Bouquets, flowers, chocolate boxes, greeting cards, personalized gifts, hampers, soft toys',
    keywords: [
      'bouquet',
      'flower',
      'flowers',
      'rose',
      'roses',
      'hamper',
      'gift box',
      'chocolate',
      'cake',
      'teddy',
      'plush',
      'personalized',
      'photo frame',
      'scrapbook',
      'keychain'
    ],
    storeHints: ['fnp', 'fernsnpetals', 'igp', 'floweraura', 'winni', 'oyehappy']
  },
  {
    name: 'Books & Stationery',
    description:
      'Novels, books, journals, planners, notebooks, pens, stickers, art supplies',
    keywords: [
      'book',
      'books',
      'novel',
      'paperback',
      'hardcover',
      'journal',
      'diary',
      'planner',
      'notebook',
      'pen',
      'stationery',
      'sticker',
      'sketchbook',
      'markers'
    ],
    storeHints: ['bookswagon', 'crossword']
  },
  {
    name: 'Other Shopping',
    description:
      'Any product or shopping link that does not clearly fit the other specific categories',
    keywords: []
  }
];
