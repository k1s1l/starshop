/* Логика магазина: цены, калькулятор, текст заказа. Цены и ник меняются в config.js */
"use strict";

const $ = (sel) => document.querySelector(sel);
const NBSP = "\u00a0";
const fmt = (n, space = NBSP) => String(n).replace(/\B(?=(\d{3})+$)/g, space);
const rateText = (r) => r.toFixed(2).replace(".", ",");
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- Цены ---------- */

// Считаем в целых тысячных гривны, чтобы не ловить ошибки дробных чисел
function priceFor(stars) {
  const pack = SHOP.packages.find((p) => p.stars === stars);
  if (pack) return pack.price;
  const tier = SHOP.customRates.filter((t) => stars >= t.from).pop();
  if (!tier) return null;
  const milli = stars * Math.round(tier.rate * 1000);
  return Math.ceil(milli / (SHOP.roundTo * 1000)) * SHOP.roundTo;
}

// Округляем вниз, чтобы не завышать экономию
const telegramPrice = (stars) => Math.floor((stars * Math.round(SHOP.telegramRate * 1000)) / 1000);

// Если пакет побольше стоит столько же или дешевле, подскажем его
const betterPackage = (stars) => SHOP.packages.find((p) => p.stars > stars && p.price <= priceFor(stars));

/* ---------- Проверка ника ---------- */

function cleanUsername(raw) {
  return raw.trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "");
}
const isUsername = (name) => /^[A-Za-z0-9_]{4,32}$/.test(name);

/* ---------- Подстановка настроек в страницу ---------- */

const fill = (sel, text) => document.querySelectorAll(sel).forEach((el) => { el.textContent = text; });
fill("[data-name]", SHOP.name);
fill("[data-sponsor]", SHOP.sponsor);
fill("[data-tg-rate]", rateText(SHOP.telegramRate));
fill("[data-battle-rate]", rateText(SHOP.battleRate));
fill("[data-min]", fmt(SHOP.minStars));
document.title = `${SHOP.name}: Telegram Stars дешевше, ніж у самому Telegram`;

const starIcon = '<svg class="i" aria-hidden="true"><use href="#star"/></svg>';
const ticket = (value, top, bottom, checked) => `
  <label class="ticket">
    <input type="radio" name="pack" value="${value}" ${checked ? "checked" : ""}>
    <span class="ticket-body"><span class="t-top">${top}</span><span class="t-bottom">${bottom}</span></span>
  </label>`;

$("#tickets").innerHTML =
  SHOP.packages.map((p) => ticket(p.stars, fmt(p.stars) + starIcon, `${fmt(p.price)}${NBSP}₴`, p.stars === SHOP.defaultPackage)).join("") +
  ticket("custom", '<span class="t-own">Своя кількість</span>', `від ${fmt(SHOP.minStars)}`, false);

$("#bars").innerHTML = SHOP.packages.map((p) => {
  const tg = telegramPrice(p.stars);
  return `
  <div class="row" data-reveal>
    <div class="row-n">${fmt(p.stars)}${starIcon}</div>
    <div class="row-bars">
      <div class="bar us" style="--w:${Math.min(100, (p.price / tg) * 100).toFixed(2)}%"><span>${fmt(p.price)}${NBSP}₴</span></div>
      <div class="bar tg"><span>≈${NBSP}${fmt(tg)}${NBSP}₴</span></div>
    </div>
    <div class="row-save"><small>економія</small>≈${NBSP}${fmt(Math.max(0, tg - p.price))}${NBSP}₴</div>
  </div>`;
}).join("");

/* ---------- Калькулятор ---------- */

const form = $("#order");
const customInput = $("#customStars");
const userInput = $("#username");
const send = $("#send");
const note = $("#note");
const isCustom = () => form.elements.pack.value === "custom";

function currentStars() {
  return isCustom() ? Number(customInput.value.replace(/\D/g, "")) : Number(form.elements.pack.value);
}

function orderText() {
  const stars = currentStars();
  return `Привіт! Хочу замовити ${fmt(stars, " ")}⭐ (${form.elements.who.value}) на @${cleanUsername(userInput.value)}. Сума ${fmt(priceFor(stars), " ")} ₴.`;
}

const chatLink = (text) => `https://t.me/${SHOP.telegram.replace(/^@/, "")}?text=${encodeURIComponent(text)}`;

// Плавный счётчик суммы
let shown = 0, raf = 0, finish = 0;
function animateSum(to) {
  cancelAnimationFrame(raf);
  clearTimeout(finish);
  const out = $("#sum");
  const paint = (n) => { shown = n; out.textContent = `${fmt(n)}${NBSP}₴`; };
  if (calmMotion.matches) return paint(to);
  // Если анимация подвисла, верная сумма всё равно появится
  finish = setTimeout(() => { cancelAnimationFrame(raf); paint(to); }, 650);
  const from = shown, start = performance.now();
  (function step(now) {
    const t = Math.min(1, Math.max(0, now - start) / 550);
    paint(Math.round(from + (to - from) * (1 - (1 - t) ** 4)));
    if (t < 1) raf = requestAnimationFrame(step);
  })(start);
}

