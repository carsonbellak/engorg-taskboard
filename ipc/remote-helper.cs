// EngOrg Helper: a small Windows service so Remote Desktop also works on the lock screen and on administrator prompts.
// Windows keeps those on a desktop of their own ("Winlogon") that only the system itself can see and type on.
//
// Put in place by ipc/remote-helper-install.ps1 (one Yes at the PC itself), which compiles this file with the compiler that is part of
// Windows, into "C:\Program Files\EngOrg Helper", where only administrators can change it. So: C# 5, .NET Framework 4.7+, no packages.
//
//   EngOrgHelper.exe service          started by Windows; keeps one "agent" running on the screen somebody sits at
//   EngOrgHelper.exe agent <pid>      the part that works: listens on a local pipe, takes the picture, presses the keys
//   EngOrgHelper.exe setup <sid> <key|name>...   during the install: makes this PC's key, writes down who may come in
//   EngOrgHelper.exe test <pipe>      for tests/remote-helper.test.js: never as the system, and it presses no keys
//
// WHO MAY COME IN. EngOrg on this PC only passes bytes along (pipe <-> WebRTC). The PC that controls this one proves itself to this
// program directly, with a key only it has; everything after that is encrypted between those two. So a program running here can't use
// the helper to click Yes on an administrator prompt, and can't read the PIN. The PIN is never stored. Nothing listens on the network.
//
// Packets: [4 bytes length, little endian][1 byte kind][body]. The other half is ipc/remote-helper.js; change both together (VER).
//   h  helper: "VER|public key|ok or other"           i  viewer: its key (65) + one-time key (65)
//   r  helper: one-time key (65) + signature (64)     g  viewer: signature (64)          x  helper: why not
//   s  sealed: iv (16) + AES-256-CBC + HMAC-SHA256 (32) over counter + iv + ciphertext. Inside, one letter and then:
//      to here: I lines of input · A "got the picture"     from here: D desktop name|width|height · J a picture (JPEG) · B 1/0 picture is black
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;

static class Conf {
  public const string VER = "1";
  public const string PIPE = "EngOrgHelper";
  public static readonly string Exe = Process.GetCurrentProcess().MainModule.FileName;
  public static readonly string Dir = Path.GetDirectoryName(Exe);
  public static string F(string n) { return Path.Combine(Dir, n); }
  static readonly object gate = new object();
  public static void Log(string s) {
    lock (gate) {
      try {
        string f = F("log.txt");
        if (File.Exists(f) && new FileInfo(f).Length > 200000) { File.Copy(f, F("log.old.txt"), true); File.Delete(f); }
        File.AppendAllText(f, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + s + "\r\n");
      } catch (Exception) { }
    }
  }
}

static class Program {
  static int Main(string[] a) {
    string what = a.Length > 0 ? a[0] : "";
    bool system = WindowsIdentity.GetCurrent().IsSystem;
    try {
      if (what == "service") { ServiceBase.Run(new Svc()); return 0; }
      if (what == "setup") { Keys.Setup(a); return 0; }
      if (what == "agent" && system) { new Agent(Conf.PIPE, false).Run(int.Parse(a[1])); return 0; }
      if (what == "test" && !system) { new Agent(a[1], true).Run(0); return 0; }
    } catch (Exception e) { Conf.Log(what + ": " + e); Console.Error.WriteLine(e.Message); return 1; }
    return 2;
  }
}

