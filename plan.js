"use strict";
// Вариант приложения. false — полный (сайт и сборки с GitHub), true — бесплатный (сборки для App Store и Google Play).
// Значение подставляет scripts/build-www.mjs при SHUT_EDITION=free. Для проверки в браузере: index.html?free=1
// В бесплатном варианте нет Telegram-бота (кроме тех, кто уже его подключил), одноразовых ссылок и длинной истории заметок.
// О платной версии приложение не сообщает: продажи ещё нет, а магазины не принимают неработающие функции.
window.SHUT_FREE = false;
if (/[?&]free=1\b/.test(location.search)) window.SHUT_FREE = true;