function setError(input, msgEl, text) {
  msgEl.textContent = text;
  input.setAttribute("aria-invalid", text ? "true" : "false");
}

const starsOk = () => currentStars() >= SHOP.minStars;
const userOk = () => isUsername(cleanUsername(userInput.value));

function update() {
  const stars = currentStars();
  const ok = starsOk();
  const price = ok ? priceFor(stars) : 0;
  $("#customField").hidden = !isCustom();
  animateSum(price);

  const tg = telegramPrice(stars);
  $("#saving").innerHTML = ok && tg > price
    ? `У Telegram орієнтовно ${fmt(tg)}${NBSP}₴<b>Економія ≈${NBSP}${fmt(tg - price)}${NBSP}₴</b>` : "";

  const better = isCustom() && ok ? betterPackage(stars) : null;
  const hint = $("#betterDeal");
  hint.hidden = !better;
  if (better) {
    hint.textContent = `Вигідніше взяти ${fmt(better.stars)} зірок за ${fmt(better.price)}${NBSP}₴`;
    hint.dataset.stars = better.stars;
  }

  if (ok && userOk() && SHOP.telegram) send.href = chatLink(orderText());
  else send.href = "#order";
}

// Показывает ошибки и ставит курсор в первое неверное поле
function validate() {
  setError(customInput, $("#customMsg"), starsOk() ? "" : `Мінімальне замовлення: ${fmt(SHOP.minStars)} зірок`);
  setError(userInput, $("#userMsg"), userOk() ? "" : "Вкажіть нік: 4–32 символи, лише латиниця, цифри та _");
  if (!starsOk()) customInput.focus();
  else if (!userOk()) userInput.focus();
  return starsOk() && userOk();
}

form.addEventListener("change", (e) => {
  if (e.target.name === "pack") {
    if (isCustom() && !customInput.value) customInput.value = fmt(1500);
    setError(customInput, $("#customMsg"), "");
    window.starBurst?.(e.target.closest(".ticket"));
  }
  if (e.target.name === "who") {
    $("#userLabel").textContent = { "собі": "Ваш @username", "другу": "@username друга" }[e.target.value] || "@username переможця";
  }
  update();
  if (e.target.value === "custom") customInput.select();
});

customInput.addEventListener("input", () => {
  const digits = customInput.value.replace(/\D/g, "").slice(0, 7);
  customInput.value = digits ? fmt(Number(digits)) : "";
  if (starsOk()) setError(customInput, $("#customMsg"), "");
  update();
});
customInput.addEventListener("blur", () => {
  if (isCustom() && !starsOk()) setError(customInput, $("#customMsg"), `Мінімальне замовлення: ${fmt(SHOP.minStars)} зірок`);
});

userInput.addEventListener("input", () => {
  if (userOk()) setError(userInput, $("#userMsg"), "");
  update();
});
userInput.addEventListener("blur", () => {
  userInput.value = cleanUsername(userInput.value);
  if (userInput.value && !userOk()) setError(userInput, $("#userMsg"), "Вкажіть нік: 4–32 символи, лише латиниця, цифри та _");
  update();
});

$("#betterDeal").addEventListener("click", (e) => {
  const radio = form.querySelector(`input[name="pack"][value="${e.currentTarget.dataset.stars}"]`);
  radio.checked = true;
  radio.focus();
  radio.dispatchEvent(new Event("change", { bubbles: true }));
});

const NO_ACCOUNT = "Чат ще не підключено: впишіть нік у config.js.";

send.addEventListener("click", (e) => {
  if (!validate()) return e.preventDefault();
  if (!SHOP.telegram) { e.preventDefault(); note.textContent = NO_ACCOUNT; return; }
  update();
  note.textContent = "Якщо текст не підставився, скопіюйте його й вставте в чат.";
});
form.addEventListener("submit", (e) => { e.preventDefault(); send.click(); });

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* старый браузер или файл с диска */ }
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = "position:fixed;top:0;opacity:0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

$("#copy").addEventListener("click", async () => {
  if (!validate()) return;
  const text = orderText();
  note.textContent = (await copyText(text)) ? "Текст скопійовано. Вставте його в чат." : text;
});

/* ---------- Сотрудничество ---------- */

const partner = $("#partner");
if (SHOP.telegram) partner.href = chatLink("Привіт! Проводжу батли й хочу обговорити співпрацю: зірки переможцям і згадка спонсора призу в пості.");
partner.addEventListener("click", (e) => {
  if (!SHOP.telegram) { e.preventDefault(); partner.textContent = NO_ACCOUNT; }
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

update();
