const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const path = require('path')
const fs = require('fs')

function createWindow () {
  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  })

  win.loadFile('index.html')
  // win.webContents.openDevTools()
}

// IPC Handlers for Save/Load
ipcMain.handle('save-level', async (event, data) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
        filters: [{ name: 'Level JSON', extensions: ['json'] }]
    });
    
    if (canceled || !filePath) return false;
    
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
        return true;
    } catch (err) {
        console.error('Save failed:', err);
        return false;
    }
});

ipcMain.handle('load-level', async (event) => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [{ name: 'Level JSON', extensions: ['json'] }]
    });
    
    if (canceled || filePaths.length === 0) return null;
    
    try {
        const content = fs.readFileSync(filePaths[0], 'utf-8');
        return JSON.parse(content);
    } catch (err) {
        console.error('Load failed:', err);
        return null;
    }
});

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
