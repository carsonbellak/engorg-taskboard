// Sends what you changed on this PC to your other PC (Remote Desktop), restarts EngOrg there and waits until it works. One step:
//   node send-to-desktop.js               send                (or double-click send-to-desktop.bat)
//   node send-to-desktop.js --numbers     get the other PC's numbers instead
//   --replace  also replace files that were changed on the other PC itself      --to <name>  when more than one PC is added
// EngOrg on this PC does the work (it has the sign-in); it's started when it isn't open. Nothing goes online: it's PC to PC.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { DATA_DIR } = require('./config'), arg = process.argv.slice(2), CTL = path.join(DATA_DIR, 'remote_ctl.json'), OUT = path.join(DATA_DIR, 'remote_ctl_out.json');
const wait = (ms) => new Promise(r => setTimeout(r, ms)), read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
(async () => {
  const id = Math.random().toString(36).slice(2), ask = () => fs.writeFileSync(CTL, JSON.stringify({ id, at: Date.now(), action: arg.includes('--numbers') ? 'numbers' : 'send', replace: arg.includes('--replace'), to: arg.includes('--to') ? arg[arg.indexOf('--to') + 1] : '' }));
  const began = Date.now(); let last = '', opened = false, heard = 0; ask();
  while (Date.now() - began < 15 * 60000) {
    const r = read(OUT);
    if (r && r.id === id) {
      heard = Date.now(); if (r.text !== last) { last = r.text; if (!/^Sending \d+ of/.test(last)) console.log(last); }
      if (r.conflict) { console.log('Changed there, not here:\n  ' + r.conflict.join('\n  ') + '\nNothing was sent. Look at them first, or add --replace to replace them (the old ones are kept there).'); process.exitCode = 2; return; }
      if (r.done) { if (r.ok && r.files && r.files.length) console.log('  ' + r.files.join('\n  ')); process.exitCode = r.ok ? 0 : 1; return; }
    }
    if (!heard && !opened && Date.now() - began > 6000) { opened = true; console.log('Opening EngOrg…'); spawn('wscript.exe', [path.join(__dirname, 'launch.vbs')], { detached: true, stdio: 'ignore' }).unref(); }
    if (!heard && Date.now() - began > 90000) { try { fs.unlinkSync(CTL); } catch (_) {} console.log('EngOrg on this PC didn’t answer. Close it completely, open it again and try once more.'); process.exitCode = 1; return; }
    if (!heard && opened && !fs.existsSync(CTL)) await wait(500);
    await wait(400);
  }
  console.log('It took too long.'); process.exitCode = 1;
})();