// ---- the service: one agent on the screen somebody sits at ------------------------------------------
class Svc : ServiceBase {
  volatile bool stop; Thread t; IntPtr child = IntPtr.Zero; uint where = 0xFFFFFFFF;
  public Svc() { ServiceName = "EngOrgHelper"; }
  protected override void OnStart(string[] args) { t = new Thread(Loop); t.IsBackground = true; t.Start(); Conf.Log("service started"); }
  protected override void OnStop() { stop = true; if (t != null) t.Join(5000); Kill(); Conf.Log("service stopped"); }
  void Loop() {
    int fails = 0; DateTime began = DateTime.MinValue;
    while (!stop) {
      try {
        uint now = Win.WTSGetActiveConsoleSessionId();
        bool dead = child == IntPtr.Zero || Win.WaitForSingleObject(child, 0) == 0;
        if (child != IntPtr.Zero && (dead || now != where)) { if (dead) { Conf.Log("agent ended"); fails = (DateTime.Now - began).TotalSeconds < 30 ? fails + 1 : 0; } Kill(); dead = true; }
        if (dead && now != 0xFFFFFFFF && now != 0) {
          for (int i = 0; i < Math.Min(fails, 6) * 10 && !stop; i++) Thread.Sleep(1000);      // it keeps failing: no hurry
          if (!stop) { child = Win.StartIn(now, "\"" + Conf.Exe + "\" agent " + Process.GetCurrentProcess().Id); where = now; began = DateTime.Now; Conf.Log("agent started in session " + now); }
        }
      } catch (Exception e) { fails++; Conf.Log("service: " + e.Message); for (int i = 0; i < 10 && !stop; i++) Thread.Sleep(1000); }
      for (int i = 0; i < 4 && !stop; i++) Thread.Sleep(250);
    }
  }
  void Kill() { if (child == IntPtr.Zero) return; Win.TerminateProcess(child, 0); Win.WaitForSingleObject(child, 3000); Win.CloseHandle(child); child = IntPtr.Zero; }
}

// ---- keys --------------------------------------------------------------------------------------------
static class Keys {
  public static ECDsa Own; public static byte[] OwnPub; public static Dictionary<string, string> Allowed = new Dictionary<string, string>(); public static string User;
  public static byte[] Pub(ECParameters p) { var b = new byte[65]; b[0] = 4; Buffer.BlockCopy(p.Q.X, 0, b, 1, 32); Buffer.BlockCopy(p.Q.Y, 0, b, 33, 32); return b; }
  public static ECParameters Params(byte[] b, int at) {
    if (b.Length < at + 65 || b[at] != 4) throw new Exception("not a key");
    var p = new ECParameters(); p.Curve = ECCurve.NamedCurves.nistP256; p.Q.X = new byte[32]; p.Q.Y = new byte[32];
    Buffer.BlockCopy(b, at + 1, p.Q.X, 0, 32); Buffer.BlockCopy(b, at + 33, p.Q.Y, 0, 32); return p;
  }
  /** setup SID base64(public key)|base64(name) ... */
  public static void Setup(string[] a) {
    new SecurityIdentifier(a[1]);
    var allow = new StringBuilder(); var names = new List<string>();
    for (int i = 2; i < a.Length; i++) {
      var p = a[i].Split('|'); byte[] k = Convert.FromBase64String(p[0]); if (k.Length != 65) throw new Exception("That is not a key.");
      using (ECDsa.Create(Params(k, 0))) { }                                       // throws when the point isn't on the curve
      allow.Append(Convert.ToBase64String(k)).Append('|').Append(p[1]).Append("\r\n"); names.Add(Convert.ToBase64String(k));
    }
    if (names.Count == 0) throw new Exception("No PC to let in.");
    string f = Conf.F("key.txt");
    if (!File.Exists(f)) {
      // Only the system and administrators may read it, from the first moment on.
      var s = new FileSecurity(); s.SetAccessRuleProtection(true, false);
      s.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null), FileSystemRights.FullControl, AccessControlType.Allow));
      s.AddAccessRule(new FileSystemAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null), FileSystemRights.FullControl, AccessControlType.Allow));
      var me = WindowsIdentity.GetCurrent(); if (!new WindowsPrincipal(me).IsInRole(WindowsBuiltInRole.Administrator)) s.AddAccessRule(new FileSystemAccessRule(me.User, FileSystemRights.FullControl, AccessControlType.Allow));      // a test
      using (var e = ECDsa.Create(ECCurve.NamedCurves.nistP256)) {
        var p = e.ExportParameters(true); byte[] b = Encoding.ASCII.GetBytes(Convert.ToBase64String(p.D) + "|" + Convert.ToBase64String(Pub(p)));
        using (var o = new FileStream(f, FileMode.CreateNew, FileSystemRights.Write, FileShare.None, 4096, FileOptions.None, s)) o.Write(b, 0, b.Length);
      }
    }
    File.WriteAllText(Conf.F("allowed.txt"), allow.ToString()); File.WriteAllText(Conf.F("user.txt"), a[1]);
    string pub = File.ReadAllText(f).Split('|')[1];
    File.WriteAllText(Conf.F("helper.json"), "{\"ver\":" + Conf.VER + ",\"pub\":\"" + pub + "\",\"allowed\":[\"" + string.Join("\",\"", names.ToArray()) + "\"]}");      // no secrets: EngOrg reads this
  }
  public static void Load() {
    var p = File.ReadAllText(Conf.F("key.txt")).Split('|'); OwnPub = Convert.FromBase64String(p[1]);
    var q = Params(OwnPub, 0); q.D = Convert.FromBase64String(p[0]); Own = ECDsa.Create(q);
    foreach (var l in File.ReadAllLines(Conf.F("allowed.txt"))) { var k = l.Split('|'); if (k.Length == 2) Allowed[k[0]] = Encoding.UTF8.GetString(Convert.FromBase64String(k[1])); }
    User = File.ReadAllText(Conf.F("user.txt")).Trim();
  }
}

