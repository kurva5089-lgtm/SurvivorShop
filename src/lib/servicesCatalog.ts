export type ServiceCategory =
  | 'all'
  | 'exchanges'
  | 'development'
  | 'subscribers'
  | 'reactions'
  | 'views'
  | 'referrals';

export interface ServiceCatalogItem {
  id: string;
  title: string;
  category: Exclude<ServiceCategory, 'all'>;
  categoryLabel: string;
  priceUah: number;
  oldPriceUah?: number;
  priceTon: number;
  imageUrl: string;
  description: string;
  requiresLink: boolean;
  targetLabel: string;
  targetPlaceholder: string;
}

const TON_RATE_UAH = 32.68;

// Pricing helper: matches user's example (450 грн -> 500 грн, ~+11-15% markup, cleanly rounded)
function computeServiceMarkup(origUah: number): number {
  if (origUah < 50) return Math.ceil((origUah + 10) / 5) * 5;
  if (origUah < 100) return Math.ceil((origUah + 15) / 5) * 5;
  if (origUah < 300) return Math.ceil((origUah * 1.15) / 5) * 5;
  if (origUah <= 500) return origUah + 50;
  if (origUah <= 1000) return Math.ceil((origUah * 1.11) / 10) * 10;
  return Math.round((origUah * 1.12) / 50) * 50;
}

interface RawServiceEntry {
  id: string;
  title: string;
  category: Exclude<ServiceCategory, 'all'>;
  categoryLabel: string;
  orig: number;
  origOld?: number;
  description: string;
  requiresLink: boolean;
  targetLabel: string;
  targetPlaceholder: string;
}

