# Публикация SHUT в App Store и Google Play

Папка `store/`: тексты (`listing-ru.md`, `listing-en.md`), снимки экранов (`screenshots/`), обложка и значок Google Play (`google-play/`).

Адреса для анкет:
- Политика конфиденциальности: https://noname15092025-ctrl.github.io/seif/privacy.html
- Удаление данных (Google спрашивает отдельно): https://noname15092025-ctrl.github.io/seif/privacy.html#delete
- Поддержка: https://github.com/noname15092025-ctrl/seif/issues

## До отправки
1. Обновить в Cloudflare оба воркера: `vault-sync-d1` ← `sync-worker-d1.js`, `vault` ← `sync-worker.js`. Без этого «Удалить сейф и данные из облака» не сработает.
2. Опубликовать сайт с `privacy.html`.
3. Проверить `SHUT-test.apk` и iPhone-сборку на настоящих телефонах: вход по лицу или отпечатку, камера, голос, уведомления, отступы сверху и снизу.

## Google Play
1. Аккаунт разработчика: https://play.google.com/console — разовый взнос и проверка личности.
2. Создать приложение: название из `listing-*.md`, «Приложение», «Бесплатно».
3. Actions → **Store** → последний запуск → артефакт **SHUT-google-play** → `SHUT.aab`. Загрузить в «Закрытое тестирование». Подпись приложений Google (Play App Signing) оставить включённой.
4. **Личный аккаунт, созданный после 13 ноября 2023 года:** нужны 12 тестировщиков, которые не выходят из закрытого теста 14 дней подряд. Только потом откроется публикация для всех.
5. Анкеты:
   - Реклама — нет. Возраст — не для детей. Категория — «Инструменты».
   - Доступ к приложению — «ограничен»: вход не нужен, рецензент создаёт сейф сам (текст ниже).
   - Безопасность данных: собираются «Другой пользовательский контент» (зашифрованный сейф; цель — работа приложения; необязательно — нет), передача шифруется, удаление по запросу — да, данные третьим лицам не передаются.
   - Финансовые функции — нет: приложение хранит записи, но не проводит платежи и не управляет криптовалютой.

Версия из Google Play подписана другим ключом, поэтому не встанет поверх APK с GitHub. Перед переходом проверьте 12 слов и синхронизацию, удалите старую и установите новую.

## App Store
1. Apple Developer Program: https://developer.apple.com/programs/enroll/ — 99 $ в год.
2. App Store Connect → Apps → «+»: платформа iOS, Bundle ID `app.shut.wallet` (сначала зарегистрировать его: developer.apple.com → Identifiers). Если занят, сменить `appId` в `capacitor.config.json`.
3. Users and Access → Integrations → App Store Connect API → ключ с ролью **Admin**. Файл `.p8` скачивается один раз. Никому его не отправляйте.
4. GitHub → Settings → Secrets and variables → Actions, четыре секрета:
   `APPLE_TEAM_ID` (Membership → Team ID), `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (весь текст файла `.p8`).
5. Actions → **Store** → Run workflow → отметить «Отправить iPhone-сборку». Через 10–30 минут она появится в TestFlight.
6. Заполнить карточку: тексты, снимки `screenshots/ios-6.9`, категория «Утилиты» или «Производительность».
7. Конфиденциальность (App Privacy): Other User Content → App Functionality → связано с пользователем → не для слежки.
8. Шифрование (Export Compliance): приложение использует стандартные алгоритмы (AES, XChaCha20, Argon2id), часть из них — своя реализация, а не система Apple. Отвечать именно так. Для Франции Apple может попросить отдельную декларацию. Если её нет, Францию можно исключить из стран.

Виджет iPhone в эту сборку не входит. Сборка только для iPhone: на iPad она откроется в режиме iPhone.

### Текст для рецензента (App Review Notes / Доступ к приложению)
> No account or login is required. Tap "Create a free vault", write down the 12 words, confirm the requested ones, then set any master password. All features are available for free right away. The vault is encrypted on the device; the server stores only ciphertext. To delete all data: Settings → Danger zone → "Delete vault and cloud data". The camera is used for QR codes and barcodes, the microphone for dictating tasks. The app stores notes about cards and wallets but does not process payments or hold cryptocurrency.
