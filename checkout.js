/* Оплата на сайте: заказ → банка Monobank → квитанция → заказ приходит в бот.
   Включается, когда в config.js заполнены api и jar. */
"use strict";

(() => {
  if (!onSite()) return;
  const API = SHOP.api.replace(/\/+$/, "");
  const KEY = "starshop_orders";
  const POLL_MS = 15000;

  $("#copy")?.remove();
  if ($("#note")) $("#note").textContent = "Оплата карткою на банку Monobank, квитанцію прикріпиш тут же.";

  document.body.insertAdjacentHTML("beforeend", `
    <dialog class="pay" id="pay" aria-labelledby="payTitle">
      <button class="pay-x" type="button" data-close aria-label="Закрити">×</button>
      <div id="payBody"></div>
    </dialog>`);
  const dlg = $("#pay"), body = $("#payBody");
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); });
  dlg.addEventListener("close", stopPoll);

  /* ---------- Сохранённые заказы (чтобы вернуться к оплате и статусу) ---------- */
  const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const save = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 10))); } catch { /* приватный режим */ } };
  const remember = (o) => save([{ code: o.code, token: o.token, at: Date.now() }, ...saved().filter((x) => x.code !== o.code)]);
  const forget = (code) => save(saved().filter((x) => x.code !== code));

  /* ---------- Сервер ---------- */
  async function api(path, { method = "GET", json, file, token } = {}) {
    const headers = {};
    if (token) headers["X-Order-Token"] = token;
    if (json) headers["Content-Type"] = "application/json";
    if (file) headers["Content-Type"] = file.type || "application/octet-stream";
    let r;
    try {
      r = await fetch(API + path, { method, headers, body: json ? JSON.stringify(json) : file });
    } catch {
      throw new Error("Немає зв'язку з сервером. Перевір інтернет і спробуй ще раз.");
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 409) throw Object.assign(new Error(ERRORS[data.error] || "Щось пішло не так. Спробуй ще раз або напиши нам."), { code: data.error, status: r.status });
    return data;
  }
  const ERRORS = {
    too_many: "Забагато спроб. Зачекай кілька хвилин.",
    bad_username: BAD_USERNAME,
    unavailable: "Цей товар зараз недоступний.",
    bad_file: "Це не схоже на квитанцію. Прикріпи скріншот (JPG, PNG) або PDF.",
    too_big: "Файл завеликий, до 10 МБ. Зроби скріншот квитанції.",
    not_found: "Замовлення не знайдено.",
    try_later: "Не вдалося передати квитанцію. Спробуй ще раз за хвилину.",
  };

  /* ---------- Экраны ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const what = (o) => (o.kind === "stars" ? `${fmt(o.amount)}${NBSP}⭐` : `Telegram Premium на ${o.amount} ${ending(o.amount)}`);
  const head = (o) => `<p class="pay-code">Замовлення <b>${esc(o.code)}</b></p>
    <h2 id="payTitle">${what(o)} <small>для @${esc(o.recipient)}</small></h2>`;
  const HOURS = `Працюємо щодня ${esc(SHOP.hours || "з 10:00 до 23:00")}. Зірки надходять від 5 хвилин до 1 години після оплати.`;
  const support = SHOP.telegram ? `<a href="https://t.me/${esc(SHOP.telegram.replace(/^@/, ""))}" target="_blank" rel="noopener">@${esc(SHOP.telegram.replace(/^@/, ""))}</a>` : "";

  function show(html) { body.innerHTML = html; if (!dlg.open) dlg.showModal(); }

  function payScreen(o, note = "") {
    show(`${head(o)}
      ${note ? `<p class="pay-alert">${note}</p>` : ""}
      <ol class="pay-steps">
        <li><span>Переведи рівно <b>${uah(o.price)}</b> на банку Monobank</span>
          <a class="btn btn-main" href="${esc(SHOP.jar)}" target="_blank" rel="noopener">Відкрити банку</a>
          ${SHOP.jarCard ? `<span class="pay-or">або переказ на картку банки з будь-якого банку:</span>
          <button class="pay-copy pay-card" type="button" data-copy="${esc(SHOP.jarCard.replace(/\s/g, ""))}">${esc(SHOP.jarCard)} <small>скопіювати</small></button>` : ""}</li>
        <li><span>У коментарі до переказу напиши код (якщо банк дозволяє)</span>
          <button class="pay-copy" type="button" data-copy="${esc(o.code)}">${esc(o.code)} <small>скопіювати</small></button></li>
        <li><span>Прикріпи квитанцію: скріншот або PDF</span>
          <label class="pay-file"><input type="file" id="receipt" accept="image/*,application/pdf"><b id="fileName">Обрати файл</b></label>
          <p class="msg" id="payMsg" role="alert"></p>
          <button class="btn btn-main" type="button" id="sendReceipt" disabled>Надіслати квитанцію</button></li>
      </ol>
      <p class="pay-note">${HOURS}</p>`);
    const input = $("#receipt"), btn = $("#sendReceipt"), msg = $("#payMsg");
    input.addEventListener("change", () => {
      const f = input.files[0];
      $("#fileName").textContent = f ? f.name : "Обрати файл";
      msg.textContent = f && f.size > 10 * 1024 * 1024 ? ERRORS.too_big : "";
      btn.disabled = !f || Boolean(msg.textContent);
    });
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "Надсилаємо…";
      msg.textContent = "";
      try {
        const r = await api(`/api/orders/${o.code}/receipt`, { method: "POST", file: input.files[0], token: o.token });
        statusScreen({ ...o, ...r });
      } catch (e) {
        msg.textContent = e.message;
        btn.disabled = false;
        btn.textContent = "Надіслати квитанцію";
      }
    });
  }

  const STATUS = {
    claimed: ["⏳", "Квитанцію отримали", "Перевіряємо оплату. Сторінку можна закрити: статус збережеться тут."],
    paid: ["✅", "Оплату підтверджено", "Надсилаємо. Зазвичай це від 5 хвилин до 1 години."],
    done: ["🎉", "Готово!", ""],
  };

  function statusScreen(o) {
    if (o.status === "new") return payScreen(o);
    if (o.status === "rejected") {
      return payScreen(o, `Оплату не знайшли. Перевір, що переказ рівно ${uah(o.price)} з кодом ${esc(o.code)} у коментарі, і прикріпи квитанцію ще раз.${support ? ` Якщо все правильно, напиши ${support}.` : ""}`);
    }
    const [emoji, title, text] = STATUS[o.status] || STATUS.claimed;
    const doneText = o.kind === "stars" ? `Зірки надіслано на @${esc(o.recipient)}. Дякуємо за покупку!` : `Premium оформлено для @${esc(o.recipient)}. Дякуємо за покупку!`;
    show(`${head(o)}
      <div class="pay-status"><span class="pay-emoji" aria-hidden="true">${emoji}</span><h3>${title}</h3><p>${o.status === "done" ? doneText : text}</p></div>
      ${o.status === "done" ? `<button class="btn btn-main" type="button" data-close>Закрити</button>` : `<p class="pay-note">${HOURS}</p>`}
      ${support && o.status !== "done" ? `<p class="pay-note">Питання: ${support}</p>` : ""}`);
    if (o.status === "done") forget(o.code), banner();
    else poll(o);
  }

  let timer = 0;
  function stopPoll() { clearTimeout(timer); timer = 0; }
  function poll(o) {
    stopPoll();
    timer = setTimeout(async () => {
      if (!dlg.open) return;
      try {
        const r = await api(`/api/orders/${o.code}`, { token: o.token });
        if (r.status !== o.status) return statusScreen({ ...o, ...r });
      } catch { /* попробуем позже */ }
      poll(o);
    }, POLL_MS);
  }

  body.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const ok = await copyText(b.dataset.copy);
    b.querySelector("small").textContent = ok ? "скопійовано ✓" : "скопіюй вручну";
  });

  /* ---------- Новый заказ ---------- */
  window.openCheckout = async (deal) => {
    if (!shop.validate()) return;
    send.classList.add("is-busy");
    try {
      const o = await api("/api/orders", { method: "POST", json: deal.order });
      remember(o);
      banner();
      payScreen(o);
    } catch (e) {
      $("#note").textContent = e.message;
    } finally {
      send.classList.remove("is-busy");
    }
  };

  /* ---------- Плашка «твоє замовлення» при возвращении ---------- */
  async function banner() {
    $("#myOrder")?.remove();
    const last = saved().find((x) => Date.now() - x.at < 7 * 864e5);
    if (!last) return;
    try {
      const o = { ...last, ...(await api(`/api/orders/${last.code}`, { token: last.token })) };
      if (o.status === "done") return forget(o.code);
      const label = { new: "чекає оплати", rejected: "оплату не знайдено", claimed: "перевіряємо оплату", paid: "оплачено, надсилаємо" }[o.status] || "";
      form.insertAdjacentHTML("afterbegin", `<button class="my-order" id="myOrder" type="button">Твоє замовлення <b>${esc(o.code)}</b>: ${label} →</button>`);
      $("#myOrder").addEventListener("click", async () => {
        try { statusScreen({ ...last, ...(await api(`/api/orders/${last.code}`, { token: last.token })) }); } catch { statusScreen(o); }
      });
    } catch (e) {
      if (e.code === "not_found") forget(last.code);
    }
  }
  banner();
})();