const RAW_SERVICES: RawServiceEntry[] = [
  // Рефералы и Разработка
  {
    id: 'bot-referrals-1000',
    title: 'Реферали в бота 1000шт /start',
    category: 'referrals',
    categoryLabel: 'Рефералы',
    orig: 50,
    description: '1000 переходов /start по вашей реферальной ссылке в Telegram-бота.',
    requiresLink: true,
    targetLabel: 'Ссылка на бота (t.me/bot?start=...)',
    targetPlaceholder: 'https://t.me/your_bot?start=...',
  },
  {
    id: 'tg-sites',
    title: '🤖 Телеграм Сайти від 2250грн',
    category: 'development',
    categoryLabel: 'Разработка',
    orig: 2000,
    description: 'Разработка Telegram Mini App или сайта под ключ. Обсуждение деталей после оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для связи',
    targetPlaceholder: '@username',
  },
  {
    id: 'tg-bots',
    title: '🤖 Телеграм боти від 1150грн',
    category: 'development',
    categoryLabel: 'Разработка',
    orig: 1000,
    description: 'Создание Telegram-бота для магазина, канала или автоматизации под ваши задачи.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для связи',
    targetPlaceholder: '@username',
  },
  // Криптобиржи и сервисы
  {
    id: 'exchange-bingx',
    title: 'Біржа BingX',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 850,
    description: 'Оформление и передача доступа к криптобирже BingX после подтверждения оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'fragment-account',
    title: 'Fragment',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 350,
    description: 'Доступ и настройка маркетплейса Fragment для работы со Stars, TON и номерами.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'exchange-kucoin',
    title: 'Біржа KuCoin',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 700,
    description: 'Оформление и передача доступа к криптобирже KuCoin после подтверждения оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'exchange-mexc',
    title: 'Біржа MEXC',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 700,
    description: 'Оформление и передача доступа к криптобирже MEXC после подтверждения оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'exchange-okx',
    title: 'Біржа OKX',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 850,
    description: 'Оформление и передача доступа к криптобирже OKX после подтверждения оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'cryptobot-send',
    title: 'CryptoBot @send',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 700,
    description: 'Оформление и передача доступа к сервису CryptoBot (@send) после оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  {
    id: 'exchange-bybit',
    title: 'Біржа Bybit',
    category: 'exchanges',
    categoryLabel: 'Биржи и сервисы',
    orig: 900,
    description: 'Оформление и передача доступа к криптобирже Bybit после подтверждения оплаты.',
    requiresLink: false,
    targetLabel: 'Ваш Telegram @username для выдачи',
    targetPlaceholder: '@username',
  },
  // Подписчики
  {
    id: 'subs-10000',
    title: 'Подписчики 10000шт',
    category: 'subscribers',
    categoryLabel: 'Подписчики',
    orig: 380,
    description: '10 000 подписчиков на ваш Telegram-канал или группу. Быстрый старт после оплаты.',
    requiresLink: true,
    targetLabel: 'Ссылка или @username канала',
    targetPlaceholder: 'https://t.me/your_channel',
  },
  {
    id: 'subs-5000',
    title: 'Подписчики 5000шт',
    category: 'subscribers',
    categoryLabel: 'Подписчики',
    orig: 200,
    description: '5 000 подписчиков на ваш Telegram-канал или группу. Быстрый старт после оплаты.',
    requiresLink: true,
    targetLabel: 'Ссылка или @username канала',
    targetPlaceholder: 'https://t.me/your_channel',
  },
  {
    id: 'subs-1000',
    title: 'Подписчики 1000шт',
    category: 'subscribers',
    categoryLabel: 'Подписчики',
    orig: 120,
    description: '1 000 подписчиков на ваш Telegram-канал или группу. Быстрый старт после оплаты.',
    requiresLink: true,
    targetLabel: 'Ссылка или @username канала',
    targetPlaceholder: 'https://t.me/your_channel',
  },
  {
    id: 'subs-500',
    title: 'Подписчики 500шт',
    category: 'subscribers',
    categoryLabel: 'Подписчики',
    orig: 67,
    description: '500 подписчиков на ваш Telegram-канал или группу. Быстрый старт после оплаты.',
    requiresLink: true,
    targetLabel: 'Ссылка или @username канала',
    targetPlaceholder: 'https://t.me/your_channel',
  },
  {
    id: 'subs-100',
    title: 'Подписчики 100шт',
    category: 'subscribers',
    categoryLabel: 'Подписчики',
    orig: 29,
    origOld: 50,
    description: '100 подписчиков на ваш Telegram-канал или группу. Быстрый старт после оплаты.',
    requiresLink: true,
    targetLabel: 'Ссылка или @username канала',
    targetPlaceholder: 'https://t.me/your_channel',
  },
  // Реакции на пост
  {
    id: 'reactions-10000',
    title: 'Реакции на пост 10000шт',
    category: 'reactions',
    categoryLabel: 'Реакции',
    orig: 140,
    origOld: 250,
    description: '10 000 позитивных реакций на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  {
    id: 'reactions-5000',
    title: 'Реакции на пост 5000шт',
    category: 'reactions',
    categoryLabel: 'Реакции',
    orig: 85,
    origOld: 119,
    description: '5 000 позитивных реакций на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  {
    id: 'reactions-1000',
    title: 'Реакции на пост 1000шт',
    category: 'reactions',
    categoryLabel: 'Реакции',
    orig: 40,
    description: '1 000 позитивных реакций на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  {
    id: 'reactions-500',
    title: 'Реакции на пост 500шт',
    category: 'reactions',
    categoryLabel: 'Реакции',
    orig: 25,
    origOld: 49,
    description: '500 позитивных реакций на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  // Просмотры на пост
  {
    id: 'views-10000',
    title: 'Просмотры на пост 10000шт',
    category: 'views',
    categoryLabel: 'Просмотры',
    orig: 130,
    origOld: 150,
    description: '10 000 просмотров на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  {
    id: 'views-5000',
    title: 'Просмотри на пост 5000шт',
    category: 'views',
    categoryLabel: 'Просмотры',
    orig: 80,
    description: '5 000 просмотров на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
  {
    id: 'views-1000',
    title: 'Просмотры на пост 1000шт',
    category: 'views',
    categoryLabel: 'Просмотры',
    orig: 25,
    origOld: 49,
    description: '1 000 просмотров на выбранный пост в вашем Telegram-канале.',
    requiresLink: true,
    targetLabel: 'Ссылка на пост в Telegram',
    targetPlaceholder: 'https://t.me/your_channel/123',
  },
];

export const SERVICES_CATALOG: ServiceCatalogItem[] = RAW_SERVICES.map((item) => {
  const priceUah = computeServiceMarkup(item.orig);
  const oldPriceUah = item.origOld ? computeServiceMarkup(item.origOld) : undefined;
  const priceTon = Math.round((priceUah / TON_RATE_UAH) * 100) / 100;
  return {
    id: item.id,
    title: item.title,
    category: item.category,
    categoryLabel: item.categoryLabel,
    priceUah,
    oldPriceUah,
    priceTon,
    imageUrl: `/assets/services/${item.id}.jpg`,
    description: item.description,
    requiresLink: item.requiresLink,
    targetLabel: item.targetLabel,
    targetPlaceholder: item.targetPlaceholder,
  };
});

export const SERVICES_CATALOG_BY_ID: Record<string, ServiceCatalogItem> = Object.fromEntries(
  SERVICES_CATALOG.map((item) => [item.id, item]),
);