/** One connection's encryption. Each direction has its own keys and counter, so nothing can be repeated, left out or turned around. */
class Seal {
  byte[] encIn, macIn, encOut, macOut; ulong nIn, nOut;
  public Seal(ECDiffieHellmanCng mine, byte[] theirs, byte[] transcript) {
    using (var t = new ECDiffieHellmanCng()) {
      t.ImportParameters(Keys.Params(theirs, 0));
      var k = new byte[5][];
      for (byte i = 1; i <= 4; i++) k[i] = mine.DeriveKeyFromHash(t.PublicKey, HashAlgorithmName.SHA256, null, Bytes.Join(Encoding.ASCII.GetBytes("engorg-helper-1"), transcript, new byte[] { i }));
      encIn = k[1]; macIn = k[2]; encOut = k[3]; macOut = k[4];
    }
  }
  static byte[] Mac(byte[] key, ulong n, byte[] b, int at, int len) {
    var c = new byte[8]; for (int i = 0; i < 8; i++) c[i] = (byte)(n >> (56 - 8 * i));
    using (var h = new HMACSHA256(key)) { h.TransformBlock(c, 0, 8, null, 0); h.TransformFinalBlock(b, at, len); return h.Hash; }
  }
  public byte[] Close(byte[] plain) {
    using (var a = new AesCng()) {
      a.Key = encOut; a.GenerateIV(); byte[] ct; using (var e = a.CreateEncryptor()) ct = e.TransformFinalBlock(plain, 0, plain.Length);
      byte[] b = Bytes.Join(a.IV, ct); return Bytes.Join(b, Mac(macOut, nOut++, b, 0, b.Length));
    }
  }
  public byte[] Open(byte[] b, int at) {
    int len = b.Length - at - 32; if (len < 32) throw new Exception("too short");
    byte[] m = Mac(macIn, nIn, b, at, len); int d = 0; for (int i = 0; i < 32; i++) d |= m[i] ^ b[at + len + i];
    if (d != 0) throw new Exception("a packet was changed on the way"); nIn++;
    using (var a = new AesCng()) { var iv = new byte[16]; Buffer.BlockCopy(b, at, iv, 0, 16); a.Key = encIn; a.IV = iv; using (var e = a.CreateDecryptor()) return e.TransformFinalBlock(b, at + 16, len - 16); }
  }
}
static class Bytes {
  public static byte[] Join(params byte[][] l) { int n = 0; foreach (var x in l) n += x.Length; var o = new byte[n]; n = 0; foreach (var x in l) { Buffer.BlockCopy(x, 0, o, n, x.Length); n += x.Length; } return o; }
  public static byte[] Part(byte[] b, int at, int n) { var o = new byte[n]; Buffer.BlockCopy(b, at, o, 0, n); return o; }
}

