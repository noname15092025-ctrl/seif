#!/bin/sh
# Собирает расширение браузера: папка extension + общие файлы приложения. Запуск: sh scripts/build-ext.sh <куда>
set -e
cd "$(dirname "$0")/.."
out="${1:?укажите папку}"
mkdir -p "$out"
cp -R extension/. "$out"/
cp vault-core.js xchacha.js argon2.js argon2-worker.js "$out"/
echo "готово: $out"
