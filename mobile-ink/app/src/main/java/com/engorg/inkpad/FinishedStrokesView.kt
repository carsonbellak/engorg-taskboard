package com.engorg.inkpad

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.DashPathEffect
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PointF
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.graphics.RenderNode
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.LruCache
import android.view.View
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * Continuous multi-page document (8.5x11 pages stacked vertically with a gap) drawn on a backdrop.
 * Everything renders through one scale+translate transform (zoom + pan). Strokes are stored in
 * PAGE-LOCAL coordinates per page and drawn with plain Canvas paths (no native ink renderer), so
 * what you see while drawing is exactly what persists, glued to its page under pan/zoom.
 */
class FinishedStrokesView(context: Context) : View(context) {

    /** DOTS_HALF = dots at half the spacing (16 page-units); circuit parts still snap to every other dot. */
    enum class PaperStyle { PLAIN, GRID, RULED, DOTS, DOTS_HALF }

    /** One drawable object on a page: freehand ink (shape == null) or a parametric shape. */
    class Rec(
        val paths: List<Path>,      // page-local smoothed paths (one for freehand, several for shapes)
        var points: List<PointF>,   // page-local, for erase / selection / bounds
        val color: Int,
        val widthPx: Float,         // page units
        val highlighter: Boolean,
        val shape: ShapeSpec?,
        val brush: Brush = Brush.PEN, // ink style (freehand only; shapes always draw pen-style)
        val fine: List<Path> = emptyList(), // shape detail drawn thinner than the outline (axis tick marks)
        val hidden: List<Path> = emptyList(), // a 3D solid's back edges, always drawn dashed
        val fills: List<FillPath> = emptyList(), // painted areas under the outline, back to front
    ) {
        /** Page-local bounds of [points] (recs are immutable, so it's worked out once). Lets the
         *  eraser and the renderer skip far-away strokes without walking every point. */
        val bounds: RectF by lazy(LazyThreadSafetyMode.NONE) {
            val r = RectF(Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE)
            for (p in points) { if (p.x < r.left) r.left = p.x; if (p.x > r.right) r.right = p.x; if (p.y < r.top) r.top = p.y; if (p.y > r.bottom) r.bottom = p.y }
            if (r.left > r.right) r.setEmpty()
            r
        }
        /** [bounds] grown by the ink's reach (half the widest brush, the curve's overshoot), for culling. */
        val inkBounds: RectF by lazy(LazyThreadSafetyMode.NONE) {
            RectF(bounds).apply { val pad = widthPx * 1.6f + 4f; inset(-pad, -pad) }
        }
    }

    /** A painted area of a shape (page-local path) and its outline color (0 = none). */
    class FillPath(val path: Path, val color: Int, val edge: Int = 0)

    /**
     * A drawing-analysis result pinned to a page point (page-local): a [CHIP] of text, or a round
     * [BADGE] with a state number. Transient — never saved or exported (see AnalysisPanel).
     */
    class Annot(val page: Int, val x: Float, val y: Float, val text: String, val badge: Boolean, val tone: String)

    /** Analysis results drawn over the pages; set by AnalysisPanel, cleared when it closes. */
    var annotations: List<Annot> = emptyList()
        set(v) { field = v; invalidate() }

    /** [bgFile] is an optional baked background image under the ink (an imported PDF page). */
    class Page(val recs: ArrayList<Rec> = ArrayList(), val bgFile: File? = null) {
        fun isBlank() = recs.isEmpty() && bgFile == null
    }

    /** Actions in the floating menu over a selection (or the lone Paste pill after an empty tap). */
    enum class MenuAction(val label: String) {
        CUT("Cut"), COPY("Copy"), PASTE("Paste"), DUPLICATE("Duplicate"), COLOR("Color"), DELETE("Delete"),
        // Second row, shown when a single table is selected.
        ROW_ADD("+ Row"), ROW_DEL("− Row"), COL_ADD("+ Col"), COL_DEL("− Col"), BORDER("Border"),
        // Second row, shown when a single 3D solid is selected: snap to a standard view, or reshape it.
        VIEW_ISO("Iso"), VIEW_FRONT("Front"), VIEW_TOP("Top"), VIEW_SIDE("Side"), SOLID_EDIT("Edit shape"),
        // Second row, shown when a single graph card is selected.
        GRAPH_EDIT("Edit graph"),
        // Second row, shown when a single closed 2D shape is selected.
        FILL("Fill"),
        // Second row, shown when the selection holds class symbols: enter their values.
        VALUES("Values"),
        // Building a selection across pages (see setMultiSelection).
        SELECT_MORE("Select more"), ALL_ON_PAGE("All on page"), SEL_CLEAR("Clear"),
    }

    companion object {
        const val PAGE_W = 816f   // 8.5in * 96
        const val PAGE_H = 1056f  // 11in  * 96
        const val GAP = 56f       // space between stacked pages (world units)
        const val ADD_TILE_H = 150f

        // Ink layers (see InkLayers): pages with fewer recs than this just draw directly.
        private const val LAYER_MIN_RECS = 120
        private const val FOLD_MAX = 48            // live-drawn new strokes before they're folded into the layer
        private const val IDLE_FOLD_MS = 1200L     // ...or once the pen has rested this long
        private const val SETTLE_MS = 180L         // a zoom has stopped once the scale holds this long
        private const val CHURN_MS = 400L          // edits closer together than this draw directly (see InkLayers)
        private const val MAX_LAYER_SIDE = 4096f   // px; within every GPU's texture limit
        private const val MAX_LAYER_PX = 9_000_000f // ~36 MB a layer: a whole page at fit-width on a big tablet

        /** Catmull-Rom smoothed path through page-local points (for handwriting). */
        fun buildPath(pts: List<PointF>): Path {
            val p = Path()
            if (pts.isEmpty()) return p
            if (pts.size == 1) { p.addCircle(pts[0].x, pts[0].y, 0.6f, Path.Direction.CW); return p }
            if (pts.size == 2) { p.moveTo(pts[0].x, pts[0].y); p.lineTo(pts[1].x, pts[1].y); return p }
            p.moveTo(pts[0].x, pts[0].y)
            for (i in 0 until pts.size - 1) {
                val p0 = pts[if (i == 0) 0 else i - 1]
                val p1 = pts[i]
                val p2 = pts[i + 1]
                val p3 = pts[if (i + 2 < pts.size) i + 2 else pts.size - 1]
                val c1x = p1.x + (p2.x - p0.x) / 6f; val c1y = p1.y + (p2.y - p0.y) / 6f
                val c2x = p2.x - (p3.x - p1.x) / 6f; val c2y = p2.y - (p3.y - p1.y) / 6f
                p.cubicTo(c1x, c1y, c2x, c2y, p2.x, p2.y)
            }
            return p
        }

        /** Dash pattern for a dashed shape, sized (in page units) to the pen width so it reads at any weight. */
        fun dashEffect(widthPx: Float): DashPathEffect {
            val dash = (widthPx * 3f).coerceAtLeast(9f)
            val gap = (widthPx * 2.2f).coerceAtLeast(6f)
            return DashPathEffect(floatArrayOf(dash, gap), 0f)
        }

        /** Straight-segment path (for shapes, so corners stay sharp). */
        fun buildStraightPath(pts: List<PointF>): Path {
            val p = Path()
            if (pts.isEmpty()) return p
            p.moveTo(pts[0].x, pts[0].y)
            for (i in 1 until pts.size) p.lineTo(pts[i].x, pts[i].y)
            return p
        }

        /** Per-brush render width multiplier (baked into the outline geometry). */
        private fun widthScale(brush: Brush): Float = when (brush) {
            Brush.MARKER -> 1.5f
            Brush.PENCIL -> 0.9f
            else -> 1f
        }

        /** Per-brush fill opacity: marker near-solid (overlaps still build up); pen/pencil opaque. */
        private fun inkAlpha(brush: Brush): Int = if (brush == Brush.MARKER) 0xF0 else 0xFF

        // Dense graphite tooth for the pencil: mostly-opaque noise with fine speckle + a few gaps,
        // tinted to the stroke color at draw time. Not bilinear-filtered, so it stays crisp on commit.
        private val pencilGrain: BitmapShader by lazy {
            val s = 72
            val bmp = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888)
            val rnd = java.util.Random(0x9E77)
            val px = IntArray(s * s)
            for (i in px.indices) {
                val n = rnd.nextInt(100)
                val a = if (n < 7) 55 + rnd.nextInt(55) else 150 + rnd.nextInt(106)
                px[i] = Color.argb(a, 255, 255, 255)
            }
            bmp.setPixels(px, 0, s, 0, 0, s, s)
            BitmapShader(bmp, Shader.TileMode.REPEAT, Shader.TileMode.REPEAT)
        }

