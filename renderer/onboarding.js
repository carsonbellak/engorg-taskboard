// Onboarding & What's-New orchestration.
//
// Two surfaces, both driven by the shared appTour engine (tour.js):
//   • First-run tour  — a spotlight walkthrough of the main UI, shown once per
//     device (gated by localStorage 'engorg_onboarded').
//   • What's New       — a slideshow of curated highlights for a version, shown
//     automatically after the app updates to a version with notes
//     (localStorage 'engorg_whatsnew_seen'), and on demand from the updater's
//     "View changes" button or Settings → About.
//
// Curated notes live in WHATS_NEW keyed by version. When the updater offers a
// version with no curated entry, showChanges() falls back to the commit list.

const onboarding = (() => {
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
  const SEEN_KEY = 'engorg_whatsnew_seen';
  const DONE_KEY = 'engorg_onboarded';

  // ---- Curated release highlights (newest entries win in replay) -------------
  const WHATS_NEW = {
    '1.6.31': {
      title: "What's new",
      intro: 'Use your other PC from this one.',
      slides: [
        { emoji: '🖥️', title: 'Remote Desktop', body: 'See and control your other PC from Utilities → Remote Desktop. Pair the two once with a code, and the connection is encrypted between them.' },
        { emoji: '📤', title: 'Send your version', body: 'Changed EngOrg on one PC? Send the changes to the other one. If something doesn’t start there, the old version is put back by itself.' },
      ],
    },
    '1.6.30': {
      title: "What's new",
      intro: 'A required clean-up update.',
      slides: [
        { emoji: '🧹', title: 'Lighter app', body: 'An experimental tool was removed from EngOrg, and its leftover program files are cleaned up the next time the app starts. Your tasks, projects and settings stay as they are.' },
      ],
    },
    '1.6.29': {
      title: "What's new",
      intro: 'Food knows a lot more dishes, and can read a photo of your plate.',
      slides: [
        { emoji: '🍛', title: '1,800 more dishes', body: 'Butter chicken, tikka masala, biryani, dal, garlic naan, pho, sushi rolls, shawarma, birria and many more. Dishes worked out from a recipe say so. The search no longer offers unrelated foods.' },
        { emoji: '📸', title: 'Scan my plate', body: 'Take a photo on your phone and the AI on this PC names the foods and guesses the amounts. Check them, then log it all with one tap. EngOrg has to be open on this PC.' },
        { emoji: '💳', title: 'For better guesses', body: 'Add a photo from the side, lay a bank-size card face down by the plate, and write what it is.' },
      ],
    },
    '1.6.28': {
      title: "What's new",
      intro: 'Food now plans with you, and looks better on the phone and here.',
      slides: [
        { emoji: '🎯', title: 'A weight plan that learns', body: 'Food → Plan: pick a goal weight and a pace and see the date you\'d reach it. After two weeks of food and weigh-ins it works out what you really burn, and corrects your goal every week.' },
        { emoji: '🍔', title: 'What should I eat?', body: 'Real orders at 48 restaurants that fit the calories and protein you have left. One tap logs them. Star the places you go to keep them on top.' },
        { emoji: '🎙️', title: 'Say what you ate', body: 'Type or dictate “a Big Mac and medium fries from McDonald\'s” and it finds the foods for you to check.' },
        { emoji: '🎉', title: 'Big meals, swaps and patterns', body: 'Save up calories for a big day, see lighter picks at places you already go, and find out what makes you eat more or less.' },
        { emoji: '⌚', title: 'Apple Health', body: 'A small iPhone shortcut sends your steps, workouts and weight. The guide is in the web app under Food → Plan → Apple Health.' },
      ],
    },
    '1.6.27': {
      title: "What's new",
      intro: 'Food can do a lot more, on your phone and here.',
      slides: [
        { emoji: '📈', title: 'Progress and nutrition', body: 'Graphs for calories, macros, exercise and weight, your streak, and a goal for every nutrient. Tap or click a nutrient to see which foods it came from.' },
        { emoji: '🏃', title: 'Exercise', body: 'Log a run, a workout or the calories from your watch. They are added to what you can eat that day, or not, if you turn that off.' },
        { emoji: '🍲', title: 'Recipes', body: 'Paste a link or a recipe’s text and EngOrg finds the ingredients and works out the calories per portion. Links pasted on the phone need EngOrg open on this PC.' },
        { emoji: '⏰', title: 'Reminders and fasting', body: 'Get a nudge when a meal isn’t logged yet, and time a fast. You can also tick several foods and add them at once.' },
      ],
    },
    '1.6.26': {
      title: "What's new",
      intro: 'A food log, and a new utility for your PC.',
      slides: [
        { emoji: '🍎', title: 'Food', body: 'Count calories and protein from restaurant menus, everyday foods and barcodes. Log on your phone, and it’s here a moment later.' },
        { emoji: '📅', title: 'More room on the desktop', body: 'Plan a week by dragging meals between days, build recipes, sort a menu by protein, and see calories and weight over a year.' },
        { emoji: '🧹', title: 'PC Optimizer', body: 'Find it in Utilities. It maps what fills your drive, lists your games by size, finds duplicate files and shows what grew since the last scan. Files you remove go to the Recycle Bin.' },
        { emoji: '⚡', title: 'Clean up and speed up', body: 'Clear caches and old temporary files, choose which apps start with Windows, switch power plans and see which apps use the most memory.' },
      ],
    },
    '1.6.24': {
      title: "What's new",
      intro: 'EngInk circuits now take transistors.',
      slides: [
        { emoji: '🔌', title: 'MOSFETs in EngInk', body: 'NMOS and PMOS are in the Circuits symbol menu on the tablet. Tap one to set Vt, k and λ. Analyze solves them with the square law and lists each transistor’s region (cutoff, triode or saturation), vGS, vDS, iD, gm and ro, with an iD chip beside it on the page. AC small-signal results include them too.' },
      ],
    },
    '1.6.21': {
      title: "What's new",
      intro: 'Video Studio and Photo Studio. Engineering Utilities is now just Utilities.',
      slides: [
        { emoji: '🎬', title: 'Video Studio', body: 'Open or drop a video to split it at the playhead or in half, trim the start and end, or untick a part and join the rest. You can also save just the audio. Fast cuts are lossless and finish in seconds. Precise mode re-encodes so cuts land on the exact frame. Uses ffmpeg, which it can install for you.' },
        { emoji: '🎨', title: 'Photo Studio', body: 'A Photoshop-style editor built on the open-source miniPaint, and it works offline. It has layers, selections, brushes, a clone tool, crop, resize and rotate, adjustments and effects, plus text and shapes. Save as PNG, JPEG, WebP or a layered project. In Video Studio, Frame → Photo Studio opens the current frame here.' },
      ],
    },
    '1.6.13': {
      title: "What's new",
      intro: 'Move ink between EngInk notebooks.',
      slides: [
        { emoji: '📑', title: 'Select across pages', body: 'In EngInk, lasso something and tap Select more, then scroll and lasso on any other page, or tap All on page. Zoomed out, one lasso can also take in several pages. Tap empty paper with the lasso to start from a whole page.' },
        { emoji: '📋', title: 'Cut, copy and paste between notebooks', body: 'Open the right notebook, tap empty paper with the lasso and choose Paste. Ink from several pages goes onto blank pages in the same order, never on top of what is already there, and new pages are added if needed. Cut ink is kept even if you close the app first.' },
      ],
    },
    '1.6.12': {
      title: "What's new",
      intro: 'EngInk AC sources, written the textbook way.',
      slides: [
        { emoji: '〰️', title: 'AC sources the way the textbook writes them', body: 'Tap an AC source in EngInk and choose cos or sin, then enter ω with the new π key: 2π, 120π, π/4. It reads 10cos(2πt + 30°) on the page, and sines and cosines solve together on one reference.' },
        { emoji: '📌', title: 'Add sites to your tablet home screen', body: 'With EngOrg as your home screen, Add to Home screen in Chrome now works. Your shortcuts sit at the top of the app list, with Chrome right after them. Long-press a shortcut to remove it.' },
        { emoji: '⚙️', title: 'Home screen moved to Settings', body: 'Use as home screen now lives in the app’s Settings, under About, instead of the EngInk library.' },
      ],
    },
    '1.6.11': {
      title: "What's new",
      intro: 'Make the tablet app your home screen.',
      slides: [
        { emoji: '🏠', title: 'Your calendar, right on the home screen', body: 'In Settings, under About, choose Use as home screen, then pick EngOrg. The Home button now lands on your calendar, and the tab on the right edge opens all your other apps.' },
      ],
    },
    '1.6.10': {
      title: "What's new",
      intro: 'EngInk circuits now work through time.',
      slides: [
        { emoji: '🔀', title: 'Timed switches', body: 'Tap a switch and choose "opens at t" or "closes at t". It draws in textbook style, with a motion arrow showing which way the blade moves and t = 0 beside it.' },
        { emoji: '📈', title: 'Unit steps and time response', body: 'Give a source a step like 10u(t − 1). The Analyze panel then shows each variable just before and after every event and where it settles, with τ, the x(t) formula when there is one capacitor or inductor, and plots.' },
      ],
    },
    '1.6.7': {
      title: "What's new",
      intro: 'EngInk circuits: wire currents, correct polarity, tidy labels.',
      slides: [
        { emoji: '➡️', title: 'Name the current in a wire', body: 'With the select tool, tap a wire in a circuit to name its current and pick the arrow\'s direction. The arrow and name draw on the page, the result is signed along the arrow, and a dependent source can use it, like 2ix.' },
        { emoji: '➕', title: 'Polarity you can trust', body: 'A voltage named on a source now reads from the source\'s own + mark, however it\'s turned or flipped, and real + and − marks sit around the label. Voltage variables already named on a source may change sign, because the old reading was wrong.' },
        { emoji: '🏷️', title: 'Labels stay put', body: 'Value labels sit above a horizontal part and right of a vertical one, moving only when something is in the way. They follow a part when you move or turn it, even with the Analyze panel closed.' },
      ],
    },
    '1.6.6': {
      title: "What's new",
      intro: 'Add Claude workbooks to EngInk with one tap.',
      slides: [
        { emoji: '🔗', title: 'Tap a link, choose what happens', body: 'On the tablet, tapping a Claude artifact link in the Share tab now asks whether to import it to EngInk or open it in your browser. Importing the same link again refreshes that workbook and keeps your progress.' },
      ],
    },
    '1.6.5': {
      title: "What's new",
      intro: 'Study from Claude workbooks in EngInk, offline.',
      slides: [
        { emoji: '📖', title: 'Workbooks beside your notes', body: 'Import an .html study guide from the EngInk library, or share a file or Claude artifact link to "Add workbook to EngInk". It opens in split view next to a notebook, so the pen stays on your notes while you work through it.' },
        { emoji: '✈️', title: 'Works offline', body: 'Equations, fonts and quizzes are saved on the tablet the first time you add a workbook online. Your answers and place in the page are kept between sessions. A link has to be set to "anyone with the link" unless you can sign in to Claude there.' },
      ],
    },
    '1.6.3': {
      title: "What's new",
      intro: 'EngInk analysis: keypad, trusses, pulleys and more.',
      slides: [
        { emoji: '🔢', title: 'Tap a part, type a value', body: 'In EngInk, tap any symbol with the select tool to set its value on a keypad with prefix keys (k, M, m, µ…) and unit buttons. Labels now find a spot clear of the wires and other parts.' },
        { emoji: '⚡', title: 'Circuits & thermo', body: 'New wire symbol, AC current source, and V1+ / V1− probes that read the voltage across any part. Hot (red) and cold (blue) reservoir symbols link to a cycle with a line and feed the Carnot limit.' },
        { emoji: '🏗️', title: 'Mechanics', body: 'Truss members and force arrows give member forces (T / C) and support reactions. Beams get shear and moment diagrams. Pulleys, inclines, masses and buoyancy in a water tank are analysed too, with rockers, collars, slots, hinges and movable pulleys added to the symbols.' },
      ],
    },
    '1.6.2': {
      title: "What's new",
      intro: 'EngInk can analyse your drawings.',
      slides: [
        { emoji: '📊', title: 'Analyze in EngInk', body: 'Draw a circuit or a thermo cycle with the class symbols, join them with lines, and tap the new bar-chart button. EngInk works out the connections from the drawing itself and writes the results on the page: node voltages, currents and meter readings, or the cycle\'s states, efficiency or COP.' },
        { emoji: '🔥', title: 'Cycles & reservoirs', body: 'Pumps, turbines, compressors, heat exchangers and valves in a loop are recognised as Rankine, Brayton or refrigeration cycles, with Moran-numbered states and a T-s diagram. A heat engine or refrigerator symbol gets the Carnot / second-law check. Tap any symbol to enter its values.' },
      ],
    },
    '1.6.1': {
      title: "What's new",
      intro: 'Thermo Lab for Thermodynamics I.',
      slides: [
        { emoji: '🔥', title: 'Reservoirs & limits', body: 'Utilities → Thermo Lab. Pick a power cycle, refrigerator or heat pump between T_H and T_C and enter any two of Q_H, Q_C, W and the efficiency or COP. It fills in the rest, compares you to the Carnot limit, computes σ_cycle and says whether the cycle is possible, reversible or impossible.' },
        { emoji: '♻️', title: 'Cycles', body: 'Rankine (with reheat), Brayton (with regeneration), Otto, Diesel and vapor-compression refrigeration and heat pumps. Each gives the state table, q and w per process, efficiency or COP, mass flow and a T-s diagram with the reservoir temperatures drawn in. The Examples menu loads Moran & Shapiro problems.' },
        { emoji: '📋', title: 'Devices & tables', body: 'Turbines, compressors, pumps, nozzles, diffusers, throttles and heat exchangers with isentropic efficiency and entropy generation. The Property tables tab gives any state of water, R-134a or air from two properties, and makes saturation and superheated tables.' },
      ],
    },
    '1.6.0': {
      title: "What's new",
      intro: 'Design, simulate and route circuits.',
      slides: [
        { emoji: '⚡', title: 'Circuit Lab', body: 'Utilities → Circuit Lab. Draw a schematic with resistors, capacitors, inductors, sources, diodes, LEDs and op-amps. Net voltages update live as you edit, and hovering a part shows its V, I and P. Run a transient for a scope plot, or an AC sweep for a Bode plot. Try the Examples menu to start.' },
        { emoji: '📊', title: 'Analysis', body: 'The Analysis tab has the operating point with a power balance, the Thevenin/Norton equivalent between any two nets, and waveform readings (RMS, frequency, rise time, −3 dB, peak). Press P and click wires or parts to choose what gets plotted.' },
        { emoji: '🧵', title: 'Trace Designer', body: 'Send a schematic to the Trace Designer to lay out a 2-layer board. Route with 45° bends and vias, or Autoroute. Set each net’s current and it suggests an IPC-2221 trace width. DRC catches clearance, short and ampacity problems, and Gerbers + drill files export for fab.' },
      ],
    },
    '1.5.23': {
      title: "What's new",
      intro: 'Class symbols in EngInk.',
      slides: [
        { emoji: '🔌', title: 'Symbols', body: 'The new resistor button on the EngInk toolbar has symbols for your classes: circuits (resistors, capacitors, inductors, sources, op-amps, ground), thermo (compressor, turbine, pump, heat exchanger, valve, nozzle, heat engine), mechanics (supports, springs, dampers, pulleys, moments) and block diagrams.' },
        { emoji: '👆', title: 'Tap to place', body: 'Pick a symbol, then tap the page. Each tap adds one at the standard size, lined up with the dots. To place one vertically or at an angle, draw a line instead. Drag a terminal to stretch the wire, or use the lasso to move or rotate a symbol.' },
      ],
    },
    '1.5.22': {
      title: "What's new",
      intro: 'Send things between your devices.',
      slides: [
        { emoji: '📤', title: 'Share', body: 'Open Utilities → Share. Paste a link, write a note, or drop files on it, and it shows up on your phone (the new Share tab in the web app) and your other PCs. Files up to 25 MB; everything is removed after 7 days.' },
        { emoji: '📥', title: 'Receiving', body: 'Anything sent from another device pops up in the corner and adds a badge to Utilities. Links open in your browser; files save to Downloads and open with one click. On Android, pick EngOrg in any app’s share menu.' },
      ],
    },
    '1.5.16': {
      title: "What's new",
      intro: 'Hand in homework straight from EngInk.',
      slides: [
        { emoji: '📤', title: 'Attach & submit', body: 'In an EngInk notebook, tap the submit button on the toolbar and pick the assignment (your open ones, soonest due first). For Gradescope, EngOrg on this PC uploads the PDF and marks the assignment done. If it needs pages matched to questions, Gradescope opens here so you can match them. Keep EngOrg open and signed in.' },
        { emoji: '📥', title: 'Everything else', body: 'Variate and Brightspace can’t take submissions from EngOrg. For those, or if the PC doesn’t answer, the tablet saves the PDF to Downloads/EngInk and opens the assignment so you can upload it there.' },
      ],
    },
    '1.5.13': {
      title: "What's new",
      intro: 'Mirroring EngInk to your PC actually works now.',
      slides: [
        { emoji: '🔌', title: 'Mirror fixed', body: 'The tablet was blocking its own connection to the PC ("cleartext not permitted"). That’s fixed, so picking your PC in EngInk’s Mirror window connects.' },
        { emoji: '🌐', title: 'Mirror over the internet', body: 'On Wi-Fi that stops devices from seeing each other (common in apartments and on campus), tap Mirror over the internet. It goes through your EngOrg account: no address or code, just keep EngOrg open and signed in on the PC. Strokes show up when you lift the pen.' },
      ],
    },
    '1.5.12': {
      title: "What's new",
      intro: 'EngInk has a calculator.',
      slides: [
        { emoji: '🧮', title: 'Calculator', body: 'Tap the calculator button on the EngInk toolbar. Type with its keypad: fractions, roots and integrals build as you type, the answer shows as you go, with the exact fraction when there is one, and = saves it to the history. Tap an answer to reuse it, or type ans. ƒ more has inverse trig, n!, nCr, integrals, sums and more. Drag the header to move it.' },
      ],
    },
    '1.5.10': {
      title: "What's new",
      intro: 'EngInk shapes can be filled — even with water.',
      slides: [
        { emoji: '🎨', title: 'Fill shapes', body: 'Select a rectangle, ellipse, triangle or trapezoid and tap Fill to pick a color and opacity. For 3D solids, open Edit shape: drag the picture to turn it, tap faces to pick them, then choose a color and opacity. With no faces picked, the color fills every face.' },
        { emoji: '💧', title: 'Water', body: 'Edit shape has a Water slider from empty to full. Turn the solid on the page and the water settles level, like it would under gravity.' },
        { emoji: '⏢', title: 'Trapezoids', body: 'The shapes menu has a trapezoid, and its corners stay parallel as you drag them, plus a trapezoidal prism in the 3D solids row. Graphs on the page follow your theme again and have an Edit button in the corner.' },
      ],
    },
    '1.5.9': {
      title: "What's new",
      intro: 'The EngInk grapher now lives on your notebook page.',
      slides: [
        { emoji: '📈', title: 'Graphs on the page', body: 'Tap the graph button in EngInk to drop a graphing window onto the page. It stays put and moves with the page. Drag its toolbar to move it, the corner to resize it, and tap away to put it down. Tap it with a finger to edit it again. Add to page still drops a copy of the graph as lines.' },
        { emoji: '∫', title: 'Type math like Desmos', body: 'Expressions build as you type: / makes a fraction, ^ an exponent, and typing sqrt, int or sum makes a root, integral or sum. Tap an integral’s top or bottom bound to fill it in. Space moves to the next box.' },
        { emoji: '✨', title: 'Claude effort levels', body: 'The Claude panel shows step by step where to get and paste your API key. You can now choose how hard Claude thinks, from Low (quickest) to Max (most thorough).' },
      ],
    },
    '1.5.7': {
      title: "What's new",
      intro: 'EngInk can now graph in 3D, and Claude can give you feedback on your work.',
      slides: [
        { emoji: '🧊', title: '3D graphing', body: 'Tap 2D in the EngInk grapher’s header to switch to 3D. It graphs surfaces like z = x² − y², equations like x² + y² + z² = 9, curves (cos t, sin t, t), parametric surfaces in u and v, and points. Drag to turn the view and pinch to zoom.' },
        { emoji: '∭', title: 'Double and triple integrals', body: 'The ƒ(x) button has ∬ and ∭. Write the bounds innermost first, the way you’d write dz dy dx. The grapher shows the value and, in 3D, draws the region you’re integrating over.' },
        { emoji: '📐', title: 'Typeset math and live graphs', body: 'Expressions now show as properly typeset math, with fractions, exponents, roots and integral signs. Tap one to edit it. Add to page can now drop the graph exactly as it looks in the window. Select it and tap Edit graph to change it later.' },
        { emoji: '✨', title: 'Ask Claude', body: 'The sparkle button on the EngInk toolbar sends your page, or the whole notebook, to Claude, which checks your work, gives a hint or explains it. It uses your own Anthropic API key, which stays on the tablet.' },
      ],
    },
    '1.5.6': {
      title: "What's new",
      intro: 'EngInk on the tablet has a built-in graphing calculator.',
      slides: [
        { emoji: '📈', title: 'Graph a function', body: 'Tap the graph button on the EngInk toolbar to open a Desmos-style window: type expressions on the left and see them graphed on the right. Drag the header to move it, any edge or corner to resize it, and the bar in the middle to resize the list. It graphs y = f(x), x = g(y), equations like x² + y² = 9, inequalities with shading, polar r = f(θ), parametric (x(t), y(t)), points and sliders.' },
        { emoji: '∫', title: 'Higher-level math', body: 'The ƒ(x) button lists every function: trig and hyperbolic functions and their inverses, logs, derivatives (d/dx, f′(x)), integrals, sums, products and limits, piecewise functions, gamma, erf, zeta, Bessel, Airy, Lambert W, elliptic integrals and statistics distributions. Tap a curve to trace it, and tap the gray dots to read off roots, extrema and intersections.' },
        { emoji: '🖋️', title: 'Add it to your notes', body: 'Add to page drops the current view onto your notebook page as ink, with labeled axes. It lands selected, so you can drag it into place.' },
      ],
    },
    '1.5.5': {
      title: "What's new",
      intro: 'EngInk on the tablet can now draw 3D solids.',
      slides: [
        { emoji: '🧊', title: '3D solids', body: 'The shapes menu in EngInk has a new 3D solids row: box, cylinder, cone, sphere and pyramid. Pick one and draw roughly where it should go. Edges you couldn’t see on a real solid are drawn dashed. On a box, drag the handle at its back corner to change its depth and angle.' },
      ],
    },
    '1.5.1': {
      title: "What's new",
      intro: 'Post notes straight from your iPhone home screen.',
      slides: [
        { emoji: '🗒️', title: 'Quick Note widget', body: 'A sticky-note widget for your iPhone, built with the free Scriptable app. Tap it, fill in the title, project, priority and due date, then hit Post and the note lands on your board. To set it up, open the web app on your phone, go to Settings → Scriptable, tap the code box to copy the script, then tap Copy widget token.' },
      ],
    },
    '1.5.0': {
      title: "What's new",
      intro: 'EngInk on the tablet gets tables, better selection editing and more axes.',
      slides: [
        { emoji: '🔄', title: 'Edit what you select', body: 'Lasso some ink in EngInk, then tap Color to recolor it, drag the round knob under the box to rotate it, or drag it past the top or bottom edge to carry it to another page. To get Cut, Copy and Paste anywhere, hold the select tool still for a second.' },
        { emoji: '📏', title: 'Hold for a straight line', body: 'Finish a stroke and keep the pen still for a moment. It snaps into a straight line, and it levels out when you’re close to horizontal or vertical.' },
        { emoji: '▦', title: 'Tables', body: 'The new table tool draws a grid with or without an outer border. Select a table to add or remove rows and columns, or to turn its border on or off.' },
        { emoji: '📈', title: 'More axes', body: 'The shapes menu now has 1- and 2-quadrant 2D axes and an 8-octant 3D axis, plus a Hashed axes checkbox for tick marks. Tick marks are smaller and thinner, and the 3D axes have them too.' },
      ],
    },
    '1.4.1': {
      title: "What's new",
      intro: 'Your phone now hears about things even when the web app is closed.',
      slides: [
        { emoji: '🔔', title: 'Alerts with the app closed', body: 'Alarms, assignment due-soon reminders and repeating timers are now sent from the cloud, so they reach your iPhone while the home-screen web app is closed. Before, they only appeared when you opened it. Tap “Enable” on the web app’s alerts banner once to turn them on.' },
        { emoji: '☀️', title: 'UV on your lock screen', body: 'The lock-screen schedule wallpaper now shows the day’s max UV index under sunrise and sunset, colored from green to purple by how strong it is.' },
      ],
    },
    '1.4.0': {
      title: "What's new",
      intro: 'EngOrg 1.4 can hand its background work to a Raspberry Pi.',
      slides: [
        { emoji: '🍓', title: 'Raspberry Pi companion', body: 'Install EngOrg Pi on a Raspberry Pi 3 or newer (download EngOrg-Pi.tar.gz from the release and run pi/install.sh), then pair it in Settings → Integrations → Raspberry Pi using the 6-digit code it shows.' },
        { emoji: '🖨️', title: 'Printer, always watched', body: 'The Pi keeps your 3D printer found even when its IP changes, so this PC never has to scan the network. It also logs every print around the clock, so you’re asked how a print went even if it finished while your PC was off.' },
        { emoji: '⚡', title: 'Instant calendar syncs', body: 'The Pi keeps your calendar feeds pre-fetched, so syncs no longer wait on slow servers. It updates itself to match this app. If it’s ever offline, this PC just does the work itself.' },
        { emoji: '🎨', title: 'Signature Mixes', body: 'Eighteen original themes in Settings → Appearance → Signature Mixes: Blueprint, Copper Patina, Aurora, Vaporwave, Plum & Gold, Risograph, Sakura & Indigo, Terracotta and more. Each pairs colors you wouldn’t expect. They’re in the web app too.' },
      ],
    },
    '1.3.56': {
      title: "What's new",
      intro: 'Nineteen new themes, and Windows now keeps up with them.',
      slides: [
        { emoji: '🎨', title: 'Editor & browser themes', body: 'Settings → Appearance has a new “Editor & Browser Themes” section: Dracula, One Dark Pro, Monokai Pro, Tokyo Night, Catppuccin, GitHub, Night Owl, Rosé Pine, Gruvbox, Solarized, Chrome’s Material palettes and more. They’re in the web app too.' },
        { emoji: '🪟', title: 'Windows follows your theme', body: 'Settings → Appearance → Windows Theme now updates Windows every time you change the app theme, with a small progress bar while it works. The new Tinted option also colors Start, the taskbar and title bars with deep shades of your theme.' },
      ],
    },
    '1.3.48': {
      title: "What's new",
      intro: 'Your schedule on your iPhone lock screen — plus class rooms and a smoother mobile app.',
      slides: [
        { emoji: '📱', title: 'Lock screen schedule', body: 'Put a daily-updating picture of your schedule on your iPhone lock screen. On the phone, open the web app → ⚙️ → Wallpaper, generate your link, and follow the one-time Shortcut steps — it repaints every morning.' },
        { emoji: '📅', title: 'Apple Calendar sync', body: 'Subscribe your iPhone calendar to your board — events, assignment due dates and work blocks — from Settings → Calendar → Generate QR Code, then scan it with your camera.' },
        { emoji: '📍', title: 'Class rooms', body: 'Give a project a Location (like a class room) in its editor, and that room now shows next to the class on your lock-screen schedule.' },
      ],
    },
    '1.3.30': {
      title: "What's new",
      intro: 'Handwriting leveled up — split notebooks, and a live desktop mirror.',
      slides: [
        { emoji: '🖋️', title: 'EngInk', body: 'The handwriting app is now “EngInk” — same fast, low-latency ink, with a cleaner tab and icon.' },
        { emoji: '📚', title: 'Split notebooks', body: 'Open up to four notebooks side by side on the tablet. In your library, tap a notebook’s ⋮ menu → “Open in split,” pick which ones, and drag the dividers to re-balance.' },
        { emoji: '🖥️', title: 'Mirror to your PC', body: 'Watch your tablet’s EngInk notebook live on the desktop over Wi‑Fi. Open Utilities → EngInk on the PC, then on the tablet tap the cast icon and choose it. Read-only — great on a big screen, and you can export the mirrored notebook to PDF.' },
      ],
    },
    '1.2.0': {
      title: "What's new",
      intro: 'A pass over the themes — cleaner looks and a new way to tune the glass.',
      slides: [
        { emoji: '🫧', title: 'Liquid Glass slider', body: 'Settings → Appearance → Liquid Glass lets you dial how see-through the panels are — from frosted all the way to fully translucent, leaving just text and borders.' },
        { emoji: '🌙', title: 'Liquid Glass Dark, fixed', body: 'Dark glass no longer washes out to light-gray panels — surfaces now stay properly dark and frosted with a cleaner cool glow.' },
        { emoji: '🎨', title: 'Calmer themes', body: 'Brutalist is toned down for HDR/OLED, Neon lost its floating orbs, Nord lost the snow (and its notes now match the palette), and Forest is a calmer sage/pine with no more falling leaves.' },
      ],
    },
    '1.1.5': {
      title: "What's new",
      intro: 'A friendlier first run and a clearer way to keep up with updates.',
      slides: [
        { emoji: '🧭', title: 'Guided tour', body: 'New here? A quick walkthrough now points out the main parts of the app on first launch — replay it anytime from Settings → About.' },
        { emoji: '🆕', title: 'See what changed', body: 'When an update is available, hit "View changes" to step through the highlights before you install.' },
      ],
    },
    '1.1.4': {
      title: "What's new",
      intro: 'The Timers tab grew up into a full clock utility.',
      slides: [
        { emoji: '⏰', title: 'Scheduled alarms', body: 'Set alarms for a time of day — one-shot or repeating on the weekdays you pick. They ring with a notification even when the tab is closed.' },
        { emoji: '🔁', title: 'Repeating timers', body: 'Flip on Repeat and a countdown restarts itself the moment it finishes — perfect for intervals and pomodoro.' },
        { emoji: '⏲', title: 'Stopwatch', body: 'A proper stopwatch with lap splits lives under the new Timers / Alarms / Stopwatch switcher.' },
      ],
    },
  };

  function latestNotesVersion() {
    const keys = Object.keys(WHATS_NEW);
    if (!keys.length) return null;
    return keys.sort(cmpSemver).pop();
  }
  function cmpSemver(a, b) {
    const pa = String(a).split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b).split('.').map(n => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return 1; if ((pa[i] || 0) < (pb[i] || 0)) return -1; }
    return 0;
  }

  async function currentVersion() {
    try { const r = await window.api.updates.version(); return r && r.version; } catch { return null; }
  }

  // ---- First-run tour --------------------------------------------------------
  function firstRunSteps() {
    return [
      { emoji: '⚙️', title: 'Welcome to EngOrg', body: "Your engineering command center — tasks, projects, calendar, 3D printing, CAD, files and more in one place. Here's a 30-second tour." },
      { target: '.header-tabs', placement: 'bottom', title: 'Your views', body: 'Switch between Notes, Projects, Calendar, Timers, Files, Utilities and more. You can reorder or hide these in Settings → Hotbar.' },
      { target: '#sidebar-active-section', placement: 'right', title: 'Projects & filters', body: 'Filter the current view by project, organize projects into groups, and drag to reorder. "All Projects" shows everything.' },
      { target: '#btn-add-main', placement: 'bottom', title: 'Capture work fast', body: 'Add a note or task to the selected day and project. Notes carry priority, due dates, checklists and categories.' },
      { target: '#btn-add-project-header', placement: 'bottom', title: 'Start a project', body: 'Spin up a new project anytime — each gets its own color and shows up across every view.' },
      { target: '#btn-cloud-sync', placement: 'bottom', title: 'Sync everywhere', body: 'Sign in to sync your data across devices and the companion web app — your board travels with you.' },
      { target: '#btn-settings-header', placement: 'left', title: 'Make it yours', body: 'Themes, the hotbar, linked accounts and integrations all live in Settings. You can replay this tour from About.' },
      { emoji: '🚀', title: "You're all set", body: 'That\'s the lay of the land. Dive in — and check the Utilities tab for the printer, slicer and Git tools when you need them.' },
    ];
  }

  // Run the first-run tour once per device. Returns true if it ran.
  async function maybeRunFirstRun() {
    if (localStorage.getItem(DONE_KEY)) return false;
    if (typeof appTour === 'undefined') return false;
    // Treat the current version as already-seen so What's New doesn't also pop on
    // the very first launch.
    const v = await currentVersion();
    if (v) localStorage.setItem(SEEN_KEY, v);
    localStorage.setItem(DONE_KEY, '1');
    await appTour.run(firstRunSteps(), { finishLabel: 'Get started' });
    return true;
  }

  function slidesFor(entry, version) {
    const intro = { emoji: '🎉', title: entry.title || "What's new", body: entry.intro || `You've updated to v${version}. Here's what changed.` };
    return [intro, ...(entry.slides || [])];
  }

  // After an update bumps the version, show curated highlights once.
  async function maybeShowWhatsNew() {
    if (typeof appTour === 'undefined') return false;
    const v = await currentVersion();
    if (!v) return false;
    const seen = localStorage.getItem(SEEN_KEY);
    if (seen === v) return false;
    localStorage.setItem(SEEN_KEY, v);
    if (!seen) return false;            // fresh install (no prior baseline) → skip
    const entry = WHATS_NEW[v];
    if (!entry) return false;           // no curated notes for this version
    await appTour.run(slidesFor(entry, v), { finishLabel: 'Got it' });
    return true;
  }

  // ---- Updater "View changes" walkthrough -----------------------------------
  function chunk(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }

  // Build a walkthrough for an *available* update (called from updates.js). Uses
  // curated notes for the target version when present, else the commit list.
  function showChanges(res) {
    if (typeof appTour === 'undefined') return;
    res = res || {};
    const ver = res.latestVersion;
    const intro = {
      emoji: '🚀',
      title: ver ? `Version ${ver} is available` : 'Update available',
      body: `Here's what's changed${res.currentVersion ? ` since your v${res.currentVersion}` : ''}.`,
    };

    let slides;
    const curated = ver && WHATS_NEW[ver];
    if (curated) {
      slides = [intro, ...(curated.slides || [])];
    } else {
      const commits = (res.commits || []).filter(c => c && c.message && !/^Merge /.test(c.message));
      if (!commits.length) {
        slides = [intro, { emoji: '✨', title: 'Improvements & fixes', body: 'This update bundles general improvements and bug fixes.' }];
      } else {
        const pages = chunk(commits, 5).slice(0, 5);
        slides = [intro, ...pages.map((pg, i) => ({
          emoji: '📝',
          title: pages.length > 1 ? `Changes (${i + 1}/${pages.length})` : 'Changes in this update',
          bodyHtml: `<ul class="tour-changes">${pg.map(c => `<li><code>${esc(c.shortSha || '')}</code> ${esc(c.message)}</li>`).join('')}</ul>`,
        }))];
      }
    }
    appTour.run(slides, { finishLabel: 'Close' });
  }

  // ---- Replay entry points (Settings → About) -------------------------------
  function replayFirstRun() {
    if (typeof window.closeSettings === 'function') window.closeSettings();
    setTimeout(() => appTour.run(firstRunSteps(), { finishLabel: 'Done' }), 220);
  }
  async function replayWhatsNew() {
    const v = (await currentVersion()) || latestNotesVersion();
    const ver = WHATS_NEW[v] ? v : latestNotesVersion();
    if (!ver || !WHATS_NEW[ver]) return;
    if (typeof window.closeSettings === 'function') window.closeSettings();
    setTimeout(() => appTour.run(slidesFor(WHATS_NEW[ver], ver), { finishLabel: 'Got it' }), 220);
  }

  return { maybeRunFirstRun, maybeShowWhatsNew, showChanges, replayFirstRun, replayWhatsNew };
})();

window.onboarding = onboarding;
