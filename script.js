/* Калькуляторы разделов и текст заказа. Цены меняются в products.js, ник в config.js */
"use strict";

const form = $("#order");
const SOLD_OUT = "Тимчасово немає";
const uah = (n, space = NBSP) => `${fmt(n, space)}${space}₴`;

/* ---------- Цены на звёзды ---------- */

const S = PRODUCTS.stars;
const starPacks = shown(S.packages);
const tierFor = (tiers, stars) => tiers.filter((t) => stars >= t.from).pop();

// Считаем в целых тысячных гривны, чтобы не ловить ошибки дробных чисел
function priceFor(stars) {
  const pack = starPacks.find((p) => p.stars === stars);
  if (pack) return pack.price;
  const tier = tierFor(S.customRates, stars);
  if (!tier) return null;
  return Math.ceil((stars * Math.round(tier.rate * 1000)) / (S.roundTo * 1000)) * S.roundTo;
}

// Цена Telegram на iPhone в гривнах. Без курса в config.js сравнение не показываем
const usdToUah = (usd) => Math.round((usd || 0) * (SHOP.usdRate || 0));
const telegramPrice = (stars) => usdToUah(S.telegramUsd[stars] || stars * S.telegramUsdPerStar);

// Если пакет побольше стоит столько же или дешевле, подскажем его
const betterPackage = (stars) => starPacks.find((p) => inStock(p) && p.price && p.stars > stars && p.price <= priceFor(stars));

/* ---------- Ник получателя ---------- */

function cleanUsername(raw) {
  return raw.trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "");
}
const isUsername = (name) => /^[A-Za-z0-9_]{4,32}$/.test(name);
const BAD_USERNAME = "Вкажи нік: 4–32 символи, лише латиниця, цифри та _";

const userInput = $("#username");
const username = () => cleanUsername(userInput.value);

function setError(input, msgEl, text) {
  msgEl.textContent = text;
  input.setAttribute("aria-invalid", text ? "true" : "false");
}
function checkUser() {
  const ok = isUsername(username());
  setError(userInput, $("#userMsg"), ok ? "" : BAD_USERNAME);
  return ok;
}

/* ---------- Билеты ---------- */

function ticket({ group, value, top, price, bottom, small, badge, off, checked }) {
  const below = off ? SOLD_OUT : bottom || (price ? uah(price) + (small ? `<small>${small}</small>` : "") : "Ціна в чаті");
  return `<label class="ticket${off ? " off" : ""}">
    <input type="radio" name="${group}" value="${value}"${checked ? " checked" : ""}${off ? " disabled" : ""}>
    <span class="ticket-body"><span class="t-top">${top}</span><span class="t-bottom">${below}</span></span>${badge && !off ? `<span class="badge">${badge}</span>` : ""}
  </label>`;
}
const picked = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
const ending = (n) => (n % 10 === 1 && n % 100 !== 11 ? "місяць" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "місяці" : "місяців");
const sumPart = (price) => (price ? `Сума ${uah(price, " ")}.` : "Підкажіть, будь ласка, ціну.");

/* ---------- Разделы ----------
   quote() описывает текущий выбор: off = заказать нельзя, price = 0 означает «цена в чате».
   validate() показывает ошибки в полях и возвращает, всё ли заполнено. */

