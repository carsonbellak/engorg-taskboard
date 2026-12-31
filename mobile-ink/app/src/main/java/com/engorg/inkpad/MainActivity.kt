package com.engorg.inkpad

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInClient
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.ApiException
import org.json.JSONObject

/**
 * The app is a thin native shell around the existing PWA:
 *
 *  • Everything (notes, calendar, projects, …) is the deployed PWA loaded in this WebView —
 *    no duplicated codebase, always in sync with what's shipped to Firebase Hosting.
 *  • The one thing the native app adds is handwriting: when the PWA navigates to the ink page
 *    we intercept it and open the native [InkActivity] (front-buffered low-latency ink) instead.
 *
 * Note: Google sign-in is blocked by Google inside raw WebViews, so sign in with email/password.
 */
open class MainActivity : ComponentActivity() {

    protected lateinit var web: WebView
    private lateinit var googleClient: GoogleSignInClient
    private lateinit var signInLauncher: ActivityResultLauncher<Intent>
    private lateinit var filePickerLauncher: ActivityResultLauncher<Intent>

    // The page's open <input type=file>. It must always get a reply, even on cancel: until it does,
    // the WebView ignores every later file input.
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null

    // The Food tab's barcode scanner asking for the camera, while Android asks the user.
    private lateinit var cameraLauncher: ActivityResultLauncher<String>
    private var cameraRequest: PermissionRequest? = null

    // Whether the top-level page is the PWA. Links can navigate this WebView to other sites, which
    // must not reach FileSaveBridge. Read off the UI thread, so it's tracked rather than read from web.url.
    @Volatile protected var onPwa = false
        private set

