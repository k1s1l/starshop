/* ============================================================
   ТОВАРЫ И ЦЕНЫ. Всё меняется только здесь.

   price:   цена в гривнах. Пока стоит 0, сайт пишет «Ціна в чаті»,
            а кнопка открывает чат с вопросом о цене.
   inStock: true  = в наявності
            false = карточка серая, «Тимчасово немає», заказать нельзя
   hidden:  true  = товар совсем не показывать (строку можно не писать)

   Добавить товар: скопируйте строку целиком вместе с запятой и поменяйте данные.
   ============================================================ */
const PRODUCTS = {

  /* ---------- ⭐ ЗІРКИ ---------- */
  stars: {
    packages: [
      { stars: 50,    price: 40,   inStock: true },
      { stars: 100,   price: 79,   inStock: true },
      { stars: 250,   price: 195,  inStock: true },
      { stars: 500,   price: 385,  inStock: true },
      { stars: 1000,  price: 765,  inStock: true },
      { stars: 2500,  price: 1900, inStock: true },
      { stars: 5000,  price: 3750, inStock: true },
      { stars: 10000, price: 7450, inStock: true },
    ],
    defaultPackage: 1000, // выбран при открытии страницы

    // Своё количество: цена за звезду, начиная с указанного числа
    customInStock: true,
    minStars: 50,
    roundTo: 5, // сумму округляем вверх до 5 ₴
    customRates: [
      { from: 50,   rate: 0.80 },
      { from: 250,  rate: 0.78 },
      { from: 1000, rate: 0.765 },
    ],

    // Цены Telegram на iPhone в долларах, для сравнения. В гривны их переводит
    // курс usdRate из config.js. Экономия показывается, только если у вас дешевле.
    telegramUsd: { 100: 2.39, 250: 6.09, 500: 11.99, 1000: 23.99, 2500: 60.99, 5000: 119, 10000: 239 },
    telegramUsdPerStar: 0.02399, // для остальных количеств, в том числе 50
  },

  /* ---------- 💎 TELEGRAM PREMIUM ----------
     badge: отметка на карточке (строку можно не писать). Цена за месяц считается сама.
     telegramUsd: цена в Telegram на iPhone в долларах, для сравнения (курс в config.js). */
  premium: [
    { months: 3,  price: 599,  telegramUsd: 17.99, inStock: true },
    { months: 6,  price: 799,  telegramUsd: 22.99, inStock: true },
    { months: 12, price: 1449, telegramUsd: 39.99, inStock: true, badge: "найвигідніше" },
  ],

  /* ---------- 🎮 ІГРИ ТА КОДИ ----------
     regions: регионы кода. Один регион просто показывается, из нескольких
              покупатель выбирает. Если регион не важен, оставьте [].
     icon:    wallet, gamepad, joystick, blocks, parachute, shield, gift
     ЗАГЛУШКИ: все номиналы, регионы и цены ниже впишите свои. */
  games: [
    {
      name: "Steam", about: "Код на гаманець", icon: "wallet", inStock: true,
      regions: ["Україна"],
      items: [
        { label: "5 $",  price: 0, inStock: true },
        { label: "10 $", price: 0, inStock: true },
        { label: "20 $", price: 0, inStock: true },
        { label: "50 $", price: 0, inStock: true },
      ],
    },
    {
      name: "PlayStation Store", about: "Код поповнення", icon: "gamepad", inStock: true,
      regions: ["США"],
      items: [
        { label: "10 $", price: 0, inStock: true },
        { label: "25 $", price: 0, inStock: true },
        { label: "50 $", price: 0, inStock: true },
      ],
    },
    {
      name: "Xbox", about: "Код поповнення", icon: "joystick", inStock: true,
      regions: ["США"],
      items: [
        { label: "10 $", price: 0, inStock: true },
        { label: "25 $", price: 0, inStock: true },
        { label: "50 $", price: 0, inStock: true },
      ],
    },
    {
      name: "Roblox", about: "Подарункова картка", icon: "blocks", inStock: true,
      regions: [],
      items: [
        { label: "10 $", price: 0, inStock: true },
        { label: "25 $", price: 0, inStock: true },
        { label: "50 $", price: 0, inStock: true },
      ],
    },
    {
      name: "PUBG Mobile", about: "Код на UC", icon: "parachute", inStock: true,
      regions: [],
      items: [
        { label: "60 UC",   price: 0, inStock: true },
        { label: "325 UC",  price: 0, inStock: true },
        { label: "660 UC",  price: 0, inStock: true },
        { label: "1800 UC", price: 0, inStock: true },
      ],
    },
    {
      // Включите (inStock: true), если найдёте поставщика именно КОДОВ
      name: "Brawl Stars / Clash", about: "Код на геми", icon: "shield", inStock: false,
      regions: [],
      items: [
        { label: "80 гемів",  price: 0, inStock: true },
        { label: "170 гемів", price: 0, inStock: true },
      ],
    },
  ],

  /* ---------- Цена «від» для админов батл-каналов ---------- */
  battleRate: 0.72,
};