const shops = {
  stars() {
    const custom = $("#customStars");
    const isCustom = () => picked("pack") === "custom";
    const amount = () => (isCustom() ? Number(custom.value.replace(/\D/g, "")) : Number(picked("pack") || 0));
    const first = starPacks.find((p) => p.stars === S.defaultPackage && inStock(p)) || starPacks.find(inStock);
    const customOn = S.customInStock !== false;

    $("#tickets").innerHTML = starPacks.map((p) => ticket({
      group: "pack", value: p.stars, top: fmt(p.stars) + icon("star"), price: p.price, off: !inStock(p), checked: p === first,
    })).join("") + ticket({
      group: "pack", value: "custom", top: '<span class="t-own">Своя кількість</span>', bottom: `від ${fmt(S.minStars)}`, off: !customOn, checked: !first && customOn,
    });

    // Почему это число звёзд нельзя заказать (пустая строка = можно)
    const problem = () => {
      const n = amount();
      if (n < S.minStars) return `Мінімальне замовлення: ${fmt(S.minStars)} зірок`;
      if (starPacks.some((p) => p.stars === n && !inStock(p))) return `${fmt(n)} зірок тимчасово немає`;
      return "";
    };
    const checkAmount = () => { const text = problem(); setError(custom, $("#customMsg"), text); return !text; };

    custom.addEventListener("input", () => {
      const digits = custom.value.replace(/\D/g, "").slice(0, 7);
      custom.value = digits ? fmt(Number(digits)) : "";
      if (!problem()) checkAmount();
      refresh();
    });
    custom.addEventListener("blur", () => { if (isCustom()) checkAmount(); });
    $("#betterDeal").addEventListener("click", (e) => {
      const radio = form.querySelector(`input[name="pack"][value="${e.currentTarget.dataset.stars}"]`);
      radio.checked = true;
      radio.focus();
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    });

    return {
      quote() {
        const n = amount(), bad = problem(), price = bad ? 0 : priceFor(n), tg = telegramPrice(n);
        const better = isCustom() && !bad ? betterPackage(n) : null;
        const hint = $("#betterDeal");
        $("#customField").hidden = !isCustom();
        hint.hidden = !better;
        if (better) {
          hint.textContent = `Вигідніше взяти ${fmt(better.stars)} зірок за ${uah(better.price)}`;
          hint.dataset.stars = better.stars;
        }
        return {
          off: !picked("pack"), incomplete: Boolean(bad), price,
          side: price && tg > price ? `Telegram на iPhone, орієнтовно ${uah(tg)}<b>Економія ≈${NBSP}${uah(tg - price)}</b>` : "",
          text: `Привіт! Хочу замовити ${fmt(n, " ")}⭐ (${picked("who")}) на @${username()}. ${sumPart(price)}`,
          order: { kind: "stars", amount: n, recipient: username() },
        };
      },
      validate() {
        const a = checkAmount(), u = checkUser();
        if (!a) custom.focus(); else if (!u) userInput.focus();
        return a && u;
      },
      change(e) {
        if (e.target.name !== "pack") return;
        if (isCustom() && !custom.value) custom.value = fmt(1500);
        setError(custom, $("#customMsg"), "");
        if (isCustom()) { $("#customField").hidden = false; custom.select(); }
      },
    };
  },

  premium() {
    const perMonth = (p) => `${rateText(p.price / p.months)}${NBSP}₴`;
    const list = shown(PRODUCTS.premium);
    const first = list.find((p) => p.months === 6 && inStock(p)) || list.find(inStock);
    $("#tickets").innerHTML = list.map((p) => ticket({
      group: "pack", value: p.months, top: `${p.months}<small>${ending(p.months)}</small>`, price: p.price, small: `${perMonth(p)}/міс.`, badge: p.badge, off: !inStock(p), checked: p === first,
    })).join("");
    return {
      quote() {
        const p = list.find((x) => String(x.months) === picked("pack"));
        if (!p) return { off: true, price: 0, text: "" };
        const gift = picked("who") === "подарунок" ? " (в подарунок)" : "";
        const side = p.price ? `Ціна за місяць<b>${perMonth(p)}</b>` : "";
        return { price: p.price, side, order: { kind: "premium", amount: p.months, recipient: username() }, text: `Привіт! Хочу Telegram Premium на ${p.months} ${ending(p.months)} для @${username()}${gift}. ${sumPart(p.price)}` };
      },
      validate() { const ok = checkUser(); if (!ok) userInput.focus(); return ok; },
    };
  },

  games() {
    const list = shown(PRODUCTS.games);
    const canBuy = (g) => inStock(g) && shown(g.items).some(inStock);
    const start = list.find(canBuy);
    $("#games").innerHTML = list.map((g, i) => `
      <label class="cat${canBuy(g) ? "" : " off"}">
        <input type="radio" name="game" value="${i}"${g === start ? " checked" : ""}${canBuy(g) ? "" : " disabled"}>
        <span class="cat-body">${icon(g.icon)}<b>${g.name}</b><small>${canBuy(g) ? g.about : SOLD_OUT}</small></span>
      </label>`).join("");

    const game = () => list[Number(picked("game"))];
    function showGame() {
      const g = game();
      if (!g) return;
      const items = shown(g.items), first = items.find(inStock);
      $("#gameName").innerHTML = `${icon(g.icon)}${g.name}`;
      $("#tickets").innerHTML = items.map((x) => ticket({ group: "item", value: g.items.indexOf(x), top: x.label, price: x.price, off: !inStock(x), checked: x === first })).join("");
      $("#regionField").hidden = !g.regions.length;
      $("#regions").innerHTML = g.regions.map((r, i) => `<label><input type="radio" name="region" value="${i}"${i ? "" : " checked"}><span>${r}</span></label>`).join("");
    }
    showGame();
    return {
      quote() {
        const g = game(), x = g?.items[Number(picked("item"))];
        if (!x) return { off: true, price: 0, text: "" };
        const region = g.regions[Number(picked("region") || 0)];
        return { price: x.price, text: `Привіт! Хочу код ${g.name} на ${x.label}${region ? ` (регіон: ${region})` : ""}. ${sumPart(x.price)}` };
      },
      validate: () => true,
      change(e) {
        if (e.target.name !== "game") return;
        showGame();
        // На телефоне калькулятор ниже карточек, показываем его
        if (innerWidth <= 1100) form.scrollIntoView({ behavior: calmMotion.matches ? "auto" : "smooth" });
      },
    };
  },
};

/* ---------- Сумма, кнопки, чат ---------- */

const send = $("#send"), note = $("#note"), copyBtn = $("#copy"), sumEl = $("#sum");

