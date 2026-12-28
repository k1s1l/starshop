/* Общее для всех страниц: форматирование, подстановка настроек, ссылки в чат, меню */
"use strict";

const $ = (sel) => document.querySelector(sel);
const NBSP = "\u00a0";
const fmt = (n, space = NBSP) => String(n).replace(/\B(?=(\d{3})+$)/g, space);
const rateText = (r) => r.toFixed(2).replace(".", ",");
const calmMotion = matchMedia("(prefers-reduced-motion: reduce)");

const fill = (sel, text) => document.querySelectorAll(sel).forEach((el) => { el.textContent = text; });
fill("[data-name]", SHOP.name);
fill("[data-sponsor]", SHOP.sponsor);
fill("[data-battle-rate]", rateText(SHOP.battleRate));
fill("[data-min]", fmt(SHOP.minStars));

/* ---------- Ссылки в чат ---------- */

const NO_ACCOUNT = "Чат ще не підключено: впишіть нік у config.js.";
const chatLink = (text) => `https://t.me/${SHOP.telegram.replace(/^@/, "")}?text=${encodeURIComponent(text)}`;

document.querySelectorAll("[data-partner]").forEach((link) => {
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
