/* Общее для всех страниц: шапка, футер, иконки, форматирование, ссылки в чат */
"use strict";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const NBSP = "\u00a0";
const fmt = (n, space = NBSP) => String(n).replace(/\B(?=(\d{3})+$)/g, space);
const rateText = (r) => r.toFixed(2).replace(".", ",");
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");
const icon = (name) => `<svg class="i" aria-hidden="true"><use href="#${name}"/></svg>`;

/* ---------- Иконки (свои, без логотипов брендов) ---------- */

document.body.insertAdjacentHTML("afterbegin", `<svg width="0" height="0" style="position:absolute" aria-hidden="true">
  <symbol id="star" viewBox="0 0 24 24"><path fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M12 2.5l2.9 6.2 6.6.8-4.9 4.6 1.3 6.7L12 17.5l-5.9 3.3 1.3-6.7L2.5 9.5l6.6-.8z"/></symbol>
  <symbol id="gem" viewBox="0 0 24 24"><g fill="currentColor"><path opacity=".55" d="M6.500 3L2 9.500h5.500z"/><path d="M7 3h10l-1.800 6.500H8.800z"/><path opacity=".55" d="M17.500 3L22 9.500h-5.500z"/><path opacity=".8" d="M2.300 10.700h5.400L11 21z"/><path opacity=".55" d="M9 10.700h6L12 21.500z"/><path opacity=".9" d="M16.300 10.700h5.400L13 21z"/></g></symbol>
  <symbol id="gamepad" viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" d="M7.500 6h9c3.300 0 5.200 2.700 5.500 6.500.300 3.700-.4 6-2.400 6-1.800 0-2.700-1.200-3.800-3.300H8.200c-1.100 2.100-2 3.300-3.800 3.300-2 0-2.700-2.300-2.400-6C2.300 8.700 4.200 6 7.500 6zM7 8.500v1.700H5.300v1.600H7v1.700h1.600v-1.700h1.700v-1.600H8.600V8.500zm8.200 1a1.200 1.200 0 100 2.400 1.200 1.200 0 000-2.400zm2.600 1.800a1.200 1.200 0 100 2.400 1.200 1.200 0 000-2.400z"/></symbol>
  <symbol id="wallet" viewBox="0 0 24 24"><g fill="currentColor"><path opacity=".5" d="M5 6.500L16.500 2.600c.8-.3 1.500.2 1.500 1V6.500z"/><path fill-rule="evenodd" d="M4.500 7.500h15A1.500 1.500 0 0121 9v2.500h-4.500a2.750 2.750 0 000 5.500H21v2.500a1.500 1.500 0 01-1.500 1.500h-15A1.500 1.500 0 013 19.500V9a1.500 1.500 0 011.500-1.500z"/><path d="M16.700 12.800H22v2.900h-5.300a1.450 1.450 0 010-2.900z"/></g></symbol>
  <symbol id="joystick" viewBox="0 0 24 24"><g fill="currentColor"><circle cx="12" cy="6" r="4"/><path opacity=".5" d="M10.800 9.500h2.400V16h-2.400z"/><path d="M5 14.500h4.500V17h5v-2.500H19a2 2 0 012 2V20a1.500 1.500 0 01-1.500 1.500h-15A1.500 1.500 0 013 20v-3.500a2 2 0 012-2z"/></g></symbol>
  <symbol id="blocks" viewBox="0 0 24 24"><g fill="currentColor"><path d="M12 2l4.600 2.600L12 7.200 7.400 4.600z"/><path opacity=".5" d="M7 5.500l4.500 2.600v5L7 10.500z"/><path opacity=".75" d="M17 5.500l-4.500 2.600v5l4.500-2.600z"/><path d="M6.500 11.500l4.600 2.600-4.600 2.600-4.600-2.600z"/><path opacity=".5" d="M1.500 15L6 17.600V22l-4.500-2.500z"/><path opacity=".75" d="M11.500 15L7 17.600V22l4.500-2.500z"/><path d="M17.500 11.500l4.600 2.600-4.600 2.600-4.600-2.600z"/><path opacity=".5" d="M12.500 15l4.500 2.600V22l-4.500-2.500z"/><path opacity=".75" d="M22.500 15L18 17.600V22l4.500-2.500z"/></g></symbol>
  <symbol id="parachute" viewBox="0 0 24 24"><g fill="currentColor"><path opacity=".6" d="M2 11C2 6 5.500 2.500 10 2c-2 2.200-3 5.200-3 9-1.500-1.200-3.500-1.200-5 0z"/><path d="M8 11c0-4 1.500-7.500 4-9 2.500 1.500 4 5 4 9-2.300-1.300-5.700-1.300-8 0z"/><path opacity=".6" d="M22 11c0-5-3.500-8.500-8-9 2 2.200 3 5.200 3 9 1.500-1.200 3.500-1.200 5 0z"/><path d="M8.500 16h7v6h-7z"/></g><path fill="none" stroke="currentColor" stroke-width="1.200" d="M2.500 11.500L9 16.500M21.500 11.500L15 16.500M8.200 11.500l2 4.500M15.800 11.500l-2 4.500"/></symbol>
  <symbol id="shield" viewBox="0 0 24 24"><path fill="currentColor" opacity=".55" d="M12 2v20C6.500 19.500 3 15.500 3 10V5z"/><path fill="currentColor" d="M12 2v20c5.500-2.500 9-6.500 9-12V5z"/></symbol>
  <symbol id="gift" viewBox="0 0 24 24"><g fill="currentColor"><path d="M2.500 7.500H11V12H2.500zM13 7.500h8.500V12H13z"/><path opacity=".6" d="M4 13.500h7V22H4zM13 13.500h7V22h-7z"/></g><path fill="none" stroke="currentColor" stroke-width="2" d="M12 7C8 7 6.500 5.500 7.300 3.800 8.300 2 11 3 12 7c1-4 3.700-5 4.700-3.200C17.500 5.500 16 7 12 7z"/></symbol>
</svg>`);

