// Every IPC handler must go through src/ipc-guard.js. guardIpc wraps ipcMain.handle and ipcMain.on only, so this
// checks the main process registers handlers with those two, and only after guardIpc ran.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.js') && f !== 'ipc-guard.js');

test('no IPC registration that guardIpc does not wrap', () => {
  for (const f of files) {
    const code = fs.readFileSync(path.join(SRC, f), 'utf8');
    assert.ok(!/ipcMain\.(once|handleOnce|addListener|prependListener)\b/.test(code), `${f}: use ipcMain.handle / ipcMain.on`);
    assert.ok(!/\.ipc\.(on|once|handle|handleOnce)\b/.test(code), `${f}: webContents.ipc / session IPC is not guarded`);
  }
});

test('handlers are registered only in main.js, after guardIpc', () => {
  for (const f of files) {
    if (f === 'main.js') continue;
    assert.ok(!/ipcMain\.(handle|on)\(/.test(fs.readFileSync(path.join(SRC, f), 'utf8')), `${f} registers IPC handlers`);
  }
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  const guard = main.indexOf('guardIpc(ipcMain');
  const first = main.search(/ipcMain\.(handle|on)\(/);
  assert.ok(guard > 0, 'guardIpc is called');
  assert.ok(first > guard, 'the first handler comes after guardIpc');
});
