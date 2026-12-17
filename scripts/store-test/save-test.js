// Только для проверочной сборки в CI (в приложение для магазинов не попадает): через 6 секунд вызывает сохранение файла.
setTimeout(() => { download(new Blob(['{"test":true}'], { type: "application/json" }), "shut-test.json").then(r => console.log("SAVE-RESULT " + r)); }, 6000);
