"use strict";
/* SHUT · Главная страница сайта: кнопка «Войти» и «шифрование на глазах» */
(() => {
  $("b-login").onclick = () => store.all().length ? gotoUnlock() : $("b-restore").click();

  // Ключ случайный, живёт только в памяти вкладки
  const inp = $("cf-in"), out = $("cf-out");
  let key = null, run = 0;
  const encrypt = async () => {
    const n = ++run, iv = rand(12);
    key = key || crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt"]);
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key, enc.encode(inp.value)));
    if (n === run) out.textContent = b64(iv) + b64(c);
  };
  inp.addEventListener("input", encrypt); encrypt();
})();