    // Snapshot of the ink-app prefs we last synced with the profile. Stays null until the user has
    // opened Ink at least once (so we never push device defaults before reading the profile); after
    // that, returning from Ink pushes any change back. See onResume.
    private var lastSyncedInkSettings: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Native Google Sign-In: request an ID token for the Firebase "web client", then
        // hand that credential to the WebView's Firebase session. Google blocks its OAuth
        // inside WebViews, so we sign in through the system account picker and bridge it in.
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestIdToken(BuildConfig.WEB_CLIENT_ID)
            .requestEmail()
            .build()
        googleClient = GoogleSignIn.getClient(this, gso)
        signInLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            try {
                val account = GoogleSignIn.getSignedInAccountFromIntent(result.data)
                    .getResult(ApiException::class.java)
                val idToken = account?.idToken
                if (idToken.isNullOrEmpty()) {
                    Toast.makeText(this, "No ID token from Google — check the Web client ID.", Toast.LENGTH_LONG).show()
                } else {
                    // Pass the Google credential into the PWA's Firebase (signInWithCredential).
                    web.evaluateJavascript(
                        "window.__nativeGoogleCredential && window.__nativeGoogleCredential(${JSONObject.quote(idToken)})",
                        null,
                    )
                }
            } catch (e: ApiException) {
                Toast.makeText(this, "Google sign-in failed (code ${e.statusCode}).", Toast.LENGTH_LONG).show()
            }
        }

        filePickerLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            fileChooserCallback?.onReceiveValue(if (result.resultCode == RESULT_OK) pickedUris(result.data) else null)
            fileChooserCallback = null
        }

        cameraLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
            val request = cameraRequest
            cameraRequest = null
            if (ok) request?.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request?.deny()
        }

        // Allow chrome://inspect debugging, and surface web errors on screen (below).
        WebView.setWebContentsDebuggingEnabled(true)

        web = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
            }
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)

            // Exposed to the PWA as window.AndroidAuth so the web Google button can start
            // the native sign-in flow.
            addJavascriptInterface(AuthBridge(), "AndroidAuth")
            // window.AndroidFiles: the PWA's way to save a file to Downloads.
            addJavascriptInterface(FileSaveBridge(applicationContext) { onPwa }, "AndroidFiles")
            // window.AndroidHome: the PWA's Settings button for using this app as the home screen.
            addJavascriptInterface(HomeBridge(this@MainActivity) { onPwa }, "AndroidHome")

            webViewClient = object : WebViewClient() {
                override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                    onPwa = Uri.parse(url).host == Uri.parse(PWA_URL).host
                }

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val u = request.url
                    val last = u.lastPathSegment ?: ""
                    // The PWA's "Ink" tab navigates to /ink.html — hand that off to native ink.
                    if (last == "ink.html" || u.path?.trimEnd('/')?.endsWith("/ink") == true) {
                        // Snapshot the PWA's live theme colors + connected email accounts so the
                        // native ink UI matches and can "email me" the notebook PDF.
                        view.evaluateJavascript(THEME_JS) { theme ->
                            AppTheme.saveFromJson(this@MainActivity, theme)
                            view.evaluateJavascript(ACCOUNTS_JS) { accounts ->
                                EmailPrefs.saveAccounts(this@MainActivity, accounts)
                                // Adopt the ink-app preferences saved on the user's profile (pen,
                                // default email, new-notebook defaults) so they're the same on
                                // every Android device. If this device changed them more recently
                                // (e.g. the app was killed in Ink before onResume could push), keep
                                // the local prefs and push them up instead of pulling the stale copy.
                                // The signed-in account, so Ink can mirror to the PC over the internet.
                                view.evaluateJavascript(AUTH_JS) { auth -> CloudAuth.saveFromJs(this@MainActivity, auth) }
                                view.evaluateJavascript(INK_SETTINGS_JS) { settings ->
                                    val applied = InkSettings.applyJson(this@MainActivity, settings)
                                    val cur = InkSettings.toJson(this@MainActivity)
                                    lastSyncedInkSettings = cur
                                    if (!applied) pushInkSettings(cur)
                                    startActivity(Intent(this@MainActivity, LibraryActivity::class.java))
                                }
                            }
                        }
                        return true
                    }
                    // A Claude artifact link tapped in the PWA (Share tab, notes…) would otherwise
                    // load in this WebView, with no way to save it.
                    if (onPwa && request.isForMainFrame && Workbooks.isArtifactLink(u)) {
                        offerArtifact(u)
                        return true
                    }
                    return false // let the WebView load everything else (the PWA)
                }

                override fun onPageFinished(view: WebView, url: String) {
                    // Install an on-screen catcher so any JS error / rejection is visible
                    // (a blank screen otherwise hides the real cause).
                    view.evaluateJavascript(ERR_JS, null)
                    if (onPwa) onPwaLoaded()
                }

                // By default a dead renderer takes the whole app down, open notebook included.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    recreate()
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                    Log.e("EngOrgWeb", "${m.messageLevel()} ${m.message()} @${m.sourceId()}:${m.lineNumber()}")
                    return true
                }

                // Camera only (never the microphone), and only for the PWA itself.
                override fun onPermissionRequest(request: PermissionRequest) {
                    val camera = PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources
                    if (!onPwa || !camera || request.origin.scheme != "https" || request.origin.host != Uri.parse(PWA_URL).host) {
                        request.deny()
                    } else if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        cameraRequest?.deny()
                        cameraRequest = request
                        cameraLauncher.launch(Manifest.permission.CAMERA)
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (cameraRequest === request) cameraRequest = null
                }

                // A WebView opens no picker by itself: <input type=file> does nothing without this.
                override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
                    fileChooserCallback?.onReceiveValue(null)
                    fileChooserCallback = cb
                    // Any type: the PWA's accept lists are bare extensions (.gcode), not MIME types.
                    val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
                    }
                    return try {
                        filePickerLauncher.launch(pick)
                        true
                    } catch (e: ActivityNotFoundException) {
                        fileChooserCallback = null // false tells the WebView to cancel it itself
                        Toast.makeText(this@MainActivity, "No file picker found on this device.", Toast.LENGTH_LONG).show()
                        false
                    }
                }
            }
        }

        setContentView(web)
        web.loadUrl(PWA_URL)

        // Check for a newer sideloaded build (throttled) once startup has settled.
        web.postDelayed({ InkUpdater.checkInBackground(this) }, 3000)

        // Back navigates the PWA's own history before leaving the app.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else { isEnabled = false; onBackPressedDispatcher.onBackPressed() }
            }
        })
    }

    /** The PWA finished loading in this WebView. */
    protected open fun onPwaLoaded() {}

    /** Ask what to do with a Claude artifact link: save it as an EngInk workbook, or just view it. */
    private fun offerArtifact(url: Uri) {
        android.app.AlertDialog.Builder(this)
            .setTitle("Claude artifact")
            .setMessage("Save this to EngInk to study offline, or open it in your browser?")
            .setPositiveButton("Import to EngInk") { _, _ ->
                startActivity(Intent(this, WorkbookShareActivity::class.java)
                    .setAction(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url.toString()))
            }
            .setNegativeButton("Open in browser") { _, _ ->
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                } catch (e: ActivityNotFoundException) {
                    Toast.makeText(this, "No browser found on this device.", Toast.LENGTH_LONG).show()
                }
            }
            .show()
    }

    /** The picker's result: several files arrive in clipData, a single one usually in data. */
    private fun pickedUris(result: Intent?): Array<Uri>? {
        val clip = result?.clipData
        val uris = if (clip != null) (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } else listOfNotNull(result?.data)
        return uris.takeIf { it.isNotEmpty() }?.toTypedArray()
    }

    /** Bridge exposed to the PWA (window.AndroidAuth) to trigger native Google sign-in. */
    inner class AuthBridge {
        @JavascriptInterface
        fun signInWithGoogle() {
            runOnUiThread {
                // Sign out first so the account picker always appears (pick/switch account).
                googleClient.signOut().addOnCompleteListener {
                    signInLauncher.launch(googleClient.signInIntent)
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        // Returning from the native Ink/Library screens: if a synced pref changed there, push it
        // back to the profile through the PWA. Guarded on lastSyncedInkSettings so we never write
        // before we've read the profile at least once (avoids clobbering it with device defaults).
        val last = lastSyncedInkSettings ?: return
        if (!::web.isInitialized) return
        val cur = InkSettings.toJson(this)
        if (cur != last) {
            lastSyncedInkSettings = cur
            pushInkSettings(cur)
        }
    }

    private fun pushInkSettings(json: String) {
        web.evaluateJavascript("window.__saveInkSettings && window.__saveInkSettings(${JSONObject.quote(json)})", null)
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }

    companion object {
        internal const val PWA_URL = "https://assistant-taskboard.web.app"

        // Resolves the PWA's live theme CSS variables to concrete rgb() colors.
        internal const val THEME_JS = """
(function(){
  function resolve(v){try{var e=document.createElement('span');e.style.color='var('+v+')';e.style.display='none';(document.body||document.documentElement).appendChild(e);var c=getComputedStyle(e).color;e.remove();return c;}catch(_){return '';}}
  return JSON.stringify({
    accent:resolve('--accent'), bg:resolve('--bg'), surface:resolve('--bg-card'),
    elevated:resolve('--bg-elevated'), text:resolve('--text'),
    dark:document.body.classList.contains('theme-dark')
  });
})()
"""

        // Reads the ink-app preferences the PWA holds for this user (from users/{uid}/data/
        // inkSettings, exposed synchronously via window.__readInkSettings). Empty object before the
        // profile listener has populated it, or if the bridge isn't present.
        private const val INK_SETTINGS_JS =
            "(function(){try{return (window.__readInkSettings&&window.__readInkSettings())||'{}';}catch(_){return '{}';}})()"

        // Reads the signed-in account(s) from the PWA's Firebase session so the ink app can offer
        // "email this notebook to me" with the right address + profile picture.
        private const val ACCOUNTS_JS = """
(function(){
  try{
    var u = firebase.auth().currentUser;
    if(u && u.email) return JSON.stringify([{email:u.email, name:(u.displayName||''), photo:(u.photoURL||'')}]);
  }catch(_){}
  return "[]";
})()
"""

        // The Firebase account the PWA is signed in to (uid + refresh token + project), so the native
        // mirror can write to Firestore directly. "null" when signed out.
        private const val AUTH_JS = """
(function(){
  try{
    var u = firebase.auth().currentUser; var o = firebase.app().options;
    if(u && u.refreshToken) return JSON.stringify({uid:u.uid, rt:u.refreshToken, key:o.apiKey, pid:o.projectId});
  }catch(_){}
  return "null";
})()
"""

        // Shows a dismissable red banner with any JS error / unhandled rejection /
        // console.error, so a blank screen reveals its cause instead of staying white.
        private const val ERR_JS = """
(function(){
  if(window.__eg)return; window.__eg=1;
  function show(t,m){try{var b=document.getElementById('__egerr');
    if(!b){b=document.createElement('div');b.id='__egerr';
      b.style.cssText='position:fixed;left:0;right:0;top:0;z-index:2147483647;background:rgba(176,0,32,.97);color:#fff;font:11px/1.4 monospace;padding:8px;white-space:pre-wrap;max-height:60%;overflow:auto';
      (document.body||document.documentElement).appendChild(b);b.onclick=function(){b.remove();};}
    b.textContent+=('['+t+'] '+m+'\n');}catch(e){}}
  window.addEventListener('error',function(e){show('ERR',(e.message||'')+' @'+(e.filename||'')+':'+(e.lineno||''));},true);
  window.addEventListener('unhandledrejection',function(e){var r=e.reason;show('REJECT',(r&&(r.stack||r.message))||String(r));});
  var ce=console.error;console.error=function(){try{show('console.error',Array.prototype.map.call(arguments,function(a){return (a&&a.stack)||String(a);}).join(' '));}catch(_){}ce.apply(console,arguments);};
}());
"""
    }
}