// ---- the part that works -------------------------------------------------------------------------------
class Agent {
  readonly string name; readonly bool test;
  public Agent(string pipe, bool t) { name = pipe; test = t; }
  public void Run(int parent) {
    Win.DpiAware(); Keys.Load();
    if (parent > 0) { var p = Process.GetProcessById(parent); var w = new Thread(() => { p.WaitForExit(); Environment.Exit(0); }); w.IsBackground = true; w.Start(); }
    int bad = 0;
    while (true) {
      try {
        using (var s = Open()) { bad = 0; s.WaitForConnection(); try { new Visit(s, test).Run(); } catch (EndOfStreamException) { } catch (IOException) { } catch (Exception e) { Conf.Log("visit: " + e.Message); } }
      } catch (Exception e) { if (bad++ % 30 == 0) Conf.Log("pipe: " + e.Message); Thread.Sleep(2000); }
    }
  }
  NamedPipeServerStream Open() {
    var a = new PipeSecurity(); Action<IdentityReference, PipeAccessRights, AccessControlType> add = (w, r, t) => a.AddAccessRule(new PipeAccessRule(w, r, t));
    add(new SecurityIdentifier(WellKnownSidType.NetworkSid, null), PipeAccessRights.FullControl, AccessControlType.Deny);      // this PC only
    add(WindowsIdentity.GetCurrent().User, PipeAccessRights.FullControl, AccessControlType.Allow);
    add(new SecurityIdentifier(Keys.User), PipeAccessRights.ReadWrite, AccessControlType.Allow);
    return new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 65536, 65536, a);
  }
}

class Visit {
  readonly NamedPipeServerStream pipe; readonly bool test; readonly object wr = new object(); Seal seal; volatile bool over; volatile int waiting; string who = "";
  readonly HashSet<string> held = new HashSet<string>();
  public Visit(NamedPipeServerStream p, bool t) { pipe = p; test = t; }

  byte[] Read() {
    var h = new byte[4]; Fill(h); int n = BitConverter.ToInt32(h, 0); if (n < 1 || n > 262144) throw new Exception("a packet of " + n + " bytes");
    var b = new byte[n]; Fill(b); return b;
  }
  void Fill(byte[] b) { int at = 0; while (at < b.Length) { int n = pipe.Read(b, at, b.Length - at); if (n == 0) throw new EndOfStreamException(); at += n; } }
  void Write(char kind, byte[] body) { var b = Bytes.Join(BitConverter.GetBytes(body.Length + 1), new byte[] { (byte)kind }, body); lock (wr) { pipe.Write(b, 0, b.Length); pipe.Flush(); } }
  void Tell(char what, byte[] body) { lock (wr) Write('s', seal.Close(Bytes.Join(new byte[] { (byte)what }, body))); }
  void Refuse(string why) { Conf.Log("refused: " + why); Write('x', Encoding.ASCII.GetBytes(why)); pipe.WaitForPipeDrain(); }

  public void Run() {
    // Somebody else may sit at the screen (fast user switching): their screen isn't this user's business.
    uint theirs; bool mine = Win.GetNamedPipeClientSessionId(pipe.SafePipeHandle.DangerousGetHandle(), out theirs) && theirs == (uint)Process.GetCurrentProcess().SessionId;
    Write('h', Encoding.ASCII.GetBytes(Conf.VER + "|" + Convert.ToBase64String(Keys.OwnPub) + "|" + (mine ? "ok" : "other")));
    if (!mine) { pipe.WaitForPipeDrain(); return; }
    var late = new Timer(_ => { if (seal == null) try { pipe.Disconnect(); } catch (Exception) { } }, null, 20000, Timeout.Infinite);
    try { if (!Greet()) return; } finally { late.Dispose(); }
    Conf.Log("connected: " + who);
    var eyes = new Thread(Look); eyes.IsBackground = true; eyes.Start();
    try {
      var hands = new Hands(test);
      try { while (true) { var b = Read(); if (b[0] != 's') throw new Exception("unexpected packet"); var m = seal.Open(b, 1); if (m.Length == 0) continue; if (m[0] == 'A') { if (waiting > 0) waiting--; } else if (m[0] == 'I') hands.Do(Encoding.ASCII.GetString(m, 1, m.Length - 1), held); } }
      finally { foreach (var k in held) hands.Press(k); held.Clear(); }
    } finally { over = true; eyes.Join(3000); Conf.Log("ended: " + who); }
  }