let shownSum = 0, raf = 0, finish = 0;
function animateSum(to) {
  cancelAnimationFrame(raf);
  clearTimeout(finish);
  const paint = (n) => { shownSum = n; sumEl.textContent = uah(n); };
  if (calmMotion.matches) return paint(to);
  // Если анимация подвисла, верная сумма всё равно появится
  finish = setTimeout(() => { cancelAnimationFrame(raf); paint(to); }, 650);
  const from = shownSum, start = performance.now();
  (function step(now) {
    const t = Math.min(1, Math.max(0, now - start) / 550);
    paint(Math.round(from + (to - from) * (1 - (1 - t) ** 4)));
    if (t < 1) raf = requestAnimationFrame(step);
  })(start);
}

const shop = shops[form.dataset.shop]();
let deal = null;

function refresh() {
  deal = shop.quote();
  const ask = !deal.price && !deal.incomplete && !deal.off; // цена ещё не вписана
  sumEl.classList.toggle("ask", ask || Boolean(deal.off));
  if (ask || deal.off) {
    cancelAnimationFrame(raf);
    clearTimeout(finish);
    shownSum = 0;
    sumEl.textContent = deal.off ? SOLD_OUT : "Підкажемо в чаті";
  } else animateSum(deal.price);
  if ($("#saving")) $("#saving").innerHTML = deal.side || "";

  // Надпись меняем, только если она другая: иначе браузер теряет клик сразу после ввода ника
  const label = deal.off ? SOLD_OUT : ask ? "Дізнатися ціну" : "Оформити";
  if (send.textContent !== label) send.textContent = label;
  send.classList.toggle("is-off", Boolean(deal.off));
  send.setAttribute("aria-disabled", String(Boolean(deal.off)));
  copyBtn.disabled = Boolean(deal.off);

  const ready = !deal.off && !deal.incomplete && (!userInput || isUsername(username()));
  if (deal.off) send.removeAttribute("href");
  else send.href = ready && !onSite() && SHOP.telegram ? chatLink(deal.text) : "#order";
  if (onSite()) send.removeAttribute("target");
}

document.addEventListener("change", (e) => {
  if (!e.target.closest("#order, #games")) return;
  shop.change?.(e);
  if (e.target.name === "who" && userInput) {
    $("#userLabel").textContent = { "собі": "Твій @username", "другу": "@username друга", "подарунок": "@username отримувача" }[e.target.value] || "@username переможця";
  }
  if (["pack", "item", "game"].includes(e.target.name)) window.starBurst?.(e.target.closest("label"));
  refresh();
});

userInput?.addEventListener("input", () => { if (isUsername(username())) checkUser(); refresh(); });
userInput?.addEventListener("blur", () => {
  userInput.value = username();
  if (userInput.value) checkUser();
  refresh();
});

send.addEventListener("click", (e) => {
  if (deal.off || !shop.validate()) return e.preventDefault();
  if (onSite()) { e.preventDefault(); refresh(); if (deal.order && deal.price) window.openCheckout(deal); return; }
  if (!SHOP.telegram) { e.preventDefault(); note.textContent = NO_ACCOUNT; return; }
  refresh();
  note.textContent = "Якщо текст не підставився, скопіюй його й встав у чат.";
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
copyBtn.addEventListener("click", async () => {
  if (deal.off || !shop.validate()) return;
  refresh();
  note.textContent = (await copyText(deal.text)) ? "Текст скопійовано. Встав його в чат." : deal.text;
});

/* ---------- Сравнение с Telegram на iPhone: звёзды и Premium ---------- */

if ($("#bars")) {
  const rows = (form.dataset.shop === "premium"
    ? shown(PRODUCTS.premium).map((p) => ({ price: p.price, tg: usdToUah(p.telegramUsd), label: `${p.months}<small>${ending(p.months)}</small>`, sign: "−" }))
    : starPacks.map((p) => ({ price: p.price, tg: telegramPrice(p.stars), label: fmt(p.stars) + icon("star"), sign: `≈${NBSP}` }))
  ).filter((row) => row.price && row.tg);
  $("#compare").hidden = !rows.length;
  $("#rateNote").textContent = `Ціни Telegram на iPhone у $, перераховані за курсом ≈${fmt(Math.round(SHOP.usdRate || 0))}${NBSP}₴/$`;
  $("#bars").innerHTML = rows.map(({ price, tg, label, sign }) => {
    const width = (n) => `--w:${((n / Math.max(tg, price)) * 100).toFixed(2)}%`;
    return `<div class="row" data-reveal>
      <div class="row-n">${label}</div>
      <div class="row-bars">
        <div class="bar us" style="${width(price)}"><span>${uah(price)}</span></div>
        <div class="bar tg" style="${width(tg)}"><span>≈${NBSP}${uah(tg)}</span></div>
      </div>
      ${tg > price ? `<div class="row-save"><small>економія</small>${sign}${uah(tg - price)}</div>` : ""}
    </div>`;
  }).join("");
}

refresh();