/* ---------- Шапка, вкладки, футер ---------- */

const SECTIONS = [
  ["stars.html", "Зірки", "star"],
  ["premium.html", "Premium", "gem"],
  ["games.html", "Ігри та коди", "gamepad"],
].filter(([href]) => href !== "games.html" || SHOP.games !== false);
const here = document.body.dataset.page || "";

// Раздел игр выключен в config.js: убираем карточку на главной, а прямую ссылку ведём на главную.
if (SHOP.games === false) {
  if (here === "games.html") location.replace("index.html");
  document.querySelector(".door-games")?.remove();
  document.querySelector(".doors")?.classList.add("two");
}
const current = (href) => (href === here ? ' aria-current="page"' : "");

$("[data-header]").innerHTML = `
  <div class="wrap top-in">
    <a class="logo" href="index.html">${icon("star")}<span data-name></span></a>
    <nav id="nav" class="nav" aria-label="Меню">
      ${SECTIONS.map(([href, name]) => `<a href="${href}"${current(href)}>${name}</a>`).join("")}
      <a href="battles.html"${current("battles.html")}>Для батлів</a>
      <a href="index.html#faq">Питання</a>
    </nav>
    <a class="btn btn-small" href="${here.match(/stars|premium|games/) ? "#order" : "index.html#shop"}">Замовити</a>
    <button class="burger" type="button" aria-expanded="false" aria-controls="nav" aria-label="Меню"><span></span><span></span></button>
  </div>`;

$$("[data-tabs]").forEach((el) => {
  el.innerHTML = SECTIONS.map(([href, name, ic]) => `<a href="${href}"${current(href)}>${icon(ic)}${name}</a>`).join("");
});

$("[data-footer]").innerHTML = `
  <div class="wrap foot-in">
    <a class="logo" href="index.html">${icon("star")}<span data-name></span></a>
    <p>Незалежний продавець, не пов'язаний з&nbsp;Telegram, Valve, Sony, Microsoft та&nbsp;іншими. Усі назви належать їхнім власникам.</p>
  </div>`;

/* ---------- Подстановка настроек ---------- */

const fill = (sel, text) => $$(sel).forEach((el) => { el.textContent = text; });
fill("[data-name]", SHOP.name);
fill("[data-sponsor]", SHOP.sponsor);
fill("[data-battle-rate]", rateText(PRODUCTS.battleRate));
fill("[data-min]", fmt(PRODUCTS.stars.minStars));

// «від 40 ₴» на карточках разделов: самая низкая цена из тех, что есть в наличии
const shown = (list) => list.filter((x) => !x.hidden);
const inStock = (x) => x.inStock !== false;
const fromPrice = {
  stars: PRODUCTS.stars.packages,
  premium: PRODUCTS.premium,
  games: shown(PRODUCTS.games).filter(inStock).flatMap((g) => g.items),
};
$$("[data-from]").forEach((el) => {
  const prices = shown(fromPrice[el.dataset.from]).filter(inStock).map((x) => x.price).filter(Boolean);
  el.textContent = prices.length ? `від ${fmt(Math.min(...prices))}${NBSP}₴` : "Обрати";
});

/* ---------- Ссылки в чат ---------- */

const NO_ACCOUNT = "Чат ще не підключено: впиши нік у config.js.";
// Бот открывается с готовым заказом: ?start=st-1000-nick (звёзды) или pr-6-nick (Premium)
const botLink = (deal) => (SHOP.bot && deal?.start && /^[a-z]{2}-\d{1,7}-[A-Za-z0-9_]{4,32}$/.test(deal.start) ? `https://t.me/${SHOP.bot.replace(/^@/, "")}?start=${deal.start}` : "");
const chatLink = (text) => `https://t.me/${SHOP.telegram.replace(/^@/, "")}?text=${encodeURIComponent(text)}`;

$$("[data-partner]").forEach((link) => {
  if (SHOP.telegram) link.href = chatLink("Привіт! Веду батл-канал, хочу обговорити зірки на призи.");
  link.addEventListener("click", (e) => {
    if (!SHOP.telegram) { e.preventDefault(); link.textContent = NO_ACCOUNT; }
  });
});

/* ---------- Меню на телефоне ---------- */

const burger = $(".burger");
const toggleMenu = (open) => {
  $("#nav").classList.toggle("open", open);
  burger.setAttribute("aria-expanded", String(open));
};
burger.addEventListener("click", () => toggleMenu(burger.getAttribute("aria-expanded") !== "true"));
$("#nav").addEventListener("click", () => toggleMenu(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") toggleMenu(false); });