  bool Greet() {
    var b = Read(); if (b[0] != 'i' || b.Length != 131) { Refuse("version"); return false; }
    byte[] key = Bytes.Part(b, 1, 65), once = Bytes.Part(b, 66, 65);
    if (!Keys.Allowed.TryGetValue(Convert.ToBase64String(key), out who)) { Refuse("unknown"); return false; }
    using (var mine = new ECDiffieHellmanCng(ECCurve.NamedCurves.nistP256)) {
      byte[] pub = Keys.Pub(mine.ExportParameters(false)), t; using (var h = SHA256.Create()) t = h.ComputeHash(Bytes.Join(key, once, Keys.OwnPub, pub));
      Write('r', Bytes.Join(pub, Keys.Own.SignData(Bytes.Join(Encoding.ASCII.GetBytes("engorg-helper-1H"), t), HashAlgorithmName.SHA256)));
      b = Read(); bool ok = b[0] == 'g' && b.Length == 65;
      if (ok) using (var v = ECDsa.Create(Keys.Params(key, 0))) ok = v.VerifyData(Bytes.Join(Encoding.ASCII.GetBytes("engorg-helper-1L"), t), Bytes.Part(b, 1, 64), HashAlgorithmName.SHA256);
      if (!ok) { Refuse("signature"); return false; }
      seal = new Seal(mine, once, t); return true;
    }
  }

  /** Says which desktop is in front, and sends its picture while it's one EngOrg can't see. */
  void Look() {
    var d = new Desk(test); string was = null; ulong last = 0; bool black = false, lit = false;
    try {
      while (!over) {
        string now = d.Follow();
        if (now == "") { Thread.Sleep(200); continue; }
        if (now != was) {
          int w = Win.GetSystemMetrics(0), h = Win.GetSystemMetrics(1);
          was = now; last = 0; waiting = 0; Tell('D', Encoding.UTF8.GetBytes(now + "|" + w + "|" + h)); Conf.Log("in front: " + now + " " + w + "x" + h);
        }
        if (now != "Default") {
          if (!lit) { lit = true; Win.SetThreadExecutionState(0x80000003); if (!test) Hands.Nudge(); }      // the screen is often off by now
          if (waiting < 2) {
            ulong sum; bool dark; byte[] jpg = Shot(last, out sum, out dark);
            if (jpg != null) { last = sum; if (dark != black) { black = dark; Tell('B', new byte[] { (byte)(dark ? '1' : '0') }); Conf.Log(dark ? "the picture is black" : "the picture is back"); } waiting++; Tell('J', jpg); }
          }
        } else if (lit) { lit = false; Win.SetThreadExecutionState(0x80000000); }
        Thread.Sleep(now == "Default" ? 300 : 150);
      }
    } catch (Exception e) { if (!over) { Conf.Log("picture: " + e.Message); try { pipe.Disconnect(); } catch (Exception) { } } }
    finally { Win.SetThreadExecutionState(0x80000000); d.Done(); }
  }

