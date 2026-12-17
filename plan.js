"use strict";
// Вариант приложения. false — полный (сайт и сборки с GitHub), true — бесплатный (сборки для App Store и Google Play).
// Значение подставляет scripts/build-www.mjs при SHUT_EDITION=free. Для проверки в браузере: index.html?free=1
// В бесплатном варианте нет Telegram-бота (кроме тех, кто уже его подключил), одноразовых ссылок и длинной истории заметок.
// SHUT_PLUS включает покупку (plus.js). Пока false, приложение о платной версии не сообщает: сборка с SHUT_PLUS=1 — только когда товары заведены в App Store.
window.SHUT_FREE = false;
window.SHUT_PLUS = false;
if (/[?&]free=1\b/.test(location.search)) window.SHUT_FREE = true;
if (/[?&]plus=1\b/.test(location.search)) window.SHUT_FREE = window.SHUT_PLUS = true;
window.shutFree = () => window.SHUT_FREE; // plus.js заменяет: с действующей покупкой ограничений нет
