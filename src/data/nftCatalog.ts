export interface NftCatalogItem {
  id: string;
  name: string;
  title: string;
  description: string;
  priceUah: number;
  priceTon: number;
  imageUrl: string;
  tier: 'budget' | 'mid' | 'premium';
}

export const NFT_DEFAULT_DESCRIPTION =
  'Фото для примера. После оплаты вы сможете выбрать NFT из множества моделей';

// Pricing helper: matches user's example (450 грн -> 500 грн, ~+10-12% markup, cleanly rounded)
function computeMarkupPrice(origPriceUah: number): number {
  if (origPriceUah <= 500) {
    return origPriceUah + 50;
  }
  if (origPriceUah <= 1000) {
    return Math.ceil((origPriceUah * 1.11) / 10) * 10;
  }
  return Math.round((origPriceUah * 1.1) / 50) * 50;
}

const TON_RATE_UAH = 32.59;

interface RawNftEntry {
  id: string;
  name: string;
  orig: number;
}

const RAW_NFT_ITEMS: RawNftEntry[] = [
  // Sheet 1 (photo_29)
  { id: 'tama-gadgets', name: 'Tama Gadgets', orig: 350 },
  { id: 'timeless-books', name: 'Timeless Books', orig: 375 },
  { id: 'top-hats', name: 'Top Hats', orig: 800 },
  { id: 'toy-bears', name: 'Toy Bears', orig: 2700 },
  // Sheet 2 (photo_22)
  { id: 'valentine-boxes', name: 'Valentine Boxes', orig: 860 },
  { id: 'jelly-bunnies', name: 'Jelly Bunnies', orig: 600 },
  { id: 'vintage-cigars', name: 'Vintage Cigars', orig: 2900 },
  { id: 'voodoo-dolls', name: 'Voodoo Dolls', orig: 2900 },
  // Sheet 3 (photo_23)
  { id: 'winter-wreaths', name: 'Winter Wreaths', orig: 350 },
  { id: 'witch-hats', name: 'Witch Hats', orig: 490 },
  { id: 'ion-gems', name: 'Ion Gems', orig: 5000 },
  { id: 'mini-oscars', name: 'Mini Oscars', orig: 5400 },
  // Sheet 4 (photo_24)
  { id: 'party-sparklers', name: 'Party Sparklers', orig: 380 },
  { id: 'nail-bracelets', name: 'Nail Bracelets', orig: 8400 },
  { id: 'rare-birds', name: 'Rare Birds', orig: 2100 },
  { id: 'pretty-posies', name: 'Pretty Posies', orig: 500 },
  // Sheet 5 (photo_25)
  { id: 'chill-flames', name: 'Chill Flames', orig: 350 },
  { id: 'pool-floats', name: 'Pool Floats', orig: 350 },
  { id: 'berry-boxes', name: 'Berry Boxes', orig: 675 },
  { id: 'restless-jars', name: 'Restless Jars', orig: 410 },
  // Sheet 6 (photo_26)
  { id: 'sakura-flowers', name: 'Sakura Flowers', orig: 780 },
  { id: 'record-players', name: 'Record Players', orig: 940 },
  { id: 'ionic-dryers', name: 'Ionic Dryers', orig: 1125 },
  { id: 'bling-binkies', name: 'Bling Binkies', orig: 1875 },
  // Sheet 7 (photo_18)
  { id: 'mood-packs', name: 'Mood Packs', orig: 410 },
  { id: 'lunar-snakes', name: 'Lunar Snakes', orig: 350 },
  { id: 'love-candles', name: 'Love Candles', orig: 860 },
  { id: 'love-potions', name: 'Love Potions', orig: 1130 },
  // Sheet 8 (photo_19)
  { id: 'low-riders', name: 'Low Riders', orig: 4500 },
  { id: 'vice-creams', name: 'Vice Creams', orig: 350 },
  { id: 'mad-pumpkins', name: 'Mad Pumpkins', orig: 1050 },
  { id: 'magic-potions', name: 'Magic Potions', orig: 4300 },
  // Sheet 9 (photo_13)
  { id: 'homemade-cakes', name: 'Homemade Cakes', orig: 410 },
  { id: 'cookie-hearts', name: 'Cookie Hearts', orig: 415 },
  { id: 'ice-creams', name: 'Ice Creams', orig: 350 },
  { id: 'instant-ramens', name: 'Instant Ramens', orig: 350 },
  // Sheet 10 (photo_16)
  { id: 'victory-medals', name: 'Victory Medals', orig: 380 },
  { id: 'light-swords', name: 'Light Swords', orig: 510 },
  { id: 'lol-pops', name: 'Lol Pops', orig: 355 },
  { id: 'jingle-bells', name: 'Jingle Bells', orig: 775 },
  // Sheet 11 (photo_15)
  { id: 'b-day-candles', name: 'B-Day Candles', orig: 420 },
  { id: 'hex-pots', name: 'Hex Pots', orig: 400 },
  { id: 'lush-bouquets', name: 'Lush Bouquets', orig: 540 },
  { id: 'whip-cupcakes', name: 'Whip Cupcakes', orig: 350 },
  // Sheet 12 (photo_7)
  { id: 'input-keys', name: 'Input Keys', orig: 460 },
  { id: 'bonded-rings', name: 'Bonded Rings', orig: 3300 },
  { id: 'bow-ties', name: 'Bow Ties', orig: 470 },
  { id: 'clover-pins', name: 'Clover Pins', orig: 480 },
  // Sheet 13 (photo_10)
  { id: 'eternal-candles', name: 'Eternal Candles', orig: 490 },
  { id: 'eternal-roses', name: 'Eternal Roses', orig: 1900 },
  { id: 'faith-amulets', name: 'Faith Amulets', orig: 450 },
  { id: 'evil-eyes', name: 'Evil Eyes', orig: 565 },
  // Sheet 14 (photo_8)
  { id: 'candy-canes', name: 'Candy Canes', orig: 350 },
  { id: 'crystal-balls', name: 'Crystal Balls', orig: 980 },
  { id: 'cupid-charms', name: 'Cupid Charms', orig: 1650 },
  { id: 'desk-calendars', name: 'Desk Calendars', orig: 450 },
  // Sheet 15 (photo_5)
  { id: 'artisan-bricks', name: 'Artisan Bricks', orig: 5000 },
  { id: 'astral-shards', name: 'Astral Shards', orig: 8700 },
  { id: 'perfume-bottles', name: 'Perfume Bottles', orig: 5500 },
  { id: 'skull-flowers', name: 'Skull Flowers', orig: 940 },
  // Sheet 16 (photo_11)
  { id: 'fine-pens', name: 'Fine Pens', orig: 675 },
  { id: 'flying-brooms', name: 'Flying Brooms', orig: 975 },
  { id: 'fresh-socks', name: 'Fresh Socks', orig: 380 },
  { id: 'gem-signets', name: 'Gem Signets', orig: 4650 },
  // Sheet 17 (photo_4)
  { id: 'spy-agarics', name: 'Spy Agarics', orig: 490 },
  { id: 'snake-boxes', name: 'Snake Boxes', orig: 360 },
  { id: 'sharp-tongues', name: 'Sharp Tongues', orig: 3600 },
  { id: 'spring-baskets', name: 'Spring Baskets', orig: 465 },
  // Sheet 18 (photo_6)
  { id: 'swag-bags', name: 'Swag Bags', orig: 480 },
  { id: 'big-years', name: 'Big Years', orig: 360 },
  { id: 'easter-eggs', name: 'Easter Eggs', orig: 365 },
  { id: 'bunny-muffins', name: 'Bunny Muffins', orig: 600 },
  // Sheet 19 (photo_20)
  { id: 'money-pots', name: 'Money Pots', orig: 410 },
  { id: 'liberty-figures', name: 'Liberty Figures', orig: 500 },
  { id: 'moon-pendants', name: 'Moon Pendants', orig: 490 },
  { id: 'mousse-cakes', name: 'Mousse Cakes', orig: 415 },
  // Sheet 20 (photo_2)
  { id: 'snow-globes', name: 'Snow Globes', orig: 700 },
  { id: 'signet-rings', name: 'Signet Rings', orig: 2475 },
  { id: 'snoop-doggs', name: 'Snoop Doggs', orig: 480 },
  { id: 'sky-stilettos', name: 'Sky Stilettos', orig: 1450 },
  // Sheet 21 (photo_17)
  { id: 'jolly-chimps', name: 'Jolly Chimps', orig: 565 },
  { id: 'joyful-bundles', name: 'Joyful Bundles', orig: 600 },
  { id: 'khabibs-papakhas', name: "Khabib's Papakhas", orig: 1950 },
  { id: 'kissed-frogs', name: 'Kissed Frogs', orig: 3000 },
  // Sheet 22 (photo_12)
  { id: 'genie-lamps', name: 'Genie Lamps', orig: 3000 },
  { id: 'ginger-cookies', name: 'Ginger Cookies', orig: 375 },
  { id: 'hanging-stars', name: 'Hanging Stars', orig: 710 },
  { id: 'hypno-lollipops', name: 'Hypno Lollipops', orig: 355 },
  // Sheet 23 (photo_27)
  { id: 'happy-brownies', name: 'Happy Brownies', orig: 365 },
  { id: 'trapped-hearts', name: 'Trapped Hearts', orig: 1350 },
  { id: 'jacks-in-the-box', name: 'Jacks-in-the-Box', orig: 390 },
  { id: 'santa-hats', name: 'Santa Hats', orig: 700 },
  // Sheet 24 (photo_3)
  { id: 'sleigh-bells', name: 'Sleigh Bells', orig: 615 },
  { id: 'snoop-cigars', name: 'Snoop Cigars', orig: 1200 },
  { id: 'snow-mittens', name: 'Snow Mittens', orig: 700 },
  { id: 'spiced-wines', name: 'Spiced Wines', orig: 410 },
  // Sheet 25 (photo_28)
  { id: 'stellar-rockets', name: 'Stellar Rockets', orig: 420 },
  { id: 'star-notepads', name: 'Star Notepads', orig: 375 },
  { id: 'surge-boards', name: 'Surge Boards', orig: 530 },
  { id: 'swiss-watches', name: 'Swiss Watches', orig: 4500 },
  // Sheet 26 (photo_1)
  { id: 'jester-hats', name: 'Jester Hats', orig: 350 },
  { id: 'neko-helmets', name: 'Neko Helmets', orig: 2900 },
  { id: 'xmas-stockings', name: 'Xmas Stockings', orig: 360 },
  { id: 'pet-snakes', name: 'Pet Snakes', orig: 360 },
  // Sheet 27 (photo_9)
  { id: 'diamond-rings', name: 'Diamond Rings', orig: 2400 },
  { id: 'durovs-glasses', name: "Durov's Glasses", orig: 7700 },
  { id: 'holiday-drinks', name: 'Holiday Drinks', orig: 350 },
  { id: 'electric-skulls', name: 'Electric Skulls', orig: 1950 },
];

export const NFT_CATALOG: NftCatalogItem[] = RAW_NFT_ITEMS.map((item) => {
  const priceUah = computeMarkupPrice(item.orig);
  const priceTon = Math.round((priceUah / TON_RATE_UAH) * 100) / 100;
  const tier: NftCatalogItem['tier'] =
    priceUah <= 600 ? 'budget' : priceUah < 2000 ? 'mid' : 'premium';
  return {
    id: item.id,
    name: item.name,
    title: `NFT «${item.name}»`,
    description: NFT_DEFAULT_DESCRIPTION,
    priceUah,
    priceTon,
    imageUrl: `/assets/nft/${item.id}.jpg`,
    tier,
  };
});

export const NFT_CATALOG_BY_ID: Record<string, NftCatalogItem> = Object.fromEntries(
  NFT_CATALOG.map((item) => [item.id, item]),
);

export const FEATURED_NFT_IDS = [
  'faith-amulets',
  'durovs-glasses',
  'astral-shards',
  'swiss-watches',
  'snoop-doggs',
  'diamond-rings',
] as const;