  static readonly ImageCodecInfo JPG = Array.Find(ImageCodecInfo.GetImageEncoders(), c => c.MimeType == "image/jpeg");
  /** The main screen as a JPEG of at most 1920 wide, or null when nothing changed since [last]. */
  static byte[] Shot(ulong last, out ulong sum, out bool dark) {
    int w = Win.GetSystemMetrics(0), h = Win.GetSystemMetrics(1); double k = Math.Min(1, 1920.0 / w); int W = Math.Max(1, (int)(w * k)), H = Math.Max(1, (int)(h * k)); bool ok;
    using (var bmp = new Bitmap(W, H, PixelFormat.Format32bppRgb)) {
      using (var g = Graphics.FromImage(bmp)) {
        IntPtr to = g.GetHdc(), from = Win.GetDC(IntPtr.Zero);
        try { Win.SetStretchBltMode(to, 4); ok = k < 1 ? Win.StretchBlt(to, 0, 0, W, H, from, 0, 0, w, h, 0x40CC0020) : Win.BitBlt(to, 0, 0, W, H, from, 0, 0, 0x40CC0020); }
        finally { Win.ReleaseDC(IntPtr.Zero, from); g.ReleaseHdc(to); }
      }
      var d = bmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb); var px = new int[W]; sum = 14695981039346656037UL; int bright = 0;
      try { for (int y = 0; y < H; y++) { Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), px, 0, W); for (int x = 0; x < W; x++) { int c = px[x] & 0xFFFFFF; sum = (sum ^ (uint)c) * 1099511628211UL; if ((c & 0xF0F0F0) != 0) bright++; } } }
      finally { bmp.UnlockBits(d); }
      dark = !ok || bright < 40; if (sum == 0) sum = 1;
      if (sum == last) return null;
      using (var m = new MemoryStream()) { var q = new EncoderParameters(1); q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 72L); bmp.Save(m, JPG, q); return m.ToArray(); }
    }
  }
}

/** Puts the calling thread on the desktop that is in front right now. Every thread has its own. */
class Desk {
  IntPtr at = IntPtr.Zero; string name = ""; readonly bool test;
  public Desk(bool t) { test = t; }
  public string Follow() {
    if (test) { try { return File.ReadAllText(Conf.F("desk.txt")).Trim(); } catch (Exception) { return "Default"; } }
    IntPtr h = Win.OpenInputDesktop(0, false, 0x10000000); if (h == IntPtr.Zero) return "";                   // in between two desktops
    var n = new StringBuilder(200); int r; string now = Win.GetUserObjectInformation(h, 2, n, 400, out r) ? n.ToString() : "";
    if (now == name && at != IntPtr.Zero) { Win.CloseDesktop(h); return name; }
    if (!Win.SetThreadDesktop(h)) { Win.CloseDesktop(h); return ""; }
    if (at != IntPtr.Zero) Win.CloseDesktop(at); at = h; name = now; return now;
  }
  public void Done() { if (at != IntPtr.Zero) Win.CloseDesktop(at); at = IntPtr.Zero; }
}

/** Mouse and keys. Lines: p x y (main screen, 0..65535) · m x y (all screens) · b flags · w flags amount · k scan flags · u letter */
class Hands {
  readonly Desk desk; readonly bool test;
  public Hands(bool t) { test = t; desk = new Desk(t); }
  public void Do(string lines, HashSet<string> held) {
    desk.Follow();
    foreach (string l in lines.Split('\n')) {
      if (l.Length == 0) continue; if (l == "r") { foreach (var k in held) Press(k); held.Clear(); continue; }
      var a = l.Split(' ');
      // What is down now and how to let go of it, in case the connection ends in between.
      if (a[0] == "k" && a.Length == 3) { uint f = uint.Parse(a[2]); string up = "k " + a[1] + " " + (f | 2); if ((f & 2) == 0) held.Add(up); else held.Remove(up); }
      if (a[0] == "b" && a.Length == 2) { uint f = uint.Parse(a[1]); if (f == 2 || f == 8 || f == 0x20) held.Add("b " + f * 2); else held.Remove("b " + f); }
      Press(l);
    }
  }
  public void Press(string l) {
    if (test) { File.AppendAllText(Conf.F("input.txt"), l + "\n"); return; }
    try {
      var a = l.Split(' ');
      if (a[0] == "p") Mouse(int.Parse(a[1]), int.Parse(a[2]), 0, 0x8001);
      else if (a[0] == "m") Mouse(int.Parse(a[1]), int.Parse(a[2]), 0, 0xC001);
      else if (a[0] == "b") Mouse(0, 0, 0, uint.Parse(a[1]));
      else if (a[0] == "w") Mouse(0, 0, unchecked((uint)int.Parse(a[2])), uint.Parse(a[1]));
      else if (a[0] == "k") Key(ushort.Parse(a[1]), uint.Parse(a[2]));
      else if (a[0] == "u") { Key(ushort.Parse(a[1]), 4); Key(ushort.Parse(a[1]), 6); }
    } catch (FormatException) { } catch (OverflowException) { } catch (IndexOutOfRangeException) { }
  }
  public static void Nudge() { Mouse(1, 0, 0, 1); Mouse(-1, 0, 0, 1); }
  static void Mouse(int x, int y, uint data, uint flags) { var i = new Win.INPUT[1]; i[0].type = 0; i[0].u.mi.dx = x; i[0].u.mi.dy = y; i[0].u.mi.data = data; i[0].u.mi.flags = flags; Win.SendInput(1, i, Marshal.SizeOf(typeof(Win.INPUT))); }
  static void Key(ushort scan, uint flags) { var i = new Win.INPUT[1]; i[0].type = 1; i[0].u.ki.scan = scan; i[0].u.ki.flags = flags; Win.SendInput(1, i, Marshal.SizeOf(typeof(Win.INPUT))); }
}

