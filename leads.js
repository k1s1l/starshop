/* Заявка на сотрудничество с батл-каналом: форма на сайте → бот и панель.
   Включается в config.js: leadsOnSite: true (нужен сервер заказов). */
"use strict";

(() => {
  if (!(SHOP.leadsOnSite && SHOP.api)) return;
  const API = SHOP.api.replace(/\/+$/, "");
  document.body.insertAdjacentHTML("beforeend", `
    <dialog class="pay" id="lead" aria-labelledby="leadTitle">
      <button class="pay-x" type="button" data-close aria-label="Закрити">×</button>
      <form id="leadForm" novalidate>
        <h2 id="leadTitle">Заявка на співпрацю</h2>
        <div class="lead-fields">
          <label>Канал батлів<input name="channel" required maxlength="100" placeholder="@канал або посилання"></label>
          <label>Твій Telegram для зв'язку<input name="contact" required maxlength="100" placeholder="@username"></label>
          <label>Підписників<input name="subscribers" inputmode="numeric" maxlength="30" placeholder="наприклад 1200"></label>
          <label>Скільки зірок на приз<input name="stars" inputmode="numeric" maxlength="30" placeholder="наприклад 500"></label>
          <label>Коментар<textarea name="note" rows="3" maxlength="500" placeholder="як часто батли, побажання"></textarea></label>
        </div>
        <p class="msg" id="leadMsg" role="alert"></p>
        <button class="btn btn-main" type="submit">Надіслати заявку</button>
        <p class="pay-note">Відповімо в Telegram. Працюємо щодня ${SHOP.hours || "з 10:00 до 23:00"}.</p>
      </form>
    </dialog>`);
  const dlg = $("#lead"), form = $("#leadForm"), msg = $("#leadMsg");
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); });

  $$("[data-partner]").forEach((link) => {
    link.removeAttribute("target");
    link.href = "#price";
    link.addEventListener("click", (e) => { e.preventDefault(); e.stopImmediatePropagation(); msg.textContent = ""; dlg.showModal(); }, true);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if ((data.channel || "").trim().length < 2) return (msg.textContent = "Вкажи канал.");
    if ((data.contact || "").trim().length < 2) return (msg.textContent = "Вкажи, як з тобою зв'язатися.");
    const btn = form.querySelector("[type=submit]");
    btn.disabled = true;
    msg.textContent = "";
    try {
      const r = await fetch(API + "/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (r.status === 429) throw new Error("Заявку вже надіслано. Ми напишемо тобі.");
      if (!r.ok) throw new Error("Не вдалося надіслати. Спробуй ще раз.");
      form.innerHTML = `<div class="pay-status"><span class="pay-emoji" aria-hidden="true">🤝</span><h3>Заявку надіслано!</h3>
        <p>Напишемо тобі в Telegram найближчим часом.</p></div><button class="btn btn-main" type="button" data-close>Закрити</button>`;
    } catch (err) {
      msg.textContent = err.message === "Failed to fetch" ? "Немає зв'язку з сервером. Спробуй ще раз." : err.message;
      btn.disabled = false;
    }
  });
})();