        // Page backgrounds (imported PDF pages) are big (~7 MB each decoded), so they're decoded on
        // demand off the UI thread into one byte-bounded cache shared by every pane, never all at once.
        private val bgCache = object : LruCache<String, Bitmap>(56 * 1024 * 1024) {
            override fun sizeOf(key: String, value: Bitmap) = value.byteCount
        }
        private val bgLoading = HashSet<String>()
        private val bgExec = Executors.newSingleThreadExecutor { r -> Thread(r, "page-bg").apply { isDaemon = true } }
        private val mainHandler = Handler(Looper.getMainLooper())

        private fun decodeBg(f: File): Bitmap? = runCatching {
            // Backgrounds are opaque, so 565 halves the memory with no visible loss.
            BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 })
        }.getOrNull()

        /** The page's background if decoded; otherwise starts decoding it and calls [ready] once it is. */
        private fun pageBg(page: Page, ready: () -> Unit): Bitmap? {
            val f = page.bgFile ?: return null
            bgCache.get(f.path)?.let { return it }
            if (bgLoading.add(f.path)) bgExec.execute {
                val bmp = decodeBg(f)
                mainHandler.post { bgLoading.remove(f.path); if (bmp != null) { bgCache.put(f.path, bmp); ready() } }
            }
            return null
        }

        /** Blocking variant for exports, which must include the background. */
        private fun pageBgNow(page: Page): Bitmap? {
            val f = page.bgFile ?: return null
            return bgCache.get(f.path) ?: decodeBg(f)?.also { bgCache.put(f.path, it) }
        }

        // Reusable stroker for converting a centerline into a fillable outline (see buildStrokeOutline).
        private val stroker = Paint().apply {
            isAntiAlias = true; style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND
        }

        /** Turn a centerline into a filled outline of the given width. Filling this (one closed path)
         *  avoids the AA seams a hardware-accelerated *stroked* path shows along solid ink. */
        private fun buildStrokeOutline(centerline: Path, width: Float): Path {
            stroker.strokeWidth = width.coerceAtLeast(0.4f)
            val out = Path()
            stroker.getFillPath(centerline, out)
            return out
        }

        /**
         * The ready-to-draw geometry for a stroke. Everything except the highlighter is a FILLED path
         * (fountain = variable-width ribbon; pen/marker/pencil = a constant-width stroke outline), so
         * solid ink never shows the stroked-path AA graininess. Built once and reused every redraw.
         */
        fun buildInkGeometry(pts: List<PointF>, baseW: Float, brush: Brush, highlighter: Boolean): Path = when {
            highlighter -> buildPath(pts)
            brush == Brush.FOUNTAIN -> buildFountainRibbon(pts, baseW)
            else -> buildStrokeOutline(buildPath(pts), baseW * widthScale(brush))
        }

        // Broad-edge "nib" for the fountain pen. A real fountain/italic nib is a flat broad edge held
        // at a fixed angle: the line is thickest when you drag ACROSS the edge and thins to a hairline
        // when you travel ALONG it. That direction-driven width — bold downstrokes, thin upstrokes, the
        // weight sweeping as the stroke curves — is the fountain-pen signature. It's also inherently
        // ball-proof: width comes from *heading*, not *speed*, so the slow touch-down / lift-off points
        // are not fattened, and there are no round end caps to bulge into a bead.
        private const val NIB_ANGLE_DEG = -40f     // edge tilt: "\" downstroke bold, "/" upstroke thin
        private const val NIB_MIN_RATIO = 0.22f    // hairline width as a fraction of the broad width
        private val NIB_EX = cos(Math.toRadians(NIB_ANGLE_DEG.toDouble())).toFloat()
        private val NIB_EY = sin(Math.toRadians(NIB_ANGLE_DEG.toDouble())).toFloat()

        /**
         * Fountain nib: a filled band whose width is set by the stroke's direction against a fixed
         * broad-nib edge (thick across the edge, hairline along it), not by speed. The width sweeps
         * smoothly as the heading changes, tips end in a chisel (a slightly softened flat nib edge),
         * and a lone tap stamps the nib's footprint — so no round end balls, on long or short strokes.
         */
        private fun buildFountainRibbon(pts: List<PointF>, baseW: Float): Path {
            val p = Path()
            val n = pts.size
            if (n == 0) return p
            val half = (baseW / 2f).coerceAtLeast(0.4f)
            if (n == 1) return nibStamp(pts[0].x, pts[0].y, half)
            val cum = FloatArray(n)
            for (i in 1 until n) cum[i] = cum[i - 1] + hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
            val total = cum[n - 1]
            if (total < 1e-3f) return nibStamp(pts[0].x, pts[0].y, half)
            // Per-point half-width from heading vs. the nib edge: |T x e| = |sin(angle)| → 1 across, 0 along.
            val h = FloatArray(n)
            for (i in 0 until n) {
                val a = pts[if (i > 0) i - 1 else i]; val c = pts[if (i < n - 1) i + 1 else i]
                var tx = c.x - a.x; var ty = c.y - a.y
                val len = hypot(tx, ty)
                if (len > 1e-4f) { tx /= len; ty /= len }
                val across = abs(tx * NIB_EY - ty * NIB_EX)          // 1 when crossing the edge, 0 when along it
                h[i] = half * (NIB_MIN_RATIO + (1f - NIB_MIN_RATIO) * across)
            }
            // Smooth the weight so the thick↔thin transition glides as the stroke curves (ink can't jump).
            val sh = FloatArray(n)
            for (i in 0 until n) {
                val lo = (i - 1).coerceAtLeast(0); val hi = (i + 1).coerceAtMost(n - 1)
                sh[i] = (h[lo] + h[i] + h[hi]) / ((hi - lo) + 1)
            }
            // Soften just the last ~½-width at each tip so the flat chisel end isn't a hard block. This
            // NARROWS the tip (never widens) and adds no cap, so it can't bring the end balls back.
            val soft = (baseW * 0.5f).coerceAtMost(total * 0.25f)
            if (soft > 1e-3f) for (i in 0 until n) {
                val edge = minOf(cum[i], total - cum[i])
                if (edge < soft) { val e = edge / soft; sh[i] *= 0.7f + 0.3f * (e * e * (3f - 2f * e)) }
            }
            val nx = FloatArray(n); val ny = FloatArray(n)
            for (i in 0 until n) {
                val a = pts[if (i > 0) i - 1 else i]; val c = pts[if (i < n - 1) i + 1 else i]
                var tx = c.x - a.x; var ty = c.y - a.y
                val len = hypot(tx, ty)
                if (len > 1e-4f) { tx /= len; ty /= len } else { tx = 1f; ty = 0f }
                nx[i] = -ty; ny[i] = tx
            }
            // Perpendicular-offset band with plain flat caps. Because the width already collapses toward
            // the nib direction, a bold stroke's flat cap lands along the nib edge (a true chisel end)
            // and a hairline's cap is vanishingly small — either way, no bead.
            p.moveTo(pts[0].x + nx[0] * sh[0], pts[0].y + ny[0] * sh[0])
            for (i in 1 until n) p.lineTo(pts[i].x + nx[i] * sh[i], pts[i].y + ny[i] * sh[i])
            for (i in n - 1 downTo 0) p.lineTo(pts[i].x - nx[i] * sh[i], pts[i].y - ny[i] * sh[i])
            p.close()
            p.fillType = Path.FillType.WINDING
            return p
        }

        /** A single nib dab (a tap): the broad edge stamped once — thin across, broad along the edge. */
        private fun nibStamp(x: Float, y: Float, half: Float): Path {
            val t = (half * NIB_MIN_RATIO).coerceAtLeast(0.4f)   // half-thickness across the edge
            val nx = -NIB_EY; val ny = NIB_EX
            return Path().apply {
                moveTo(x + NIB_EX * half + nx * t, y + NIB_EY * half + ny * t)
                lineTo(x - NIB_EX * half + nx * t, y - NIB_EY * half + ny * t)
                lineTo(x - NIB_EX * half - nx * t, y - NIB_EY * half - ny * t)
                lineTo(x + NIB_EX * half - nx * t, y + NIB_EY * half - ny * t)
                close()
            }
        }

        /**
         * Draw one freehand stroke in the canvas's current coordinate space (page-local under the
         * finished view's matrix, or raw screen space in the wet overlay), honoring its [brush].
         * [prebuilt] is the geometry when the caller already has it (finished recs); pass null to
         * build it. [paint] is a reusable paint owned by the caller — this mutates it and restores
         * style/shader/colorFilter/alpha afterward.
         */
        fun drawInk(
            canvas: Canvas,
            pts: List<PointF>,
            prebuilt: Path?,
            color: Int,
            width: Float,
            brush: Brush,
            highlighter: Boolean,
            paint: Paint,
        ) {
            if (width <= 0f || (prebuilt == null && pts.isEmpty())) return
            val r = Color.red(color); val g = Color.green(color); val b = Color.blue(color)
            val geom = prebuilt ?: buildInkGeometry(pts, width, brush, highlighter)
            if (highlighter) {
                // Translucent broad marker line — kept as a plain stroke (self-overlap must not darken).
                paint.style = Paint.Style.STROKE
                paint.shader = null; paint.colorFilter = null; paint.alpha = 0xFF
                paint.strokeJoin = Paint.Join.ROUND; paint.strokeCap = Paint.Cap.ROUND
                paint.color = Color.argb(0x66, r, g, b)
                paint.strokeWidth = width
                canvas.drawPath(geom, paint)
                return
            }
            // Everything else is a filled path (ribbon or stroke outline) — no AA seam graininess.
            paint.style = Paint.Style.FILL
            if (brush == Brush.PENCIL) {
                paint.shader = pencilGrain
                paint.isFilterBitmap = false
                paint.colorFilter = PorterDuffColorFilter(Color.rgb(r, g, b), PorterDuff.Mode.SRC_IN)
                paint.alpha = 0xF0
            } else {
                paint.shader = null; paint.colorFilter = null
                paint.color = Color.argb(inkAlpha(brush), r, g, b)
            }
            canvas.drawPath(geom, paint)
            paint.shader = null; paint.colorFilter = null; paint.alpha = 0xFF
            paint.style = Paint.Style.STROKE
        }
    }

    var pages: List<Page> = listOf(Page())
        set(value) { field = value; layers?.clear(); invalidate() }

    var paperStyle = PaperStyle.GRID
        set(v) { field = v; invalidate() }
    var pageColor = Color.WHITE
        set(v) { field = v; layers?.invalidateAll(); invalidate() }   // graph cards draw against it
    var backdrop = Color.rgb(0xE9, 0xEA, 0xEC)
    var accent = Color.rgb(0x81, 0x8C, 0xF8)
    var textColor = Color.rgb(0x3A, 0x41, 0x4E)
    var menuBg = Color.rgb(0xEE, 0xF0, 0xF4)
    var showAddPage = true
    private var addRectScreen: RectF? = null
    fun addPageRectScreen(): RectF? = addRectScreen

    var scale = 1f; private set
    var tx = 0f; private set
    var ty = 0f; private set

    private var selPage = -1
    private var selBox: RectF? = null
    private var vertexHandles: List<PointF>? = null
    private var lasso: List<PointF>? = null
    private var selMenu: List<MenuAction> = emptyList()
    private var tableMenu: List<MenuAction> = emptyList()
    private var orbit = false   // a lone 3D solid is selected: show the orbit knob
    private var ringPage = -1   // the part the value sheet is on (see setRing)
    private val ringBox = RectF()
    private var pasteMenuPage = -1
    private val pasteMenuAt = PointF()
    private var pasteMenu: List<MenuAction> = emptyList()
    private var multiBoxes: List<Pair<Int, RectF>> = emptyList()   // a selection across pages: one page-local box per page
    private var multiMenu: List<MenuAction> = emptyList()
    private val menuHits = ArrayList<Pair<MenuAction, RectF>>()   // screen-space, rebuilt every draw

    private val density = resources.displayMetrics.density
    private fun dpf(v: Float) = v * density

    private val strokePaint = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val fillPaint = Paint().apply { isAntiAlias = true; style = Paint.Style.FILL }
    private val paperPaint = Paint().apply { isAntiAlias = true }
    private val pagePaint = Paint().apply { isAntiAlias = true }
    private val bgPaint = Paint().apply { isFilterBitmap = true }
    private val bgRect = RectF()
    private val shadowPaint = Paint().apply { isAntiAlias = true; color = Color.argb(50, 0, 0, 0) }
    private val borderPaint = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 1f; color = Color.argb(40, 0, 0, 0) }
    private val selPaint = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 2f; pathEffect = DashPathEffect(floatArrayOf(10f, 8f), 0f) }
    private val handleFill = Paint().apply { isAntiAlias = true; style = Paint.Style.FILL; color = Color.WHITE }
    private val handleStroke = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 2f }
    private val lassoPaint = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 2f; pathEffect = DashPathEffect(floatArrayOf(8f, 6f), 0f) }
    private val selFill = Paint().apply { isAntiAlias = true; style = Paint.Style.FILL }
    private val menuPaint = Paint().apply { isAntiAlias = true; style = Paint.Style.FILL }
    private val menuShadow = Paint().apply { isAntiAlias = true; style = Paint.Style.FILL; color = Color.argb(60, 0, 0, 0) }
    private val menuDivider = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 1f }
    private val menuText = Paint().apply { isAntiAlias = true; textAlign = Paint.Align.CENTER; typeface = android.graphics.Typeface.DEFAULT_BOLD }
    private val addTilePaint = Paint().apply { isAntiAlias = true; style = Paint.Style.STROKE; strokeWidth = 3f; pathEffect = DashPathEffect(floatArrayOf(16f, 12f), 0f) }
    private val addTileText = Paint().apply { isAntiAlias = true; textAlign = Paint.Align.CENTER; typeface = android.graphics.Typeface.DEFAULT_BOLD }

    fun setTransform(s: Float, x: Float, y: Float) {
        if (s != scale) lastScaleChange = SystemClock.uptimeMillis()
        scale = s; tx = x; ty = y; invalidate()
    }

    fun pageTop(i: Int) = i * (PAGE_H + GAP)
    fun docHeight(): Float = if (pages.isEmpty()) PAGE_H else pages.size * (PAGE_H + GAP) - GAP
    fun contentHeight(): Float = docHeight() + if (showAddPage) GAP + ADD_TILE_H else 0f

    fun setSelection(page: Int, box: RectF?, handles: List<PointF>?, menu: List<MenuAction>, tableMenu: List<MenuAction> = emptyList(), orbit: Boolean = false) {
        selPage = page; selBox = box; vertexHandles = handles; selMenu = menu; this.tableMenu = tableMenu; this.orbit = orbit
        multiBoxes = emptyList(); multiMenu = emptyList(); invalidate()
    }
    /** A selection across pages: a plain box per page ([boxes] = page to page-local box), and a menu pinned to the pane so it stays in reach while you scroll. */
    fun setMultiSelection(boxes: List<Pair<Int, RectF>>, menu: List<MenuAction>) {
        selPage = -1; selBox = null; vertexHandles = null; selMenu = emptyList(); tableMenu = emptyList(); orbit = false
        multiBoxes = boxes; multiMenu = menu; invalidate()
    }
    fun clearSelection() { selPage = -1; selBox = null; vertexHandles = null; selMenu = emptyList(); tableMenu = emptyList(); orbit = false; multiBoxes = emptyList(); multiMenu = emptyList(); pasteMenuPage = -1; menuHits.clear(); invalidate() }
    fun setLasso(pts: List<PointF>?) { lasso = pts; invalidate() }

    /** Ring the page-local [box] on [page], or nothing when it's null (which part a multi-part value sheet is on). */
    fun setRing(page: Int, box: RectF?) { ringPage = if (box != null) page else -1; box?.let { ringBox.set(it) }; invalidate() }

    /** Show the empty-paper pill ([actions]: Paste, All on page) anchored at page-local ([x],[y]) on [page] (follows pan/zoom). */
    fun showPasteMenu(page: Int, x: Float, y: Float, actions: List<MenuAction>) { pasteMenuPage = page; pasteMenuAt.set(x, y); pasteMenu = actions; invalidate() }
    fun pasteMenuShowing() = pasteMenuPage >= 0
    fun pasteMenuAnchor(): Pair<Int, PointF>? = if (pasteMenuPage >= 0) pasteMenuPage to PointF(pasteMenuAt.x, pasteMenuAt.y) else null

    /** The floating-menu action under a screen point, if any (hit rects are padded for fingers). */
    fun menuActionAt(x: Float, y: Float): MenuAction? = menuHits.firstOrNull { it.second.contains(x, y) }?.first

    /**
     * The selection box as drawn on screen: the strokes' bounds padded a little and grown to a
     * minimum size, so a thin line or a dot still gets a box you can actually land a finger in.
     * PageCanvas hit-tests against this same rect so what you see is what you can grab.
     */
    fun selectionScreenRect(): RectF? {
        val box = selBox ?: return null
        val r = RectF(sx(selPage, box.left), sy(selPage, box.top), sx(selPage, box.right), sy(selPage, box.bottom))
        r.inset(-dpf(6f), -dpf(6f))
        val min = dpf(48f)
        if (r.width() < min) r.inset(-(min - r.width()) / 2f, 0f)
        if (r.height() < min) r.inset(0f, -(min - r.height()) / 2f)
        return r
    }

    /** Where the rotate knob sits on screen (centered under the selection box), or null. */
    fun rotateHandleScreen(): PointF? {
        val r = selectionScreenRect() ?: return null
        return PointF(if (orbit) r.centerX() - dpf(24f) else r.centerX(), r.bottom + dpf(30f))
    }

    /** Where the 3D orbit knob sits (beside the rotate knob), or null when no lone solid is selected. */
    fun orbitHandleScreen(): PointF? {
        if (!orbit) return null
        val r = selectionScreenRect() ?: return null
        return PointF(r.centerX() + dpf(24f), r.bottom + dpf(30f))
    }

    /** Erase whole strokes near the tip. Tables are skipped, so erasing writing inside one never deletes
     *  it (select it and Delete it instead). A graph card's points are only its frame, so rubbing its
     *  edge erases it while writing over the middle of it is left alone. */
    fun eraseNear(page: Int, x: Float, y: Float, radius: Float): Boolean {
        if (page < 0 || page >= pages.size) return false
        val r2 = radius * radius
        val recs = pages[page].recs
        val before = recs.size
        recs.removeAll { rec ->
            val b = rec.bounds
            // The bounds check first: on a dense page it skips nearly every stroke without touching its points.
            x >= b.left - radius && x <= b.right + radius && y >= b.top - radius && y <= b.bottom + radius &&
                rec.shape?.type != ShapeType.TABLE &&
                rec.points.any { val dx = it.x - x; val dy = it.y - y; dx * dx + dy * dy <= r2 }
        }
        val changed = recs.size != before
        if (changed) invalidate()
        return changed
    }

    private fun pageMatrix(i: Int): Matrix = Matrix().apply { setScale(scale, scale); postTranslate(tx, ty); preTranslate(0f, pageTop(i)) }

    /** True while rendering for export (PDF / snapshots): graph cards compute their curves right away. */
    private var syncCards = false

    private fun drawGraphCard(canvas: Canvas, spec: ShapeSpec) {
        val card = spec.graph ?: return
        val a = spec.verts[0]; val b = spec.verts[1]
        val box = RectF(kotlin.math.min(a.x, b.x), kotlin.math.min(a.y, b.y), kotlin.math.max(a.x, b.x), kotlin.math.max(a.y, b.y))
        val lum = (0.299 * Color.red(pageColor) + 0.587 * Color.green(pageColor) + 0.114 * Color.blue(pageColor)) / 255.0
        val save = canvas.save()
        if (spec.rot != 0f) canvas.rotate(spec.rot, spec.pivot.x, spec.pivot.y)
        // The curves arrive later; a cached ink layer holding the card must be re-recorded to show them.
        GraphCardRenderer.draw(canvas, card, box, lum < 0.5, syncCards) { post { layers?.invalidateAll(); invalidate() } }
        canvas.restoreToCount(save)
    }

    /**
     * Draw [recs] from index [from] in page-local space. With [cull] (page-local), freehand strokes
     * entirely outside it are skipped: zoomed in on a packed page, most of the ink is off-screen.
     */
    private fun drawRecs(canvas: Canvas, recs: List<Rec>, from: Int = 0, cull: RectF? = null) {
        for (k in from until recs.size) {
            val rec = recs[k]
            if (cull != null && rec.shape == null && !RectF.intersects(cull, rec.inkBounds)) continue
            if (rec.shape?.type == ShapeType.GRAPH) { drawGraphCard(canvas, rec.shape!!); continue }
            if (rec.shape != null) {
                // Parametric shapes draw as a crisp solid pen line — or a dashed one when flagged.
                strokePaint.style = Paint.Style.STROKE
                strokePaint.shader = null; strokePaint.colorFilter = null; strokePaint.alpha = 0xFF
                strokePaint.color = if (rec.highlighter)
                    Color.argb(0x66, Color.red(rec.color), Color.green(rec.color), Color.blue(rec.color))
                else Color.argb(0xFF, Color.red(rec.color), Color.green(rec.color), Color.blue(rec.color))
                strokePaint.strokeWidth = rec.widthPx
                if (rec.shape.dashed) {
                    // Dash/gap are page-local (so they scale with zoom like the stroke) and grow with the
                    // pen so the pattern reads at any weight. Butt caps keep the gaps clean on thick lines.
                    strokePaint.pathEffect = dashEffect(rec.widthPx)
                    strokePaint.strokeCap = Paint.Cap.BUTT
                } else {
                    strokePaint.pathEffect = null
                    strokePaint.strokeCap = Paint.Cap.ROUND
                }
                val solidDash = strokePaint.pathEffect
                if (rec.hidden.isNotEmpty()) {
                    // Hidden edges first (dashed whatever the outline style, like a drafting hidden line),
                    // so an opaque face fill covers them and a see-through one lets them show.
                    strokePaint.pathEffect = dashEffect(rec.widthPx)
                    strokePaint.strokeCap = Paint.Cap.BUTT
                    for (p in rec.hidden) canvas.drawPath(p, strokePaint)
                    strokePaint.pathEffect = solidDash
                    strokePaint.strokeCap = if (rec.shape.dashed) Paint.Cap.BUTT else Paint.Cap.ROUND
                }
                if (rec.fills.isNotEmpty()) {
                    for (f in rec.fills) {
                        fillPaint.color = f.color; canvas.drawPath(f.path, fillPaint)
                        if (f.edge != 0) {
                            val c = strokePaint.color; val w = strokePaint.strokeWidth; val pe = strokePaint.pathEffect
                            strokePaint.color = f.edge; strokePaint.strokeWidth = (rec.widthPx * 0.7f).coerceAtLeast(0.6f); strokePaint.pathEffect = null
                            canvas.drawPath(f.path, strokePaint)
                            strokePaint.color = c; strokePaint.strokeWidth = w; strokePaint.pathEffect = pe
                        }
                    }
                }
                for (p in rec.paths) canvas.drawPath(p, strokePaint)
                strokePaint.pathEffect = null   // never leak the dash onto the next rec / freehand ink
                if (rec.fine.isNotEmpty()) {
                    // Tick marks: solid and about half the outline weight.
                    strokePaint.strokeWidth = (rec.widthPx * 0.5f).coerceAtLeast(0.6f)
                    strokePaint.strokeCap = Paint.Cap.ROUND
                    for (p in rec.fine) canvas.drawPath(p, strokePaint)
                }
                if (rec.shape.type == ShapeType.SYMBOL) drawSymbolLabel(canvas, rec)
            } else {
                strokePaint.pathEffect = null
                drawInk(canvas, rec.points, rec.paths.firstOrNull(), rec.color, rec.widthPx, rec.brush, rec.highlighter, strokePaint)
            }
        }
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawColor(backdrop)
        val vh = height.toFloat()
        val useLayers = layers?.takeIf { canvas.isHardwareAccelerated }
        useLayers?.beginFrame()
        for (i in pages.indices) {
            val l = tx
            val t = ty + scale * pageTop(i)
            val r = tx + PAGE_W * scale
            val b = t + PAGE_H * scale
            if (b < -4f || t > vh + 4f) continue
            canvas.drawRect(l + 5, t + 7, r + 5, b + 7, shadowPaint)
            pagePaint.color = pageColor
            canvas.drawRect(l, t, r, b, pagePaint)
            pageBg(pages[i]) { invalidate() }?.let { bgRect.set(l, t, r, b); canvas.drawBitmap(it, null, bgRect, bgPaint) }
            val save = canvas.save()
            canvas.clipRect(l, t, r, b)
            drawPaper(canvas, l, t, scale)
            // The part of the page on screen, page-local (what the ink is culled to).
            visRect.set(-tx / scale, -t / scale, (width - tx) / scale, (vh - t) / scale)
            if (!visRect.intersect(0f, 0f, PAGE_W, PAGE_H)) visRect.set(0f, 0f, PAGE_W, PAGE_H)
            val page = pages[i]
            if (useLayers == null || page.recs.size < LAYER_MIN_RECS || !useLayers.draw(canvas, i, page, visRect)) {
                val s2 = canvas.save()
                canvas.concat(pageMatrix(i))
                drawRecs(canvas, page.recs, 0, visRect)
                canvas.restoreToCount(s2)
            }
            if (annotations.isNotEmpty()) { canvas.concat(pageMatrix(i)); drawAnnots(canvas, i) }
            canvas.restoreToCount(save)
            canvas.drawRect(l, t, r, b, borderPaint)
        }
        useLayers?.endFrame()
        drawAddTile(canvas, vh)
        drawOverlay(canvas)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        layers?.clear()   // give the GPU memory back; the layers are rebuilt on the next draw
    }

    private val visRect = RectF()

    /** Ink layers for dense pages (API 29+, where RenderNode is public); older devices draw directly. */
    private val layers: InkLayers? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) InkLayers() else null
    private var lastScaleChange = 0L

    /**
     * A dense page's finished ink, recorded once into a GPU layer. Without it every frame replays every
     * stroke as its own filled path, and a frame is drawn for each pen move (the wet ink is a sibling
     * view, so redrawing it redraws this one too). A packed cheat-sheet page (~8k strokes, ~900k path
     * segments) made writing, panning and every pen-up crawl. With it a frame is one textured quad.
     *
     * - The layer holds an exact list of recs, compared by identity (recs are immutable; edits swap in
     *   new ones). Recs added after it are the "tail", drawn live on top, and folded into the layer
     *   once there are [FOLD_MAX] of them or the pen has rested [IDLE_FOLD_MS]. So a new stroke costs
     *   one stroke, not the page. Any other change (erase, move, undo) re-records the layer.
     * - The layer covers the whole page when it fits in [MAX_LAYER_PX]; zoomed in further it covers
     *   what's on screen plus a margin, and is re-recorded once you pan out of that.
     * - While a pinch is under way the old layer is stretched (soft for a moment) rather than
     *   re-rendered on every frame; it's re-recorded sharp [SETTLE_MS] after the zoom stops.
     */
    @SuppressLint("NewApi")   // only ever constructed on API 29+ (see [layers])
    private inner class InkLayers {
        private inner class Entry {
            val node = RenderNode("ink").apply { setUseCompositingLayer(true, null) }
            var held: Array<Rec> = emptyArray()
            var valid = false
            val region = RectF()   // page-local area the layer covers
            var scale = 0f         // zoom it was recorded at
            var tail = 0
            var tailAt = 0L
            var builtAt = 0L       // when it was last re-recorded
            var frame = 0
        }
        private val entries = java.util.IdentityHashMap<Page, Entry>()
        private var frame = 0

        fun beginFrame() { frame++ }

        /** Drop the layers of pages that scrolled off screen. */
        fun endFrame() {
            val it = entries.values.iterator()
            while (it.hasNext()) { val e = it.next(); if (e.frame != frame) { e.node.discardDisplayList(); it.remove() } }
        }

        fun invalidateAll() { for (e in entries.values) e.valid = false }

        fun clear() { for (e in entries.values) e.node.discardDisplayList(); entries.clear() }

        /** Draw [page]'s ink from its layer (re-recording it if needed). False = draw it directly this frame. */
        fun draw(canvas: Canvas, i: Int, page: Page, vis: RectF): Boolean {
            val e = entries.getOrPut(page) { Entry() }
            e.frame = frame
            val now = SystemClock.uptimeMillis()
            val recs = page.recs
            val tail = if (e.valid) tailOf(e.held, recs) else -1
            val usable = tail >= 0 && e.region.contains(vis)
            if (usable && e.scale == scale) {
                if (tail != e.tail) { e.tail = tail; e.tailAt = now; if (tail > 0) postInvalidateDelayed(IDLE_FOLD_MS + 20) }
                val fold = tail > FOLD_MAX || (tail > 0 && now - e.tailAt >= IDLE_FOLD_MS)
                if (!fold) { composite(canvas, i, e, recs, recs.size - tail, vis); return true }
            } else if (now - lastScaleChange < SETTLE_MS) {
                // Mid-zoom: stretch what we have, or draw directly if it doesn't cover the view; sharpen after.
                postInvalidateDelayed(SETTLE_MS + 20)
                if (!usable) return false
                composite(canvas, i, e, recs, recs.size - tail, vis); return true
            }
            if (tail < 0 && now - e.builtAt < CHURN_MS) {
                // Edits on every frame (erasing, dragging a selection): re-recording the whole layer each
                // time would cost more than drawing directly, so do that and rebuild once they stop.
                postInvalidateDelayed(CHURN_MS + 20)
                return false
            }
            record(e, recs, vis)
            e.builtAt = now
            composite(canvas, i, e, recs, recs.size, vis)
            return true
        }

        /** How many recs were appended after [held], or -1 when [recs] isn't [held] plus additions. */
        private fun tailOf(held: Array<Rec>, recs: List<Rec>): Int {
            if (recs.size < held.size) return -1
            for (k in held.indices) if (recs[k] !== held[k]) return -1
            return recs.size - held.size
        }

        private fun record(e: Entry, recs: List<Rec>, vis: RectF) {
            val region = layerRegion(vis)
            val w = ceil(region.width() * scale).toInt().coerceAtLeast(1)
            val h = ceil(region.height() * scale).toInt().coerceAtLeast(1)
            e.node.setPosition(0, 0, w, h)
            val c = e.node.beginRecording(w, h)
            try {
                c.scale(scale, scale)
                c.translate(-region.left, -region.top)
                drawRecs(c, recs, 0, region)
            } finally { e.node.endRecording() }
            e.held = recs.toTypedArray(); e.region.set(region); e.scale = scale
            e.valid = true; e.tail = 0
        }

        private fun composite(canvas: Canvas, i: Int, e: Entry, recs: List<Rec>, tailFrom: Int, vis: RectF) {
            val ox = tx + scale * e.region.left
            val oy = ty + scale * (pageTop(i) + e.region.top)
            val save = canvas.save()
            if (e.scale == scale) canvas.translate(Math.round(ox).toFloat(), Math.round(oy).toFloat())   // whole pixels: no resampling blur
            else { canvas.translate(ox, oy); val k = scale / e.scale; canvas.scale(k, k) }
            canvas.drawRenderNode(e.node)
            canvas.restoreToCount(save)
            if (tailFrom < recs.size) {
                val s2 = canvas.save()
                canvas.concat(pageMatrix(i))
                drawRecs(canvas, recs, tailFrom, vis)
                canvas.restoreToCount(s2)
            }
        }

        /** The page area to put in a layer: all of it if that fits, else the view plus what margin fits. */
        private fun layerRegion(vis: RectF): RectF {
            val pw = PAGE_W * scale; val ph = PAGE_H * scale
            if (pw <= MAX_LAYER_SIDE && ph <= MAX_LAYER_SIDE && pw * ph <= MAX_LAYER_PX) return RectF(0f, 0f, PAGE_W, PAGE_H)
            val out = RectF()
            var m = 0.5f
            while (true) {
                out.set(vis.left - vis.width() * m, vis.top - vis.height() * m, vis.right + vis.width() * m, vis.bottom + vis.height() * m)
                out.intersect(0f, 0f, PAGE_W, PAGE_H)
                val w = out.width() * scale; val h = out.height() * scale
                if (m == 0f || (w <= MAX_LAYER_SIDE && h <= MAX_LAYER_SIDE && w * h <= MAX_LAYER_PX)) return out
                m = if (m < 0.05f) 0f else m * 0.6f
            }
        }
    }

    // ---------- drawing analysis: value labels + result overlay ----------
    private val labelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 11f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
    private val annotText = Paint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 10f; typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD) }
    private val annotFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
    private val annotRect = RectF()
    private val SUBSCRIPT = Regex("_([A-Za-z0-9]+)")

    /**
     * A symbol's value label ("10 kΩ", "8 MPa") in its own ink color: above a horizontal inline part,
     * right of a vertical one (ink-analysis.js puts its result chips on the opposite side), and under
     * a box symbol. Part of the page, so it prints and exports.
     *
     * Once the analysis has placed it clear of wires and other parts, props `_lx`/`_ly` hold the
     * label's offset from the symbol centre and `_la` its alignment, so it follows the symbol around.
     */
    private fun drawSymbolLabel(canvas: Canvas, rec: Rec) {
        val sp = rec.shape ?: return
        val sym = sp.symbol ?: return
        val props = sp.props ?: return
        val label = props.optString("_label")
        if (label.isEmpty()) return
        labelPaint.color = Color.argb(0xFF, Color.red(rec.color), Color.green(rec.color), Color.blue(rec.color))
        if (props.has("_lx") && props.has("_ly")) {
            val c = symbolCentre(sp, sym)
            if (c != null) {
                drawLabelText(canvas, label, c.x + props.optDouble("_lx", 0.0).toFloat(), c.y + props.optDouble("_ly", 0.0).toFloat(), props.optString("_la"))
                // A named voltage's + and −, either side of the label along the part.
                val mk = props.optString("_mk").split(',').mapNotNull { it.toFloatOrNull() }
                if (mk.size == 4) {
                    labelPaint.textAlign = Paint.Align.CENTER
                    canvas.drawText("+", c.x + mk[0], c.y + mk[1] + 4f, labelPaint)
                    canvas.drawText("−", c.x + mk[2], c.y + mk[3] + 4f, labelPaint)
                }
                return
            }
        }
        if (sym.kind == SymKind.INLINE) {
            val h = sp.handles; if (h.size < 2) return
            val a = h[0]; val b = h[1]
            val len = kotlin.math.hypot(b.x - a.x, b.y - a.y).coerceAtLeast(1e-3f)
            val ux = (b.x - a.x) / len; val uy = (b.y - a.y) / len
            var nx = -uy; var ny = ux
            if (!(ny < -0.3f || (kotlin.math.abs(ny) <= 0.3f && nx > 0f))) { nx = -nx; ny = -ny }
            val kk = kotlin.math.min(sp.symScale, len / sym.w).coerceAtLeast(0.05f)
            val off = sym.h * kk / 2f + 8f
            val cx = (a.x + b.x) / 2f + nx * off; val cy = (a.y + b.y) / 2f + ny * off
            if (kotlin.math.abs(nx) > 0.7f) drawLabelText(canvas, label, cx, cy + 4f, "left")
            else drawLabelText(canvas, label, cx, cy + (if (ny < 0f) 0f else 9f), "center")
        } else {
            var minX = Float.MAX_VALUE; var maxX = -Float.MAX_VALUE; var maxY = -Float.MAX_VALUE
            for (p in rec.points) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y }
            if (minX > maxX) return
            drawLabelText(canvas, label, (minX + maxX) / 2f, maxY + 13f, "center")
        }
    }

    /** [label] at baseline (x,y), aligned "left", "right" or centered, with "i_x" written as a subscript. */
    private fun drawLabelText(canvas: Canvas, label: String, x: Float, y: Float, align: String) {
        val base = labelPaint.textSize
        // Runs of (text, subscript?), splitting "2i_x" into "2i" and a lowered "x".
        val runs = ArrayList<Pair<String, Boolean>>()
        var at = 0
        for (m in SUBSCRIPT.findAll(label)) {
            if (m.range.first > at) runs.add(label.substring(at, m.range.first) to false)
            runs.add(m.groupValues[1] to true)
            at = m.range.last + 1
        }
        if (at < label.length) runs.add(label.substring(at) to false)
        val small = base * 0.74f
        var width = 0f
        for ((t, sub) in runs) { labelPaint.textSize = if (sub) small else base; width += labelPaint.measureText(t) }
        var pen = when (align) { "left" -> x; "right" -> x - width; else -> x - width / 2f }
        labelPaint.textAlign = Paint.Align.LEFT
        for ((t, sub) in runs) {
            labelPaint.textSize = if (sub) small else base
            canvas.drawText(t, pen, if (sub) y + 3f else y, labelPaint)
            pen += labelPaint.measureText(t)
        }
        labelPaint.textSize = base
    }

    /**
     * The reference point label offsets are measured from (matches ink-analysis.js `anchor`): an
     * inline part's terminal midpoint, or a box symbol's box centre turned with the shape about its pivot.
     */
    private fun symbolCentre(sp: ShapeSpec, sym: Sym): PointF? {
        if (sym.kind == SymKind.INLINE) {
            val h = sp.handles; if (h.size < 2) return null
            return PointF((h[0].x + h[1].x) / 2f, (h[0].y + h[1].y) / 2f)
        }
        if (sp.verts.size < 2) return null
        if (sym.kind == SymKind.STRIP) return Symbols.StripFrame(sym, sp.verts[0], sp.verts[1], sp.symScale).let { PointF(it.cx, it.cy) }
        val cx = (sp.verts[0].x + sp.verts[1].x) / 2f; val cy = (sp.verts[0].y + sp.verts[1].y) / 2f
        if (sp.rot == 0f) return PointF(cx, cy)
        val a = Math.toRadians(sp.rot.toDouble()); val c = cos(a).toFloat(); val s = sin(a).toFloat()
        val dx = cx - sp.pivot.x; val dy = cy - sp.pivot.y
        return PointF(sp.pivot.x + dx * c - dy * s, sp.pivot.y + dx * s + dy * c)
    }

    private fun toneColor(tone: String): Int = when (tone) {
        "v" -> Color.rgb(0x25, 0x63, 0xEB)
        "i" -> Color.rgb(0xD9, 0x77, 0x06)
        "meter", "ok" -> Color.rgb(0x05, 0x96, 0x69)
        "hot", "warn" -> Color.rgb(0xDC, 0x26, 0x26)
        "cold" -> Color.rgb(0x02, 0x84, 0xC7)
        else -> Color.rgb(0x7C, 0x3A, 0xED)   // "state"
    }

    private fun drawAnnots(canvas: Canvas, page: Int) {
        for (a in annotations) {
            if (a.page != page) continue
            val c = toneColor(a.tone)
            if (a.badge) {
                annotFill.color = c
                canvas.drawCircle(a.x, a.y, 9f, annotFill)
                annotText.color = Color.WHITE; annotText.textAlign = Paint.Align.CENTER; annotText.textSize = 11f
                canvas.drawText(a.text, a.x, a.y + 4f, annotText)
            } else {
                annotText.textSize = 10f; annotText.textAlign = Paint.Align.CENTER
                val w = annotText.measureText(a.text) + 10f
                annotRect.set(a.x - w / 2f, a.y - 8f, a.x + w / 2f, a.y + 7f)
                annotFill.color = Color.argb(0xEE, Color.red(c), Color.green(c), Color.blue(c))
                canvas.drawRoundRect(annotRect, 5f, 5f, annotFill)
                annotText.color = Color.WHITE
                canvas.drawText(a.text, a.x, a.y + 3.5f, annotText)
            }
        }
    }

    /** Renders one page (page color + background image + paper + strokes) at [s] scale, origin (0,0) — used for PDF export. */
    fun renderPageInto(canvas: Canvas, i: Int, s: Float) {
        pagePaint.color = pageColor
        canvas.drawRect(0f, 0f, PAGE_W * s, PAGE_H * s, pagePaint)
        pageBgNow(pages[i])?.let { bgRect.set(0f, 0f, PAGE_W * s, PAGE_H * s); canvas.drawBitmap(it, null, bgRect, bgPaint) }
        val save = canvas.save()
        canvas.clipRect(0f, 0f, PAGE_W * s, PAGE_H * s)
        drawPaper(canvas, 0f, 0f, s)
        canvas.concat(Matrix().apply { setScale(s, s) })
        syncCards = true
        try { drawRecs(canvas, pages[i].recs) } finally { syncCards = false }
        canvas.restoreToCount(save)
    }

    private fun drawAddTile(canvas: Canvas, vh: Float) {
        if (!showAddPage || pages.isEmpty()) { addRectScreen = null; return }
        val l = tx
        val t = ty + scale * (docHeight() + GAP)
        val r = tx + PAGE_W * scale
        val b = t + ADD_TILE_H * scale
        addRectScreen = RectF(l, t, r, b)
        if (b < -4f || t > vh + 4f) return
        addTilePaint.color = Color.argb(0x66, Color.red(textColor), Color.green(textColor), Color.blue(textColor))
        addTileText.color = Color.argb(0xCC, Color.red(textColor), Color.green(textColor), Color.blue(textColor))
        canvas.drawRoundRect(l, t, r, b, 18f, 18f, addTilePaint)
        addTileText.textSize = (20f * scale).coerceIn(16f, 30f)
        canvas.drawText("+  Add page", (l + r) / 2f, (t + b) / 2f + addTileText.textSize / 3f, addTileText)
    }

    private val paperClip = android.graphics.Rect()

    private fun drawPaper(canvas: Canvas, l: Float, t: Float, s: Float) {
        if (paperStyle == PaperStyle.PLAIN) return
        val sp = 32f
        val lum = 0.299 * Color.red(pageColor) + 0.587 * Color.green(pageColor) + 0.114 * Color.blue(pageColor)
        paperPaint.color = if (lum < 128) Color.argb(46, 255, 255, 255) else Color.argb(30, 30, 50, 90)
        val bottom = t + PAGE_H * s
        val right = l + PAGE_W * s
        when (paperStyle) {
            PaperStyle.GRID -> {
                paperPaint.style = Paint.Style.STROKE; paperPaint.strokeWidth = 1f
                var xw = sp; while (xw < PAGE_W) { val xs = l + xw * s; canvas.drawLine(xs, t, xs, bottom, paperPaint); xw += sp }
                var yw = sp; while (yw < PAGE_H) { val ys = t + yw * s; canvas.drawLine(l, ys, right, ys, paperPaint); yw += sp }
            }
            PaperStyle.RULED -> {
                paperPaint.style = Paint.Style.STROKE; paperPaint.strokeWidth = 1f
                var yw = sp; while (yw < PAGE_H) { val ys = t + yw * s; canvas.drawLine(l, ys, right, ys, paperPaint); yw += sp }
            }
            PaperStyle.DOTS, PaperStyle.DOTS_HALF -> {
                paperPaint.style = Paint.Style.FILL
                val half = paperStyle == PaperStyle.DOTS_HALF
                val dsp = if (half) sp / 2f else sp
                // A single small dot needs far more weight than a continuous grid line to be
                // visible at the same spacing — bump the alpha and scale the radius with zoom.
                // The half grid has 4× the dots, so they're a touch lighter and smaller.
                paperPaint.color = if (half) { if (lum < 128) Color.argb(84, 255, 255, 255) else Color.argb(64, 30, 50, 90) }
                    else { if (lum < 128) Color.argb(96, 255, 255, 255) else Color.argb(74, 30, 50, 90) }
                // Radius tracks the zoom (≈1.35 page-units) so the dots stay proportional as you
                // zoom into a page instead of pinning to a tiny 3.6px cap and looking like specks.
                val r = if (half) (0.95f * s).coerceIn(1.2f, 10f) else (1.35f * s).coerceIn(1.6f, 14f)
                // Only the dots in the clip: zoomed in, the rest of the page's thousands are off screen.
                if (!canvas.getClipBounds(paperClip)) return
                var yw = dsp
                while (yw < PAGE_H) {
                    val ys = t + yw * s
                    if (ys >= paperClip.top - r && ys <= paperClip.bottom + r) {
                        var xw = dsp
                        while (xw < PAGE_W) {
                            val xs = l + xw * s
                            if (xs >= paperClip.left - r && xs <= paperClip.right + r) canvas.drawCircle(xs, ys, r, paperPaint)
                            xw += dsp
                        }
                    }
                    yw += dsp
                }
            }
            else -> {}
        }
    }

    private fun sx(page: Int, x: Float) = tx + scale * x
    private fun sy(page: Int, y: Float) = ty + scale * (pageTop(page) + y)

    private fun drawOverlay(canvas: Canvas) {
        lasso?.let { pts ->
            if (pts.size > 1) {
                lassoPaint.color = accent
                val p = Path(); p.moveTo(pts[0].x, pts[0].y)
                for (k in 1 until pts.size) p.lineTo(pts[k].x, pts[k].y)
                canvas.drawPath(p, lassoPaint)
            }
        }
        if (ringPage >= 0) {
            val pad = dpf(10f); val rr = dpf(10f)
            val r = RectF(sx(ringPage, ringBox.left) - pad, sy(ringPage, ringBox.top) - pad, sx(ringPage, ringBox.right) + pad, sy(ringPage, ringBox.bottom) + pad)
            selFill.color = Color.argb(0x33, Color.red(accent), Color.green(accent), Color.blue(accent))
            handleStroke.color = accent; handleStroke.strokeWidth = dpf(2.5f)
            canvas.drawRoundRect(r, rr, rr, selFill); canvas.drawRoundRect(r, rr, rr, handleStroke)
        }
        menuHits.clear()
        if (pasteMenuPage >= 0) {
            val px = sx(pasteMenuPage, pasteMenuAt.x); val py = sy(pasteMenuPage, pasteMenuAt.y)
            drawMenu(canvas, pasteMenu, px, py - dpf(14f), py + dpf(14f))
        }
        if (multiBoxes.isNotEmpty()) {
            selPaint.color = accent
            selFill.color = Color.argb(0x1A, Color.red(accent), Color.green(accent), Color.blue(accent))
            for ((p, b) in multiBoxes) {
                val r = RectF(sx(p, b.left), sy(p, b.top), sx(p, b.right), sy(p, b.bottom))
                r.inset(-dpf(6f), -dpf(6f))
                canvas.drawRect(r, selFill); canvas.drawRect(r, selPaint)
            }
            drawMenu(canvas, multiMenu, width / 2f, height - dpf(56f), height - dpf(56f))
        }
        val rect = selectionScreenRect() ?: return
        selPaint.color = accent; handleStroke.color = accent
        handleStroke.strokeWidth = dpf(1.5f)
        // Faint tint inside the box so it reads as one grabbable object, not just a dashed outline.
        selFill.color = Color.argb(0x1A, Color.red(accent), Color.green(accent), Color.blue(accent))
        canvas.drawRect(rect, selFill)
        canvas.drawRect(rect, selPaint)
        val hr = dpf(8f)
        for (c in listOf(floatArrayOf(rect.left, rect.top), floatArrayOf(rect.right, rect.top), floatArrayOf(rect.right, rect.bottom), floatArrayOf(rect.left, rect.bottom))) {
            canvas.drawCircle(c[0], c[1], hr, handleFill); canvas.drawCircle(c[0], c[1], hr, handleStroke)
        }
        vertexHandles?.let { hs ->
            for (h in hs) {
                val hx = sx(selPage, h.x); val hy = sy(selPage, h.y)
                canvas.drawCircle(hx, hy, dpf(9f), handleFill); canvas.drawCircle(hx, hy, dpf(9f), handleStroke)
            }
        }
        // Rotate knob: a stalk down from the box to a circle holding a circular-arrow glyph.
        rotateHandleScreen()?.let { k ->
            val kr = dpf(11f)
            canvas.drawLine(k.x, rect.bottom, k.x, k.y - kr, handleStroke)
            canvas.drawCircle(k.x, k.y, kr, handleFill); canvas.drawCircle(k.x, k.y, kr, handleStroke)
            val ar = kr * 0.5f
            canvas.drawArc(k.x - ar, k.y - ar, k.x + ar, k.y + ar, -60f, 280f, false, handleStroke)
            val tipA = Math.toRadians(220.0)
            val tx0 = k.x + ar * cos(tipA).toFloat(); val ty0 = k.y + ar * sin(tipA).toFloat()
            canvas.drawLine(tx0, ty0, tx0 + ar * 0.55f, ty0 - ar * 0.1f, handleStroke)
            canvas.drawLine(tx0, ty0, tx0 + ar * 0.1f, ty0 + ar * 0.55f, handleStroke)
        }
        // Orbit knob (3D rotate): a little globe, an equator and a meridian inside a circle.
        orbitHandleScreen()?.let { k ->
            val kr = dpf(11f)
            canvas.drawLine(k.x, rect.bottom, k.x, k.y - kr, handleStroke)
            canvas.drawCircle(k.x, k.y, kr, handleFill); canvas.drawCircle(k.x, k.y, kr, handleStroke)
            val gr = kr * 0.6f
            canvas.drawCircle(k.x, k.y, gr, handleStroke)
            canvas.drawOval(k.x - gr, k.y - gr * 0.38f, k.x + gr, k.y + gr * 0.38f, handleStroke)
            canvas.drawOval(k.x - gr * 0.38f, k.y - gr, k.x + gr * 0.38f, k.y + gr, handleStroke)
        }
        // Sit the menu clear of the corner handles' touch zones (above the box, or below — past the
        // rotate knob — if there's no room).
        if (selMenu.isNotEmpty()) {
            val main = drawMenu(canvas, selMenu, rect.centerX(), rect.top - dpf(28f), rect.bottom + dpf(52f))
            if (tableMenu.isNotEmpty()) {
                if (main.bottom <= rect.top) drawMenu(canvas, tableMenu, rect.centerX(), main.top - dpf(6f), main.bottom + dpf(6f))
                else drawMenu(canvas, tableMenu, rect.centerX(), -Float.MAX_VALUE, main.bottom + dpf(6f))
            }
        }
    }

    /**
     * A rounded pill of text buttons whose bottom edge sits at [aboveY] (or whose top sits at
     * [belowY] when there's no room above), clamped on-screen so it stays reachable when zoomed in.
     * Records each button's padded hit rect in [menuHits].
     */
    private fun drawMenu(canvas: Canvas, actions: List<MenuAction>, cx: Float, aboveY: Float, belowY: Float): RectF {
        menuText.textSize = dpf(14f)
        val padH = dpf(14f); val h = dpf(40f); val margin = dpf(8f)
        val widths = actions.map { menuText.measureText(it.label) + padH * 2f }
        val total = widths.sum()
        var top = aboveY - h
        if (top < margin) top = belowY
        top = top.coerceIn(margin, (height - h - margin).coerceAtLeast(margin))
        var left = (cx - total / 2f).coerceIn(margin, (width - total - margin).coerceAtLeast(margin))
        val bounds = RectF(left, top, left + total, top + h)
        val rr = h / 2f
        canvas.drawRoundRect(left + dpf(1f), top + dpf(2f), left + total + dpf(1f), top + h + dpf(2f), rr, rr, menuShadow)
        menuPaint.color = menuBg
        canvas.drawRoundRect(left, top, left + total, top + h, rr, rr, menuPaint)
        menuDivider.color = Color.argb(0x30, Color.red(textColor), Color.green(textColor), Color.blue(textColor))
        val baseline = top + h / 2f - (menuText.descent() + menuText.ascent()) / 2f
        for ((i, a) in actions.withIndex()) {
            val w = widths[i]
            if (i > 0) canvas.drawLine(left, top + h * 0.25f, left, top + h * 0.75f, menuDivider)
            menuText.color = if (a == MenuAction.DELETE) Color.rgb(0xE5, 0x3E, 0x3E) else textColor
            canvas.drawText(a.label, left + w / 2f, baseline, menuText)
            menuHits.add(a to RectF(left, top - dpf(4f), left + w, top + h + dpf(4f)))
            left += w
        }
        return bounds
    }
}