// ---- Windows ---------------------------------------------------------------------------------------------
static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] public struct U { [FieldOffset(0)] public MI mi; [FieldOffset(0)] public KI ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public U u; }
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint n, INPUT[] p, int size);
  [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr OpenInputDesktop(uint f, bool i, uint access);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetThreadDesktop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int l, out int r);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr w);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr w, IntPtr d);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("gdi32.dll")] public static extern bool BitBlt(IntPtr a, int x, int y, int w, int h, IntPtr b, int X, int Y, uint op);
  [DllImport("gdi32.dll")] public static extern bool StretchBlt(IntPtr a, int x, int y, int w, int h, IntPtr b, int X, int Y, int W, int H, uint op);
  [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr d, int m);
  [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);
  [DllImport("kernel32.dll")] public static extern uint WTSGetActiveConsoleSessionId();
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetNamedPipeClientSessionId(IntPtr p, out uint id);
  [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll")] public static extern bool TerminateProcess(IntPtr h, uint code);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool DuplicateTokenEx(IntPtr t, uint access, IntPtr attr, int level, int type, out IntPtr n);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(IntPtr t, int c, ref uint v, int len);
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string r1, desktop, title; public int x, y, xs, ys, xc, yc, fill, flags; public short show, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr process, thread; public int pid, tid; }
  [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr t, string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string dir, ref SI si, out PI pi);

  public static void DpiAware() { try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch (EntryPointNotFoundException) { } SetProcessDPIAware(); }
  static void Must(bool ok, string what) { if (!ok) throw new Exception(what + " failed (" + Marshal.GetLastWin32Error() + ")"); }
  /** Starts a program as the system, on the screen of session [id]. Only the service can do this. */
  public static IntPtr StartIn(uint id, string cmd) {
    IntPtr own, t = IntPtr.Zero; Must(OpenProcessToken(GetCurrentProcess(), 0x000F01FF, out own), "OpenProcessToken");
    try {
      Must(DuplicateTokenEx(own, 0x02000000, IntPtr.Zero, 2, 1, out t), "DuplicateTokenEx"); Must(SetTokenInformation(t, 12, ref id, 4), "SetTokenInformation");
      var si = new SI(); si.cb = Marshal.SizeOf(typeof(SI)); si.desktop = "winsta0\\default"; PI pi;
      Must(CreateProcessAsUser(t, Conf.Exe, new StringBuilder(cmd), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, Conf.Dir, ref si, out pi), "CreateProcessAsUser");
      CloseHandle(pi.thread); return pi.process;
    } finally { CloseHandle(own); if (t != IntPtr.Zero) CloseHandle(t); }
  }
}
