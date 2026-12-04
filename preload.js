const { contextBridge, ipcRenderer, webUtils } = require('electron');

// nodeIntegrationInSubFrames runs this preload in EVERY subframe (so Split Window
// panes get window.api). But the sandboxed remote-utility / email iframes must
// stay privilege-free — so only expose the bridge in our real app frames
// (the top window and split panes both load `renderer/index.html`).
const __isAppFrame = /\/renderer\/index\.html$/i.test(location.pathname || '');

const __api = {
  loadData: (filename) => ipcRenderer.invoke('data:load', filename),
  saveData: (filename, data) => ipcRenderer.invoke('data:save', filename, data),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  // File attachments
  openFileDialog: () => ipcRenderer.invoke('dialog:openFiles'),
  openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
  // Google auth via main process BrowserWindow
  googleSignIn: () => ipcRenderer.invoke('auth:googleSignIn'),
  // Outlook local integration (reads from desktop Outlook via COM)
  outlookFetchLocal: (daysBack, daysForward) => ipcRenderer.invoke('outlook:fetchLocal', daysBack, daysForward),
  // 3D Printer (Moonraker)
  printer: {
    apiGet: (baseUrl, path) => ipcRenderer.invoke('printer:apiGet', baseUrl, path),
    apiPost: (baseUrl, path, body) => ipcRenderer.invoke('printer:apiPost', baseUrl, path, body),
    uploadFile: (baseUrl, filePath) => ipcRenderer.invoke('printer:uploadFile', baseUrl, filePath),
    uploadFileData: (baseUrl, filename, base64Data) => ipcRenderer.invoke('printer:uploadFileData', baseUrl, filename, base64Data),
    selectFile: () => ipcRenderer.invoke('printer:selectFile'),
    webrtcOffer: (printerIp, sdpOffer) => ipcRenderer.invoke('printer:webrtcOffer', printerIp, sdpOffer),
    sendCameraFrame: (jpegDataUrl) => ipcRenderer.invoke('printer:sendCameraFrame', jpegDataUrl),
    setEnabled: (enabled) => ipcRenderer.invoke('printer:setEnabled', enabled),
    resolveUrl: (seedUrl) => ipcRenderer.invoke('printer:resolveUrl', seedUrl)
  },
  // Installer
  installer: {
    build: () => ipcRenderer.invoke('installer:build')
  },
  // Owner-only: cut a versioned release from the UI (Settings → About).
  release: {
    info: () => ipcRenderer.invoke('release:info'),
    cut: (bump, message) => ipcRenderer.invoke('release:cut', bump, message)
  },
  // 3D print history — archive STL+gcode of tracked prints
  printHistory: {
    archive: (opts) => ipcRenderer.invoke('printHistory:archive', opts),
    openArchive: (id) => ipcRenderer.invoke('printHistory:openArchive', id),
  },
  // Slicer (OrcaSlicer CLI)
  slicer: {
    selectModel: () => ipcRenderer.invoke('slicer:selectModel'),
    getProfiles: () => ipcRenderer.invoke('slicer:getProfiles'),
    slice: (options) => ipcRenderer.invoke('slicer:slice', options)
  },
  // KiCad library importer
  kicad: {
    selectZips: () => ipcRenderer.invoke('kicad:selectZips'),
    selectOutputFolder: () => ipcRenderer.invoke('kicad:selectOutputFolder'),
    selectExistingLibrary: () => ipcRenderer.invoke('kicad:selectExistingLibrary'),
    resolveLibrary: (opts) => ipcRenderer.invoke('kicad:resolveLibrary', opts),
    selectStepFile: () => ipcRenderer.invoke('kicad:selectStepFile'),
    getDigikeyDefaults: () => ipcRenderer.invoke('kicad:getDigikeyDefaults'),
    extractZips: (opts) => ipcRenderer.invoke('kicad:extractZips', opts),
    digikeyLookup: (opts) => ipcRenderer.invoke('kicad:digikeyLookup', opts),
    addStepFile: (opts) => ipcRenderer.invoke('kicad:addStepFile', opts),
    writeLibrary: (opts) => ipcRenderer.invoke('kicad:writeLibrary', opts)
  },
  // WiFi Checker (meter scan over WiFi: ping + SSH, temp shutdown)
  wifi: {
    selectExcel: () => ipcRenderer.invoke('wifi:selectExcel'),
    selectFolder: () => ipcRenderer.invoke('wifi:selectFolder'),
    readExcelBuffer: (filePath) => ipcRenderer.invoke('wifi:readExcelBuffer', filePath),
    hasNmap: () => ipcRenderer.invoke('wifi:hasNmap'),
    connectWifi: (opts) => ipcRenderer.invoke('wifi:connectWifi', opts),
    discoverIps: () => ipcRenderer.invoke('wifi:discoverIps'),
    ping: (ip) => ipcRenderer.invoke('wifi:ping', ip),
    ssh: (ip) => ipcRenderer.invoke('wifi:ssh', ip),
    setTemp: (opts) => ipcRenderer.invoke('wifi:setTemp', opts),
    writeFile: (opts) => ipcRenderer.invoke('wifi:writeFile', opts)
  },
  // UART Bridge — Web Serial port-picker relay + FTDI bit-bang
  serial: {
    onPortList: (cb) => ipcRenderer.on('serial:portList', (e, ports) => cb(ports)),
    selectPort: (portId) => ipcRenderer.send('serial:selectPort', portId)
  },
  ftdi: {
    list: () => ipcRenderer.invoke('ftdi:list'),
    open: (index) => ipcRenderer.invoke('ftdi:open', index),
    bitmode: (index, mask, mode) => ipcRenderer.invoke('ftdi:bitmode', index, mask, mode),
    baud: (index, baud) => ipcRenderer.invoke('ftdi:baud', index, baud),
    write: (index, bytes) => ipcRenderer.invoke('ftdi:write', index, bytes),
    close: (index) => ipcRenderer.invoke('ftdi:close', index)
  },
  uartProg: {
    list: () => ipcRenderer.invoke('uartprog:list'),
    save: (name, data) => ipcRenderer.invoke('uartprog:save', { name, data }),
    load: (name) => ipcRenderer.invoke('uartprog:load', name),
    remove: (name) => ipcRenderer.invoke('uartprog:delete', name),
    exportPython: (opts) => ipcRenderer.invoke('uartprog:exportPython', opts),
    importPython: () => ipcRenderer.invoke('uartprog:importPython')
  },
  // Custom title bar — window controls + menu actions (see renderer/titlebar.js)
  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('win:maximizeToggle'),
    close: () => ipcRenderer.invoke('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    onMaximized: (cb) => ipcRenderer.on('win:maximized', (e, v) => cb(v)),
    setGlassMode: (on) => ipcRenderer.invoke('win:setGlassMode', on)
  },
  menu: {
    action: (name) => ipcRenderer.invoke('appmenu:action', name)
  },
  // Desktop mode — the window acts as the Windows desktop (fills the primary monitor behind
  // other windows, Win+D brings it forward). Windows-only; status().supported is false elsewhere.
  desktop: {
    status: () => ipcRenderer.invoke('desktop:status'),
    setEnabled: (on) => ipcRenderer.invoke('desktop:setEnabled', on),
    // true = desktop runs in its own window and the normal app window stays alongside it
    setSeparate: (on) => ipcRenderer.invoke('desktop:setSeparate', on),
    onChanged: (cb) => ipcRenderer.on('desktop:changed', (e, v) => cb(v))
  },
  // App updates — check the canonical repo for newer commits on startup
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    version: () => ipcRenderer.invoke('updates:version'),
    apply: () => ipcRenderer.invoke('updates:apply'),
    pull: () => ipcRenderer.invoke('updates:pull'),
    skip: (sha) => ipcRenderer.invoke('updates:skip', sha),
    openRepo: () => ipcRenderer.invoke('updates:openRepo'),
    download: () => ipcRenderer.invoke('updates:download'),
    runInstaller: (p) => ipcRenderer.invoke('updates:runInstaller', p),
    onProgress: (cb) => ipcRenderer.on('updates:progress', (e, d) => cb(d)),
    restart: () => ipcRenderer.invoke('updates:restart')
  },
  // Contribute — submit local changes to the canonical repo as a GitHub PR
  contribute: {
    getChanges: () => ipcRenderer.invoke('contribute:getChanges'),
    status: () => ipcRenderer.invoke('contribute:status'),
    signInStart: () => ipcRenderer.invoke('contribute:signInStart'),
    signInPoll: (deviceCode) => ipcRenderer.invoke('contribute:signInPoll', deviceCode),
    signOut: () => ipcRenderer.invoke('contribute:signOut'),
    submit: (opts) => ipcRenderer.invoke('contribute:submit', opts),
    submitFeature: (opts) => ipcRenderer.invoke('contribute:submitFeature', opts)
  },
  // Utility store (GitHub-backed)
  store: {
    fetchCatalog: (url) => ipcRenderer.invoke('store:fetchCatalog', url),
    downloadUtility: (entry) => ipcRenderer.invoke('store:downloadUtility', entry),
    removeUtility: (id) => ipcRenderer.invoke('store:removeUtility', id),
    getLocalPath: (id) => ipcRenderer.invoke('store:getLocalPath', id)
  },
  // File viewer
  files: {
    selectFolder: () => ipcRenderer.invoke('files:selectFolder'),
    readdir: (dirPath) => ipcRenderer.invoke('files:readdir', dirPath),
    readText: (filePath) => ipcRenderer.invoke('files:readText', filePath),
    readBinary: (filePath) => ipcRenderer.invoke('files:readBinary', filePath),
    getFileUrl: (filePath) => ipcRenderer.invoke('files:getFileUrl', filePath),
    stat: (filePath) => ipcRenderer.invoke('files:stat', filePath),
    getHome: () => ipcRenderer.invoke('files:getHome'),
    openPath: (filePath) => ipcRenderer.invoke('shell:openPath', filePath),
    exportKicad: (filePath) => ipcRenderer.invoke('files:exportKicad', filePath),
    exportKicadGlb: (filePath) => ipcRenderer.invoke('files:exportKicadGlb', filePath),
    hasKicadCli: () => ipcRenderer.invoke('files:hasKicadCli'),
    rename: (oldPath, newPath) => ipcRenderer.invoke('files:rename', oldPath, newPath),
    deleteFile: (filePath) => ipcRenderer.invoke('files:delete', filePath),
    batchRename: (dirPath, find, replace, options) => ipcRenderer.invoke('files:batchRename', dirPath, find, replace, options),
    writeText: (filePath, content) => ipcRenderer.invoke('files:writeText', filePath, content),
    mkdir: (dirPath) => ipcRenderer.invoke('files:mkdir', dirPath),
    copyFile: (src, dest) => ipcRenderer.invoke('files:copyFile', src, dest),
    moveFile: (src, dest) => ipcRenderer.invoke('files:moveFile', src, dest),
    exists: (filePath) => ipcRenderer.invoke('files:exists', filePath),
    searchContent: (rootDir, query, options) => ipcRenderer.invoke('files:searchContent', rootDir, query, options),
    readHead: (filePath, bytes) => ipcRenderer.invoke('files:readHead', filePath, bytes),
    watch: (dirPath) => ipcRenderer.invoke('files:watch', dirPath),
    unwatch: (dirPath) => ipcRenderer.invoke('files:unwatch', dirPath),
    onFileChange: (callback) => ipcRenderer.on('files:changed', (event, dir) => callback(dir)),
    removeFileChangeListener: () => ipcRenderer.removeAllListeners('files:changed')
  },
  // Email hub (IMAP/SMTP)
  email: {
    listProviders: () => ipcRenderer.invoke('email:listProviders'),
    oauthConfigured: () => ipcRenderer.invoke('email:oauthConfigured'),
    listAccounts: () => ipcRenderer.invoke('email:listAccounts'),
    fetchLogo: (domain) => ipcRenderer.invoke('email:fetchLogo', domain),
    testConnection: (cfg, password) => ipcRenderer.invoke('email:testConnection', cfg, password),
    addAccount: (cfg, password) => ipcRenderer.invoke('email:addAccount', cfg, password),
    addOAuthAccount: (opts) => ipcRenderer.invoke('email:addOAuthAccount', opts),
    updateAccount: (id, updates, password) => ipcRenderer.invoke('email:updateAccount', id, updates, password),
    removeAccount: (id) => ipcRenderer.invoke('email:removeAccount', id),
    listFolders: (accountId) => ipcRenderer.invoke('email:listFolders', accountId),
    listMessages: (accountId, folder, opts) => ipcRenderer.invoke('email:listMessages', accountId, folder, opts),
    listUnified: (opts) => ipcRenderer.invoke('email:listUnified', opts),
    getMessage: (accountId, folder, uid) => ipcRenderer.invoke('email:getMessage', accountId, folder, uid),
    search: (accountId, folder, query) => ipcRenderer.invoke('email:search', accountId, folder, query),
    setFlags: (accountId, folder, uid, flags, add) => ipcRenderer.invoke('email:setFlags', accountId, folder, uid, flags, add),
    move: (accountId, folder, uid, target) => ipcRenderer.invoke('email:move', accountId, folder, uid, target),
    deleteMessage: (accountId, folder, uid) => ipcRenderer.invoke('email:delete', accountId, folder, uid),
    sendMessage: (payload) => ipcRenderer.invoke('email:sendMessage', payload),
    scanInvites: () => ipcRenderer.invoke('email:scanInvites'),
    saveAttachment: (accountId, folder, uid, index, open) => ipcRenderer.invoke('email:saveAttachment', accountId, folder, uid, index, open),
    // IMAP IDLE push: start/stop the new-mail watchers, and subscribe to the near-instant
    // `email:new` events they emit when the server reports new mail in an account's INBOX.
    watch: (enable) => ipcRenderer.invoke('email:watch', enable),
    onNewMail: (cb) => ipcRenderer.on('email:new', (e, info) => cb(info)),
    removeNewMailListener: () => ipcRenderer.removeAllListeners('email:new'),
  },
  // External calendar feeds (ICS): Brightspace, Google, iCloud, Outlook, etc.
  calendar: {
    fetchFeed: (url, source) => ipcRenderer.invoke('calendar:fetchFeed', url, source),
  },
  // Offline spell checker for note fields (see ipc/spell.js + renderer/spellcheck.js).
  spell: {
    check: (text) => ipcRenderer.invoke('spell:check', text),
    suggest: (word) => ipcRenderer.invoke('spell:suggest', word),
    add: (word) => ipcRenderer.invoke('spell:add', word),
  },
  // GitHub account link → commits on owned repos surface on the Timeline.
  github: {
    status: () => ipcRenderer.invoke('github:status'),
    connect: (token) => ipcRenderer.invoke('github:connect', token),
    disconnect: () => ipcRenderer.invoke('github:disconnect'),
    fetchActivity: (days) => ipcRenderer.invoke('github:fetchActivity', days),
  },
  // Claude / Anthropic link — the user's own API key powers AI features.
  // First feature: the Syllabus Importer (syllabus → calendar events).
  claude: {
    status: () => ipcRenderer.invoke('claude:status'),
    connect: (apiKey, model) => ipcRenderer.invoke('claude:connect', apiKey, model),
    setModel: (model) => ipcRenderer.invoke('claude:setModel', model),
    disconnect: () => ipcRenderer.invoke('claude:disconnect'),
    selectSyllabus: () => ipcRenderer.invoke('claude:selectSyllabus'),
    extractSyllabus: (opts) => ipcRenderer.invoke('claude:extractSyllabus', opts),
  },
  // Gradescope link — assignment due dates → calendar
  gradescope: {
    status: () => ipcRenderer.invoke('gradescope:status'),
    connect: (email, password) => ipcRenderer.invoke('gradescope:connect', email, password),
    disconnect: () => ipcRenderer.invoke('gradescope:disconnect'),
    fetchAssignments: () => ipcRenderer.invoke('gradescope:fetchAssignments'),
    fetchAttachments: (courseId, assignmentId) => ipcRenderer.invoke('gradescope:fetchAttachments', courseId, assignmentId),
    submitPdf: (courseId, assignmentId, base64, filename) => ipcRenderer.invoke('gradescope:submitPdf', courseId, assignmentId, base64, filename),
  },
  // Variate link (Purdue StudioKit) — assignment due dates → calendar. SSO login, so
  // connect() opens a sign-in window rather than taking credentials.
  variate: {
    status: () => ipcRenderer.invoke('variate:status'),
    connect: () => ipcRenderer.invoke('variate:connect'),
    disconnect: () => ipcRenderer.invoke('variate:disconnect'),
    fetchAssignments: () => ipcRenderer.invoke('variate:fetchAssignments'),
  },
  // Git integration
  git: {
    // inspection
    status: (dir) => ipcRenderer.invoke('git:status', dir),
    branches: (dir) => ipcRenderer.invoke('git:branches', dir),
    log: (dir, limit) => ipcRenderer.invoke('git:log', dir, limit),
    remotes: (dir) => ipcRenderer.invoke('git:remotes', dir),
    isRepo: (dir) => ipcRenderer.invoke('git:isRepo', dir),
    diff: (path) => ipcRenderer.invoke('git:diff', path),
    diffPath: (dir, relPath, staged) => ipcRenderer.invoke('git:diffPath', dir, relPath, staged),
    // staging
    stage: (path) => ipcRenderer.invoke('git:stage', path),
    unstage: (path) => ipcRenderer.invoke('git:unstage', path),
    stagePaths: (dir, paths) => ipcRenderer.invoke('git:stagePaths', dir, paths),
    unstagePaths: (dir, paths) => ipcRenderer.invoke('git:unstagePaths', dir, paths),
    stageAll: (dir) => ipcRenderer.invoke('git:stageAll', dir),
    unstageAll: (dir) => ipcRenderer.invoke('git:unstageAll', dir),
    discardPaths: (dir, paths) => ipcRenderer.invoke('git:discardPaths', dir, paths),
    discardAll: (dir) => ipcRenderer.invoke('git:discardAll', dir),
    // commit / history
    commit: (dir, msg, opts) => ipcRenderer.invoke('git:commit', dir, msg, opts),
    undoLastCommit: (dir) => ipcRenderer.invoke('git:undoLastCommit', dir),
    // branching
    createBranch: (dir, name, checkout) => ipcRenderer.invoke('git:createBranch', dir, name, checkout),
    checkout: (dir, name) => ipcRenderer.invoke('git:checkout', dir, name),
    deleteBranch: (dir, name, force) => ipcRenderer.invoke('git:deleteBranch', dir, name, force),
    renameBranch: (dir, oldName, newName) => ipcRenderer.invoke('git:renameBranch', dir, oldName, newName),
    merge: (dir, branch) => ipcRenderer.invoke('git:merge', dir, branch),
    // stash
    stash: (dir, msg) => ipcRenderer.invoke('git:stash', dir, msg),
    stashList: (dir) => ipcRenderer.invoke('git:stashList', dir),
    stashApply: (dir, ref, drop) => ipcRenderer.invoke('git:stashApply', dir, ref, drop),
    stashDrop: (dir, ref) => ipcRenderer.invoke('git:stashDrop', dir, ref),
    // network
    fetch: (dir) => ipcRenderer.invoke('git:fetch', dir),
    pull: (dir, opts) => ipcRenderer.invoke('git:pull', dir, opts),
    push: (dir, opts) => ipcRenderer.invoke('git:push', dir, opts),
    sync: (dir) => ipcRenderer.invoke('git:sync', dir),
    // lifecycle
    init: (dir) => ipcRenderer.invoke('git:init', dir),
    clone: (parentDir, url, dirName) => ipcRenderer.invoke('git:clone', parentDir, url, dirName),
    addRemote: (dir, name, url) => ipcRenderer.invoke('git:addRemote', dir, name, url),
    // in-progress ops / conflict resolution
    mergeStatus: (dir) => ipcRenderer.invoke('git:mergeStatus', dir),
    resolvePaths: (dir, paths, side) => ipcRenderer.invoke('git:resolvePaths', dir, paths, side),
    abort: (dir, state) => ipcRenderer.invoke('git:abort', dir, state),
    continueOp: (dir, state) => ipcRenderer.invoke('git:continueOp', dir, state),
    // commit-level operations
    revert: (dir, hash) => ipcRenderer.invoke('git:revert', dir, hash),
    cherryPick: (dir, hash) => ipcRenderer.invoke('git:cherryPick', dir, hash),
    reset: (dir, hash, mode) => ipcRenderer.invoke('git:reset', dir, hash, mode),
    checkoutCommit: (dir, hash) => ipcRenderer.invoke('git:checkoutCommit', dir, hash),
    branchAt: (dir, name, hash) => ipcRenderer.invoke('git:branchAt', dir, name, hash),
    lastCommitMessage: (dir) => ipcRenderer.invoke('git:lastCommitMessage', dir),
    // tags
    tags: (dir) => ipcRenderer.invoke('git:tags', dir),
    tagAt: (dir, name, hash, message) => ipcRenderer.invoke('git:tagAt', dir, name, hash, message),
    deleteTag: (dir, name) => ipcRenderer.invoke('git:deleteTag', dir, name),
    pushTag: (dir, name) => ipcRenderer.invoke('git:pushTag', dir, name),
    // remotes (write)
    removeRemote: (dir, name) => ipcRenderer.invoke('git:removeRemote', dir, name),
    renameRemote: (dir, oldN, newN) => ipcRenderer.invoke('git:renameRemote', dir, oldN, newN),
    setRemoteUrl: (dir, name, url) => ipcRenderer.invoke('git:setRemoteUrl', dir, name, url),
    // folder upload / download
    uploadFolder: (repoDir, srcFolder, opts) => ipcRenderer.invoke('git:uploadFolder', repoDir, srcFolder, opts),
    publishFolder: (srcFolder, remoteUrl, opts) => ipcRenderer.invoke('git:publishFolder', srcFolder, remoteUrl, opts),
    extractFolder: (srcFolder, destParent) => ipcRenderer.invoke('git:extractFolder', srcFolder, destParent),
    sparseDownload: (remoteUrl, subfolder, destParent, opts) => ipcRenderer.invoke('git:sparseDownload', remoteUrl, subfolder, destParent, opts),
    listFolders: (dir) => ipcRenderer.invoke('git:listFolders', dir),
    // raw cli
    raw: (dir, commandLine) => ipcRenderer.invoke('git:raw', dir, commandLine),
  },
  // File Merger — pick PDFs/images (native dialog) and save the assembled PDF.
  // The merge itself runs in the renderer with the bundled pdf-lib global.
  fileMerger: {
    selectFiles: () => ipcRenderer.invoke('fileMerger:selectFiles'),
    decodeTiff: (filePath) => ipcRenderer.invoke('fileMerger:decodeTiff', filePath),
    save: (bytes, defaultName) => ipcRenderer.invoke('fileMerger:save', bytes, defaultName),
  },
  // Video Studio — ffmpeg lives in main (ipc/video-studio.js); the timeline is in the renderer.
  // export(job) streams { pct, label } on onProgress. pathForFile maps a dropped File → path.
  videoStudio: {
    status: (force) => ipcRenderer.invoke('videoStudio:status', force),
    installFfmpeg: () => ipcRenderer.invoke('videoStudio:installFfmpeg'),
    selectVideo: () => ipcRenderer.invoke('videoStudio:selectVideo'),
    chooseDir: (defaultPath) => ipcRenderer.invoke('videoStudio:chooseDir', defaultPath),
    probe: (filePath) => ipcRenderer.invoke('videoStudio:probe', filePath),
    frame: (filePath, t, width, format) => ipcRenderer.invoke('videoStudio:frame', filePath, t, width, format),
    export: (job) => ipcRenderer.invoke('videoStudio:export', job),
    cancel: () => ipcRenderer.invoke('videoStudio:cancel'),
    reveal: (filePath) => ipcRenderer.invoke('videoStudio:reveal', filePath),
    onProgress: (cb) => ipcRenderer.on('videoStudio:progress', (e, d) => cb(d)),
    pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } },
  },
  // Clip Finder — YouTube API, scoring and yt-dlp all live in main (ipc/clip-finder.js); the
  // API key never comes back here (getState only says hasKey + last 4 chars).
  clipFinder: {
    getState: () => ipcRenderer.invoke('clipFinder:getState'),
    setKey: (key) => ipcRenderer.invoke('clipFinder:setKey', key),
    clearKey: () => ipcRenderer.invoke('clipFinder:clearKey'),
    addChannels: (input, tag) => ipcRenderer.invoke('clipFinder:addChannels', input, tag),
    updateChannel: (id, patch) => ipcRenderer.invoke('clipFinder:updateChannel', id, patch),
    removeChannel: (id) => ipcRenderer.invoke('clipFinder:removeChannel', id),
    clearChannels: () => ipcRenderer.invoke('clipFinder:clearChannels'),
    // Watchlist import: readImport(path?) parses a CSV/TSV/TXT (dialog when no path) and returns
    // a summary; commitImport({ tag, bigMode: keep|saturated|skip }) adds the rows (progress on onImportProgress).
    readImport: (filePath) => ipcRenderer.invoke('clipFinder:readImport', filePath),
    importSummary: () => ipcRenderer.invoke('clipFinder:importSummary'),
    cancelImport: () => ipcRenderer.invoke('clipFinder:cancelImport'),
    commitImport: (opts) => ipcRenderer.invoke('clipFinder:commitImport', opts),
    onImportProgress: (cb) => ipcRenderer.on('clipFinder:importProgress', (e, d) => cb(d)),
    // Finish tab — vertical reframe + captions + hook via ipc/clip_finish.py (Python, offline).
    finishStatus: (force) => ipcRenderer.invoke('clipFinder:finishStatus', force),
    setFinishOpts: (patch) => ipcRenderer.invoke('clipFinder:setFinishOpts', patch),
    installFinishDeps: () => ipcRenderer.invoke('clipFinder:installFinishDeps'),
    listDownloads: () => ipcRenderer.invoke('clipFinder:listDownloads'),
    finishClip: (job) => ipcRenderer.invoke('clipFinder:finishClip', job),
    cancelFinish: () => ipcRenderer.invoke('clipFinder:cancelFinish'),
    pickVideo: () => ipcRenderer.invoke('clipFinder:pickVideo'),
    onFinishProgress: (cb) => ipcRenderer.on('clipFinder:finishProgress', (e, d) => cb(d)),
    onInstallProgress: (cb) => ipcRenderer.on('clipFinder:installProgress', (e, d) => cb(d)),
    // YouTube posting (ipc/clip-upload.js): OAuth tokens stay in main; status never includes them.
    ytStatus: () => ipcRenderer.invoke('clipFinder:ytStatus'),
    ytImportClient: () => ipcRenderer.invoke('clipFinder:ytImportClient'),
    ytConnect: () => ipcRenderer.invoke('clipFinder:ytConnect'),
    ytDisconnect: () => ipcRenderer.invoke('clipFinder:ytDisconnect'),
    ytOpenConsole: (which) => ipcRenderer.invoke('clipFinder:ytOpenConsole', which),
    ytSetOpts: (patch) => ipcRenderer.invoke('clipFinder:ytSetOpts', patch),
    ytQueue: (items, mode) => ipcRenderer.invoke('clipFinder:ytQueue', items, mode),
    ytRetry: (qid) => ipcRenderer.invoke('clipFinder:ytRetry', qid),
    ytRemove: (qid) => ipcRenderer.invoke('clipFinder:ytRemove', qid),
    ytOpen: (url) => ipcRenderer.invoke('clipFinder:ytOpen', url),
    onUploadProgress: (cb) => ipcRenderer.on('clipFinder:uploadProgress', (e, d) => cb(d)),
    onUploadsChanged: (cb) => ipcRenderer.on('clipFinder:uploadsChanged', (e, d) => cb(d)),
    // Autopilot (main): keeps the posting schedule full by itself — find → make → queue.
    autopilotStatus: () => ipcRenderer.invoke('clipFinder:autopilotStatus'),
    setAutopilot: (patch) => ipcRenderer.invoke('clipFinder:setAutopilot', patch),
    onAutopilot: (cb) => ipcRenderer.on('clipFinder:autopilot', (e, d) => cb(d)),
    pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ''; } },
    setKeywords: (list) => ipcRenderer.invoke('clipFinder:setKeywords', list),
    setKnobs: (patch) => ipcRenderer.invoke('clipFinder:setKnobs', patch),
    resetKnobs: () => ipcRenderer.invoke('clipFinder:resetKnobs'),
    setSchedule: (s) => ipcRenderer.invoke('clipFinder:setSchedule', s),
    run: () => ipcRenderer.invoke('clipFinder:run'),
    cancel: () => ipcRenderer.invoke('clipFinder:cancel'),
    toolStatus: (force) => ipcRenderer.invoke('clipFinder:toolStatus', force),
    installYtdlp: (mode) => ipcRenderer.invoke('clipFinder:installYtdlp', mode),
    chooseClipDir: () => ipcRenderer.invoke('clipFinder:chooseClipDir'),
    downloadClip: (job) => ipcRenderer.invoke('clipFinder:downloadClip', job),
    openVideo: (id, t) => ipcRenderer.invoke('clipFinder:openVideo', id, t),
    openChannel: (id) => ipcRenderer.invoke('clipFinder:openChannel', id),
    openKeyHelp: () => ipcRenderer.invoke('clipFinder:openKeyHelp'),
    reveal: (p) => ipcRenderer.invoke('clipFinder:reveal', p),
    onProgress: (cb) => ipcRenderer.on('clipFinder:progress', (e, d) => cb(d)),
    onDone: (cb) => ipcRenderer.on('clipFinder:done', (e, d) => cb(d)),
    onClipProgress: (cb) => ipcRenderer.on('clipFinder:clipProgress', (e, d) => cb(d)),
    onOpen: (cb) => ipcRenderer.on('clipFinder:open', (e, d) => cb(d)),
  },
  // Photo Studio (miniPaint in an iframe) — native open/save dialogs only.
  photoStudio: {
    openImage: () => ipcRenderer.invoke('photoStudio:openImage'),
    saveImage: (bytes, defaultName) => ipcRenderer.invoke('photoStudio:saveImage', bytes, defaultName),
  },
  // Handwriter — LaTeX → handwriting pages are drawn in the renderer; main only saves the PDF/PNG.
  handwriter: {
    save: (bytes, defaultName) => ipcRenderer.invoke('handwriter:save', bytes, defaultName),
  },
  // Circuit Lab + Trace Designer — simulation, routing and Gerber writing run in the renderer;
  // main only does the dialogs: save/open one text file, or write a Gerber set into a folder.
  circuitLab: {
    saveText: (text, defaultName) => ipcRenderer.invoke('circuitLab:saveText', text, defaultName),
    openText: (filters) => ipcRenderer.invoke('circuitLab:openText', filters),
    saveFolder: (files, folderName) => ipcRenderer.invoke('circuitLab:saveFolder', files, folderName),
  },
  // Share tab — the transfer runs over Firestore in the renderer (renderer/share.js); main
  // only names this PC and writes received files into Downloads (never overwriting).
  share: {
    deviceName: () => ipcRenderer.invoke('share:deviceName'),
    saveDownload: (bytes, name) => ipcRenderer.invoke('share:saveDownload', bytes, name),
    showInFolder: (filePath) => ipcRenderer.invoke('share:showInFolder', filePath),
  },
  // EngInk live mirror — LAN server the native EngInk (Android) app streams strokes to; the
  // Engineering > EngInk utility reflects them read-only. onMessage delivers both the tablet's
  // notebook/stroke traffic and synthetic server/client status events.
  engink: {
    start: () => ipcRenderer.invoke('engink:start'),
    stop: () => ipcRenderer.invoke('engink:stop'),
    status: () => ipcRenderer.invoke('engink:status'),
    onMessage: (cb) => ipcRenderer.on('engink:message', (e, msg) => cb(msg)),
    onStatus: (cb) => ipcRenderer.on('engink:status', (e, s) => cb(s)),
    removeListeners: () => { ipcRenderer.removeAllListeners('engink:message'); ipcRenderer.removeAllListeners('engink:status'); },
  },
  // Raspberry Pi companion (pi/ build) — LAN discovery, pairing with the Pi's 6-digit code,
  // status/version, self-update, and its 24/7 print-job log. The token never leaves main.
  pi: {
    discover: () => ipcRenderer.invoke('pi:discover'),
    pair: (host, port, code) => ipcRenderer.invoke('pi:pair', host, port, code),
    unpair: () => ipcRenderer.invoke('pi:unpair'),
    status: () => ipcRenderer.invoke('pi:status'),
    update: () => ipcRenderer.invoke('pi:update'),
    setAutoUpdate: (on) => ipcRenderer.invoke('pi:setAutoUpdate', on),
    printerJobs: (since) => ipcRenderer.invoke('pi:printerJobs', since),
  },
  // OS theming — match Windows to the app theme. `apply` = accent mode
  // ({ r, g, b, dark }: accent on title bars/taskbar + dark/light). `applyContrast`
  // = full contrast theme from the whole palette ({ bg, bg2, text, muted, accent,
  // accentText, border, dark }, each an { r,g,b }). Both snapshot the previous
  // Windows state on first use; `restore` puts it all back. Windows-only.
  osTheme: {
    apply: (payload) => ipcRenderer.invoke('osTheme:apply', payload),
    applyContrast: (payload) => ipcRenderer.invoke('osTheme:applyContrast', payload),
    restore: () => ipcRenderer.invoke('osTheme:restore'),
    status: () => ipcRenderer.invoke('osTheme:status'),
    onProgress: (cb) => ipcRenderer.on('osTheme:progress', (e, d) => cb(d)),
  }
};

if (__isAppFrame) contextBridge.exposeInMainWorld('api', __api);
