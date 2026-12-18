"use strict";
// SHUT_FREE — бесплатная версия с ограничениями (limits.js). Одна и та же везде: на сайте, на ПК и в магазинах.
// Старые пользователи и покупатели Plus ограничений не видят.
// Проверка на своём компьютере: index.html?full=1 — без ограничений, ?plus=1 — с экраном покупки.
// SHUT_PLUS включает покупку (plus.js). Пока false, приложение о платной версии не сообщает: сборка с SHUT_PLUS=1 — только когда товары заведены в App Store.
window.SHUT_FREE = true;
window.SHUT_PLUS = false;
if (location.hostname === "localhost" && !window.Capacitor) {
  if (/[?&]full=1\b/.test(location.search)) window.SHUT_FREE = false;
  if (/[?&]plus=1\b/.test(location.search)) window.SHUT_PLUS = true;
}
window.shutFree = () => window.SHUT_FREE; // plus.js заменяет: с действующей покупкой ограничений нет
