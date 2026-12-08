#!/usr/bin/env python3
"""
HydroAI – voiced 4-minute demo video + PowerPoint presentation.

Outputs:
  artifacts/hydroai-demo-voiced.mp4   – 4-min video with voice narration
  artifacts/hydroai-demo-slides.pptx  – matching PowerPoint presentation
"""
from __future__ import annotations
import os, shutil, subprocess, tempfile, textwrap, math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from gtts import gTTS
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt
import pptx.oxml.ns as nsmap
from lxml import etree

# ── paths ──────────────────────────────────────────────────────────────────────
ROOT    = Path(__file__).resolve().parent
SS      = ROOT / "live-app-screenshots"
OUT_MP4 = ROOT / "hydroai-demo-voiced.mp4"
OUT_PPT = ROOT / "hydroai-demo-slides.pptx"

W, H  = 1920, 1080
FPS   = 30
TEAL  = "#0d7a8a"
DARK  = "#0b2033"
WHITE = "#ffffff"

# ── colour helper ──────────────────────────────────────────────────────────────
def hex2rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)

def rgb(h: str) -> RGBColor:
    r, g, b = hex2rgb(h)
    return RGBColor(r, g, b)

# ── font loading ───────────────────────────────────────────────────────────────
def _font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def _wrap_text(draw, text, font, max_w, xy, fill, line_h=None):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        bbox = draw.textbbox((0, 0), trial, font=font)
        if bbox[2] - bbox[0] <= max_w:
            cur = trial
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    x, y = xy
    lh = line_h or (font.size + 6)
    for line in lines:
        draw.text((x, y), line, font=font, fill=fill)
        y += lh
    return y

# ── slide frame renderer (identical to v2 script) ─────────────────────────────
def make_slide(scene_index, total, title, subtitle, body_lines,
               screenshot_path, tag="", highlight=None):
    img = Image.new("RGB", (W, H), hex2rgb(DARK))
    draw = ImageDraw.Draw(img)
    for y in range(140):
        t = y / 140
        r = int(11 + t * 10); g = int(32 + t * 50); b = int(51 + t * 70)
        draw.line([(0, y), (W, y)], fill=(r, g, b))
    draw.rectangle([0, 140, W, 147], fill=hex2rgb(TEAL))
    draw.ellipse([52, 22, 102, 72], fill=hex2rgb(TEAL))
    draw.text((77, 36), "◉", font=_font(26, True), fill=WHITE, anchor="mm")
    draw.text((118, 28), "HydroAI", font=_font(32, True), fill=WHITE)
    draw.text((118, 65), "BOREHOLE SITING  ·  PROTOTYPE WALKTHROUGH", font=_font(13), fill="#8cc8d4")
    pct = (scene_index + 1) / total
    bx, by, bw, bh = W - 420, 44, 380, 10
    draw.rounded_rectangle([bx, by, bx + bw, by + bh], radius=5, fill="#1e4a5e")
    fw = int(bw * pct)
    if fw > 0:
        draw.rounded_rectangle([bx, by, bx + fw, by + bh], radius=5, fill=hex2rgb(TEAL))
    draw.text((bx, by - 20), f"Step {scene_index + 1} of {total}", font=_font(14), fill="#8cc8d4")
    if tag:
        tbbox = draw.textbbox((0, 0), tag, font=_font(13, True))
        tw = tbbox[2] - tbbox[0] + 24
        draw.rounded_rectangle([52, 158, 52 + tw, 185], radius=6, fill=hex2rgb(TEAL))
        draw.text((52 + 12, 162), tag, font=_font(13, True), fill=WHITE)
    draw.text((52, 198), title, font=_font(48, True), fill=WHITE)
    draw.text((52, 258), subtitle, font=_font(22), fill="#aaccd4")
    bx2, by2 = 52, 310
    bmax = 740 if screenshot_path else W - 100
    for line in body_lines:
        if line.startswith("##"):
            draw.text((bx2, by2), line[2:].strip(), font=_font(20, True), fill=hex2rgb(TEAL))
            by2 += 36
        elif line.startswith("•"):
            draw.ellipse([bx2, by2 + 7, bx2 + 8, by2 + 15], fill=hex2rgb(TEAL))
            by2 = _wrap_text(draw, line[1:].strip(), _font(18), bmax - 30, (bx2 + 20, by2), "#c8dde6", 28)
            by2 += 4
        elif line == "---":
            draw.line([(bx2, by2 + 6), (bx2 + bmax - 40, by2 + 6)], fill="#1e4a5e", width=1)
            by2 += 20
        elif line:
            by2 = _wrap_text(draw, line, _font(18), bmax, (bx2, by2), "#c8dde6", 28)
            by2 += 6
        else:
            by2 += 16
    if highlight:
        hy = min(max(by2 + 10, 820), 860)
        draw.rounded_rectangle([52, hy, 760, hy + 60], radius=8,
                               fill=hex2rgb("#0d3d4f"), outline=hex2rgb(TEAL), width=2)
        _wrap_text(draw, highlight, _font(16), 680, (72, hy + 12), "#7ddfe8", 24)
    if screenshot_path:
        sp = Path(screenshot_path)
        if sp.exists():
            ss = Image.open(sp).convert("RGB")
            pw, ph = 1060, 800
            ss.thumbnail((pw, ph), Image.LANCZOS)
            sw, sh = ss.size
            sx = 820 + (pw - sw) // 2
            sy = 155 + (ph - sh) // 2
            shadow = Image.new("RGBA", (sw + 16, sh + 16), (0, 0, 0, 0))
            sd = ImageDraw.Draw(shadow)
            sd.rounded_rectangle([8, 8, sw + 16, sh + 16], radius=14, fill=(0, 0, 0, 100))
            img.paste(shadow.convert("RGB"), (sx - 4, sy + 4), mask=shadow.split()[3])
            border = Image.new("RGB", (sw + 4, sh + 4), hex2rgb(TEAL))
            img.paste(border, (sx - 2, sy - 2))
            img.paste(ss, (sx, sy))
    draw.rectangle([0, H - 44, W, H], fill=hex2rgb("#07141e"))
    draw.text((52, H - 28), "HydroAI  ·  Groundwater Borehole Siting Platform  ·  For planning purposes only",
              font=_font(13), fill="#3d6070")
    draw.text((W - 52, H - 28), "hydroai.app", font=_font(13), fill="#3d6070", anchor="ra")
    return img

# ── scene definitions (title · subtitle · body · screenshot · highlight · narration · duration_s) ──
SCENES: list[dict] = [
    dict(
        title="Launch HydroAI",
        subtitle="Open the site at hydroai.app — the platform loads instantly.",
        tag="STEP 01  ·  HOME",
        body=[
            "## What you see on arrival",
            "• HydroAI v2.5 header — Satellite & Subsurface AI Active.",
            "• Five navigation tabs: Site analysis, Customer, Driller portal, Evidence registry, AI Platform.",
            "• A 'Welcome to HydroAI' panel with Sign in and Sign up buttons.",
            "• The right half of the screen is a live Esri satellite map.",
            "---",
            "The map shows Nairobi, Kenya with a blue location pin and the Site Selection Active overlay.",
        ],
        screenshot="01-live-home.png",
        highlight="All five platform modules are accessible from the top navigation without signing in.",
        narration=(
            "Welcome to HydroAI. Five tabs load with a live Nairobi satellite map. "
            "A blue pin marks the selected location and the Site Selection Active overlay confirms the map is ready. "
            "All five modules are accessible without signing in."
        ),
        duration=16,
    ),
    dict(
        title="Search for a Location",
        subtitle="Type a place name or click the satellite map to set your assessment point.",
        tag="STEP 02  ·  LOCATION",
        body=[
            "## Find an Area panel",
            "• The search box accepts any town, area, landmark, or lake name.",
            "• Type 'Nairobi, Kenya' and click Find to zoom the map.",
            "## Assessment location coordinates",
            "• LATITUDE  –1.2921   LONGITUDE  36.8219 appear below the search box.",
            "• A note confirms: 'Coordinates update with your selected map location.'",
            "• Click anywhere directly on the map — coordinates update live.",
        ],
        screenshot="02-live-location.png",
        highlight="Nominatim (OpenStreetMap) powers place search; clicking the map sets sub-metre precision.",
        narration=(
            "Search Nairobi, Kenya and click Find. "
            "Latitude updates to minus 1.2921 and longitude to 36.8219. "
            "You can also click anywhere on the satellite map directly and the pin moves in real time."
        ),
        duration=16,
    ),
    dict(
        title="Configure the Assessment",
        subtitle="Select water use type and optionally attach a VES geophysical CSV.",
        tag="STEP 03  ·  CONFIGURATION",
        body=[
            "## Water requirements section",
            "• Dropdown: Domestic / Household  (also Irrigation or Commercial).",
            "• A note clarifies the analysis is a point estimate, not a parcel map.",
            "## Geophysical survey — optional",
            "• Upload a Vertical Electrical Sounding CSV: columns ab2 and rho_a.",
            "• The API runs a 1D VES inversion to refine subsurface layer depths.",
            "---",
            "Click 'Analyze borehole site' to run the full AI assessment.",
        ],
        screenshot="03-live-site-configuration.png",
        highlight="Without a VES file the platform uses PostGIS boreholes, terrain, and rainfall as sole inputs.",
        narration=(
            "Select water use as Domestic, Household. "
            "Optionally upload a VES survey CSV for a one-dimensional layer inversion. "
            "Without the CSV, the engine uses PostGIS boreholes, terrain slope, and rainfall. "
            "Click Analyze Borehole Site to run the full assessment."
        ),
        duration=16,
    ),
    dict(
        title="Site Assessment Overview",
        subtitle="Four key groundwater indicators appear immediately after analysis.",
        tag="STEP 04  ·  RESULTS",
        body=[
            "## Groundwater Indicators",
            "• INDICATIVE WATER POTENTIAL — 95% (model-derived, not a calibrated success probability).",
            "• ESTIMATED BOREHOLE DEPTH — 158–201 m indicative drilling depth range.",
            "• STATIC WATER LEVEL — 66.4 m estimated below ground level.",
            "• ESTIMATED YIELD — 5.5–9.6 m³/h (cubic metres per hour).",
            "## Cost estimate",
            "• KSh 1,185,000 – 1,909,500 indicative drilling and equipping cost.",
            "---",
            "All figures are tagged 'Indicative estimates' and require field verification.",
        ],
        screenshot="04-live-analysis-overview.png",
        highlight="XGBoost model uses PostGIS boreholes, water bodies, slope, and rainfall to produce these figures.",
        narration=(
            "Four indicators: 95 percent water potential, estimated depth 158 to 201 metres, "
            "static water level 66.4 metres, and yield 5.5 to 9.6 cubic metres per hour. "
            "The indicative drilling cost is 1.2 to 1.9 million Kenyan Shillings. "
            "All figures require field verification."
        ),
        duration=16,
    ),
    dict(
        title="Full Report Tabs",
        subtitle="Navigate Well & Summary · Subsurface & VES · Soil & Drilling · Rainfall & Evidence.",
        tag="STEP 05  ·  FULL REPORT",
        body=[
            "## Report header",
            "• Title: 'Borehole Site & Water Analysis' with coordinate and site-type badges.",
            "• Site type: Land borehole site · Inland / Terrestrial Ground.",
            "## Four report tabs",
            "• Well & Summary — headline KPIs and actionable guidance.",
            "• Subsurface & VES — 1D geological profile and VES layer inversion.",
            "• Soil & Drilling — ground material, excavation risk, drilling method guidance.",
            "• Rainfall & Evidence — rainfall outlook and data-source transparency.",
            "---",
            "Click 'Full Report' at the bottom of the overview to expand all tabs.",
        ],
        screenshot="08-live-full-report.png",
        highlight="Each tab is independently scrollable; the satellite map remains visible on the right.",
        narration=(
            "Clicking Full Report expands four tabs: Well and Summary, Subsurface and VES, "
            "Soil and Drilling, and Rainfall and Evidence. "
            "The site is confirmed as a Land Borehole Site on Inland Terrestrial Ground."
        ),
        duration=16,
    ),
    dict(
        title="Subsurface Intelligence",
        subtitle="Inspect the conceptual geological profile interpreted from VES and PostGIS data.",
        tag="STEP 06  ·  SUBSURFACE & VES",
        body=[
            "## Geological Subsurface Profile",
            "• Interpreted soil/rock layers from surface to aquifer.",
            "## Layer 01 — Surface zone",
            "• 0 m to ~66.4 m: Topsoil & Vadose (Unsaturated) zone.",
            "• Nearest Fault: 4,564 m away.",
            "• Nearby Boreholes: 4 found — 100% success, median depth 177.5 m.",
            "## Data sources",
            "• PostGIS water_bodies · Land Surface Classification",
            "• Open-Meteo 30d Rain & ET0 · Terrain slope model",
            "• PostGIS fault_lines · PostGIS boreholes",
        ],
        screenshot="05-live-subsurface.png",
        highlight="Uploading a VES CSV adds a 4-layer inversion result to this section.",
        narration=(
            "Layer one: Topsoil and Vadose zone from zero to 66 metres. "
            "Four nearby boreholes were found — all successful, median depth 177 metres. "
            "The nearest fault is 4,564 metres away. "
            "Uploading a VES CSV adds a full 4-layer inversion here."
        ),
        duration=16,
    ),
    dict(
        title="Soil & Drilling Intelligence",
        subtitle="Understand ground material, excavation risk, and recommended drilling method.",
        tag="STEP 07  ·  SOIL & DRILLING",
        body=[
            "## Three drilling intelligence cards",
            "• 01 DOMINANT GROUND MATERIAL — Reddish-Brown Lateritic Loam & Weathered Saprolite.",
            "• 02 MANUAL EXCAVATION — Not Recommended / High Risk (Deep Water or Hard Strata).",
            "  Estimated static water level ~66.4 m; target depth 158–201 m.",
            "• 03 ROCK & BOULDER HINDRANCE — Low-to-Moderate Shallow Rock (Deeper Rock Likely).",
            "---",
            "Recommended drilling methods: DTH Air Hammer and Rotary.",
        ],
        screenshot="06-live-drilling.png",
        highlight="These cards directly inform driller selection — depth and rock class filter the marketplace.",
        narration=(
            "Ground material: Reddish-Brown Lateritic Loam and Weathered Saprolite. "
            "Manual excavation is not recommended — high risk at this depth and strata. "
            "Rock hindrance is low to moderate with deeper rock likely. "
            "Recommended method: DTH Air Hammer or Mud Rotary drilling."
        ),
        duration=16,
    ),
    dict(
        title="Assessment Quality & Evidence",
        subtitle="See exactly which data sources contributed to the analysis — full transparency.",
        tag="STEP 08  ·  EVIDENCE",
        body=[
            "## Report Transparency — 7 of 8 data sections available",
            "• ✓ Site coordinates · ✓ Water-body assessment",
            "• ✓ Terrain & spatial context · ✓ Soil & drilling assessment",
            "• ✓ Geological interpretation · ✓ Rainfall information",
            "• ✓ Water-quality alerts",
            "• — VES survey interpretation: Unavailable (no CSV uploaded)",
            "## Reported data sources",
            "• PostGIS water_bodies · Land Surface Classification",
            "• Open-Meteo 14d Forecast · 30d Rain & ET0 · Historical Archive (60d)",
        ],
        screenshot="07-live-evidence.png",
        highlight="Every analysis result links to a named data source — no black-box outputs.",
        narration=(
            "Seven of eight data sections are available. The only gap is VES — no CSV was uploaded. "
            "All sources are named: PostGIS, Land Surface Classification, and Open-Meteo. "
            "No result is a black-box — every figure links to a citable data source."
        ),
        duration=16,
    ),
    dict(
        title="Find a Driller",
        subtitle="Browse WRA-licensed drilling companies near your site and compare rates.",
        tag="STEP 09  ·  MARKETPLACE",
        body=[
            "## Drilling Companies panel (Demo listings)",
            "• Search bar filters by driller name, county, or rig type.",
            "• Sort by: Recommended / Price / Rating.",
            "## Ridgeway Water & Drilling",
            "• Areas: Nairobi · Kiambu · Machakos",
            "• Rate: KSh 5,900 / m  ·  Rating ★ 4.9 (38 reviews)",
            "• Methods: DTH Air Hammer & Mud Rotary (up to 300 m)",
            "• Badges: WRA Licensed · NCA Registered · Taking bookings",
            "• Button: 'Request a quote' — opens the itemized quote modal.",
        ],
        screenshot="09-live-marketplace.png",
        highlight="Provider listings are demo/sample data; real company records connect once marketplace storage is live.",
        narration=(
            "The first listing is Ridgeway Water and Drilling — 5,900 Kenyan Shillings per metre, "
            "4.9 stars, WRA licensed, and currently taking bookings. "
            "Click Request a Quote to open the itemized quote modal."
        ),
        duration=16,
    ),
    dict(
        title="Request an Itemized Quote",
        subtitle="Set depth, water use, permit support, and terrain notes before submitting.",
        tag="STEP 10  ·  QUOTE REQUEST",
        body=[
            "## Itemized Quote Request modal",
            "• Header: Ridgeway Water & Drilling · Site: Nairobi · KSh 5,900 / m",
            "## Form fields",
            "• Target borehole depth (meters) — pre-filled: 120",
            "• Intended water use — pre-filled: Domestic / Household",
            "• Checkbox ☑ Include Hydrogeological Survey & WRA/NEMA permit support",
            "• Site access / terrain notes — optional free text",
            "• Indicative drilling estimate shown live at the bottom.",
            "---",
            "Click 'Send quote request' — a customer account is required to submit.",
        ],
        screenshot="10-live-quote-context.png",
        highlight="Depth and water-use fields are carried forward from the site analysis — no double entry.",
        narration=(
            "The quote modal opens pre-filled with 120 metres depth and Domestic water use from the analysis. "
            "Tick the permit support checkbox, add terrain notes, and the indicative cost updates live. "
            "A customer account is required to submit."
        ),
        duration=16,
    ),
    dict(
        title="Create a Customer Account",
        subtitle="Register with full name, account type, email, and a 12-character password.",
        tag="STEP 11  ·  SIGN UP",
        body=[
            "## HydroAI Account modal",
            "• Title: 'Create your account'",
            "• Tagline: 'Sign up to request drilling quotes or manage your drilling services.'",
            "## Form fields",
            "• Full name — text input",
            "• Account type — Customer or Drilling provider",
            "• Email address",
            "• Password — minimum 12 characters",
            "---",
            "After creating the account, your quote request is submitted automatically.",
        ],
        screenshot="12-live-signup-form.png",
        highlight="Account records stored in PostgreSQL; sessions use an HttpOnly SameSite=Lax cookie.",
        narration=(
            "The Create Your Account modal needs full name, account type — Customer or Drilling Provider — "
            "email, and a password of at least 12 characters. "
            "On submission, the account is created and the quote request is sent automatically."
        ),
        duration=16,
    ),
    dict(
        title="Sign In — Returning Users",
        subtitle="Existing customers sign in with email and password to reach their dashboard.",
        tag="STEP 12  ·  SIGN IN",
        body=[
            "## Welcome back modal",
            "• Title: 'Welcome back'",
            "• Tagline: 'Sign in to continue to your customer or driller dashboard.'",
            "• Fields: Email address · Password",
            "• 'Sign in' button — full width, teal",
            "• Below: 'New to HydroAI? Sign up' · 'Cancel'",
            "---",
            "On sign-in your name appears in the top navigation bar.",
            "The Customer or Driller portal tab activates for your account type.",
        ],
        screenshot="13-live-customer-signin.png",
        highlight="Session lifetime is 168 hours by default — configurable via HYDROAI_SESSION_TTL_HOURS.",
        narration=(
            "Returning users click Sign In to open the Welcome Back modal. "
            "Enter email and password, then click Sign In. "
            "Your name appears in the navigation bar and your Customer or Driller portal becomes active."
        ),
        duration=16,
    ),
    dict(
        title="Evidence Registry",
        subtitle="Browse borehole evidence, provenance records, and independent review status.",
        tag="STEP 13  ·  EVIDENCE REGISTRY",
        body=[
            "## Borehole Evidence Registry",
            "• Purpose: 'Evidence provenance, source records and independent review.'",
            "## Summary counters",
            "• Total evidence records · Boreholes with evidence",
            "• Awaiting review · Independently verified",
            "## Find evidence by borehole",
            "• Enter a borehole database ID → click 'Find evidence'.",
            "• Refresh button re-queries the backend for latest data.",
            "---",
            "Read-only. Review and verification are protected backend operations.",
        ],
        screenshot="23-live-evidence-dashboard.png",
        highlight="Evidence data feeds from the same PostGIS boreholes table used by the analysis engine.",
        narration=(
            "The Evidence Registry tracks borehole provenance and independent review status. "
            "Four counters show total records, boreholes with evidence, awaiting review, and independently verified. "
            "Enter a borehole ID and click Find Evidence to retrieve its record."
        ),
        duration=16,
    ),
    dict(
        title="AI Platform Overview",
        subtitle="Explore VES inversion, XGBoost modelling, drilling marketplace, and admin plane.",
        tag="STEP 14  ·  AI PLATFORM",
        body=[
            "## HydroAI Platform v2.5",
            "• 'Modern AI Groundwater & Borehole Siting'",
            "• Combines: orbital satellite imagery, PostGIS intelligence, 1D VES inversion,",
            "  Open-Meteo rainfall telemetry, and a verified drilling marketplace.",
            "## Three feature cards",
            "• 1D VES & XGBoost Subsurface AI — upload AB/2, rho_a CSVs for 4-layer inversion.",
            "• Verified Drilling Marketplace — match depth, rock, and rig to licensed contractors.",
            "• Django-Style Admin Plane — users, boreholes, faults, quotes, evidence, audit logs.",
            "---",
            "Entry buttons: 'Open Satellite Siting' and 'Open Django-Style Admin'.",
        ],
        screenshot="21-live-ai-hero.png",
        highlight="All modules share the same FastAPI backend — a single /analyze-site endpoint powers the analysis.",
        narration=(
            "The AI Platform page presents the full technology stack. "
            "Three cards cover: 1D VES and XGBoost subsurface AI, the verified drilling marketplace, "
            "and a Django-style admin command plane with full audit logs. "
            "All modules share a single FastAPI backend."
        ),
        duration=16,
    ),
    dict(
        title="Complete Workflow — Summary",
        subtitle="From satellite map to quote request in under five minutes.",
        tag="STEP 15  ·  SUMMARY",
        body=[
            "• Step 01  Open hydroai.app — platform loads with satellite map of Kenya.",
            "• Step 02  Search 'Nairobi, Kenya' — click to pin exact coordinates.",
            "• Step 03  Select water use: Domestic; optionally upload VES CSV.",
            "• Step 04  Read the four groundwater KPIs — 95%, 158–201 m depth, KSh cost range.",
            "• Step 05-08  Explore full report — subsurface, soil, evidence, rainfall tabs.",
            "• Step 09  Browse driller marketplace filtered to Nairobi.",
            "• Step 10  Open Ridgeway Water & Drilling quote modal — set depth 120 m.",
            "• Step 11  Create a customer account to submit the quote.",
            "• Step 12  Sign in on return visits — dashboard tracks requests and permits.",
            "• Step 13  Evidence registry — review borehole provenance data.",
            "• Step 14  AI Platform — VES, XGBoost, and admin modules.",
            "---",
            "All estimates are preliminary — confirm through qualified field investigation.",
        ],
        screenshot=None,
        highlight="HydroAI v2.5 is deployable via Docker Compose in a single command: docker compose up --build",
        narration=(
            "Walkthrough complete. In under five minutes you searched a location, ran the AI analysis, "
            "reviewed the full report, found a licensed driller, and submitted a quote. "
            "All estimates are preliminary indicators — verify through field investigation before drilling. "
            "Thank you for watching."
        ),
        duration=16,
    ),
]

# scale durations to exactly 240 s
RAW = sum(s["duration"] for s in SCENES)
SCALE = 240.0 / RAW
for s in SCENES:
    s["duration"] = max(12, int(s["duration"] * SCALE))
delta = 240 - sum(s["duration"] for s in SCENES)
SCENES[-1]["duration"] += delta
TOTAL = len(SCENES)


# ══════════════════════════════════════════════════════════════════════════════
# VIDEO WITH NARRATION
# ══════════════════════════════════════════════════════════════════════════════
def render_voiced_video() -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg not found.")

    # Target: each scene gets its allotted duration from SCENES["duration"].
    # We generate TTS audio then speed it up with atempo to fit exactly.
    # atempo only accepts 0.5–2.0 per filter; chain two filters for >2×.

    def atempo_chain(speed: float) -> str:
        """Return an ffmpeg audio filter string for the given speed."""
        # atempo range: 0.5–2.0; chain for higher values
        filters = []
        while speed > 2.0:
            filters.append("atempo=2.0")
            speed /= 2.0
        while speed < 0.5:
            filters.append("atempo=0.5")
            speed /= 0.5
        filters.append(f"atempo={speed:.4f}")
        return ",".join(filters)

    with tempfile.TemporaryDirectory(prefix="hydroai-voiced-") as td:
        tmp = Path(td)
        clips: list[Path] = []

        for idx, scene in enumerate(SCENES):
            print(f"  [{idx+1}/{TOTAL}] {scene['title']}")
            ss_key  = scene.get("screenshot")
            ss_path = (SS / ss_key) if ss_key else None

            # 1. render visual frame
            frame = make_slide(idx, TOTAL, scene["title"], scene["subtitle"],
                               scene["body"], ss_path,
                               scene.get("tag", ""), scene.get("highlight"))
            png = tmp / f"slide-{idx:02d}.png"
            frame.save(str(png))

            # 2. generate narration audio via gTTS (mp3 → wav)
            mp3 = tmp / f"narr-{idx:02d}.mp3"
            wav = tmp / f"narr-{idx:02d}.wav"
            wav_fast = tmp / f"narr-fast-{idx:02d}.wav"
            gTTS(scene["narration"], lang="en", slow=False).save(str(mp3))
            subprocess.run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(mp3), str(wav),
            ], check=True)

            # probe natural audio duration
            probe = subprocess.run([
                "ffprobe", "-v", "error", "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1", str(wav),
            ], capture_output=True, text=True)
            nat_audio = float(probe.stdout.strip())

            # target slide duration (from scene config); leave 1 s tail silence
            target = scene["duration"]
            tail   = 1.0
            avail  = target - tail   # audio must fit in this window
            speed  = max(nat_audio / avail, 1.0)   # never slow down, only speed up
            speed  = min(speed, 3.5)               # hard cap at 3.5× (keeps intelligibility)

            atempo = atempo_chain(speed)
            # resample + speed, then pad to full target duration
            af = f"{atempo},apad=whole_dur={target}"

            subprocess.run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(wav),
                "-af", af,
                "-t", str(target),
                str(wav_fast),
            ], check=True)

            # 3. encode clip: loop image for exactly target seconds
            clip = tmp / f"clip-{idx:02d}.mp4"
            subprocess.run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-loop", "1", "-framerate", str(FPS), "-i", str(png),
                "-i", str(wav_fast),
                "-t", str(target),
                "-vf", "scale=1920:1080,format=yuv420p",
                "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                "-c:a", "aac", "-b:a", "128k",
                "-r", str(FPS), "-movflags", "+faststart",
                str(clip),
            ], check=True)
            clips.append(clip)
            print(f"      {target}s target  ·  {nat_audio:.1f}s natural  ·  {speed:.2f}× speed")

        # 4. simple concat (no xfade — keeps audio/video sync clean)
        list_file = tmp / "clips.txt"
        list_file.write_text(
            "\n".join(f"file '{c}'" for c in clips), encoding="utf-8"
        )
        subprocess.run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(list_file),
            "-c:v", "libx264", "-preset", "fast", "-crf", "20",
            "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart", str(OUT_MP4),
        ], check=True)

    print(f"✓ Video → {OUT_MP4}")


# ══════════════════════════════════════════════════════════════════════════════
# POWERPOINT PRESENTATION
# ══════════════════════════════════════════════════════════════════════════════
SLIDE_W = Inches(13.33)   # 16:9 widescreen
SLIDE_H = Inches(7.5)
C_DARK  = RGBColor(0x0b, 0x20, 0x33)
C_TEAL  = RGBColor(0x0d, 0x7a, 0x8a)
C_WHITE = RGBColor(0xff, 0xff, 0xff)
C_LIGHT = RGBColor(0xe8, 0xf4, 0xf7)
C_BODY  = RGBColor(0x1a, 0x3a, 0x4a)
C_SUB   = RGBColor(0x40, 0x70, 0x82)
C_HL    = RGBColor(0x0d, 0x3d, 0x4f)
C_AMBER = RGBColor(0xfe, 0xf3, 0xc7)

def add_text_box(slide, text, left, top, width, height,
                 font_size=12, bold=False, color=C_WHITE,
                 align=PP_ALIGN.LEFT, wrap=True):
    tb = slide.shapes.add_textbox(left, top, width, height)
    tf = tb.text_frame
    tf.word_wrap = wrap
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size = Pt(font_size)
    run.font.bold = bold
    run.font.color.rgb = color
    return tb

def add_rect(slide, left, top, width, height, fill_color, line_color=None, line_width=Pt(0)):
    shape = slide.shapes.add_shape(1, left, top, width, height)  # MSO_SHAPE_TYPE.RECTANGLE
    shape.fill.solid()
    shape.fill.fore_color.rgb = fill_color
    if line_color:
        shape.line.color.rgb = line_color
        shape.line.width = line_width
    else:
        shape.line.fill.background()
    return shape

def ppt_cover(prs: Presentation) -> None:
    slide = prs.slides.add_slide(prs.slide_layouts[6])  # blank
    slide.shapes.title  # may not exist

    # dark background
    add_rect(slide, 0, 0, SLIDE_W, SLIDE_H, C_DARK)

    # gradient-ish top band
    add_rect(slide, 0, 0, SLIDE_W, Inches(2.8), RGBColor(0x0e, 0x52, 0x64))

    # teal accent stripe
    add_rect(slide, 0, Inches(2.8), SLIDE_W, Inches(0.07), C_TEAL)

    # logo circle
    circ = slide.shapes.add_shape(9, Inches(1.0), Inches(0.55), Inches(0.75), Inches(0.75))
    circ.fill.solid(); circ.fill.fore_color.rgb = C_TEAL
    circ.line.fill.background()

    add_text_box(slide, "◉", Inches(1.07), Inches(0.57), Inches(0.6), Inches(0.6),
                 font_size=24, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)

    add_text_box(slide, "HydroAI", Inches(1.9), Inches(0.52), Inches(4), Inches(0.5),
                 font_size=28, bold=True, color=C_WHITE)
    add_text_box(slide, "BOREHOLE SITING PLATFORM", Inches(1.9), Inches(1.0), Inches(5), Inches(0.4),
                 font_size=11, bold=True, color=C_TEAL)

    add_text_box(slide, "Prototype Walkthrough", Inches(1.0), Inches(1.6), Inches(11), Inches(0.9),
                 font_size=42, bold=True, color=C_WHITE)
    add_text_box(slide, "Complete platform tour  ·  From landing page to quote submission",
                 Inches(1.0), Inches(2.3), Inches(11), Inches(0.5),
                 font_size=16, color=RGBColor(0xaa, 0xcc, 0xd4))

    # info table area
    info = [
        ("Platform",    "HydroAI Groundwater & Borehole Siting — v2.5"),
        ("Stack",       "React + Vite  ·  FastAPI  ·  PostGIS  ·  XGBoost"),
        ("Deployment",  "hydroai.app  ·  Docker Compose or Vercel"),
        ("Scenes",      f"{TOTAL} steps  ·  4-minute narrated walkthrough"),
        ("Video",       "hydroai-demo-voiced.mp4  (1920 × 1080  ·  H.264)"),
        ("Purpose",     "Preliminary groundwater planning — requires field verification"),
    ]
    row_h = Inches(0.46)
    base_y = Inches(3.05)
    for i, (k, v) in enumerate(info):
        bg = RGBColor(0x0d, 0x2a, 0x3c) if i % 2 == 0 else RGBColor(0x09, 0x1e, 0x2b)
        add_rect(slide, Inches(1.0), base_y + i * row_h, Inches(11.33), row_h, bg)
        add_text_box(slide, k, Inches(1.1), base_y + i * row_h + Inches(0.05),
                     Inches(2.4), row_h, font_size=10, bold=True, color=C_TEAL)
        add_text_box(slide, v, Inches(3.6), base_y + i * row_h + Inches(0.05),
                     Inches(8.6), row_h, font_size=10, color=C_WHITE)

    add_text_box(slide,
                 "Illustrative interface  ·  Demo provider listings are fictional  ·  "
                 "All estimates require field verification",
                 Inches(1.0), Inches(7.0), Inches(11.33), Inches(0.4),
                 font_size=8, color=RGBColor(0x40, 0x60, 0x70), align=PP_ALIGN.CENTER)


def ppt_scene(prs: Presentation, idx: int, scene: dict) -> None:
    slide = prs.slides.add_slide(prs.slide_layouts[6])

    # ── background ──────────────────────────────────────────────────────────
    add_rect(slide, 0, 0, SLIDE_W, SLIDE_H, RGBColor(0xf0, 0xf5, 0xf8))

    # ── header bar ──────────────────────────────────────────────────────────
    add_rect(slide, 0, 0, SLIDE_W, Inches(1.42), C_DARK)
    add_rect(slide, 0, Inches(1.42), SLIDE_W, Inches(0.065), C_TEAL)

    # logo
    circ = slide.shapes.add_shape(9, Inches(0.3), Inches(0.18), Inches(0.5), Inches(0.5))
    circ.fill.solid(); circ.fill.fore_color.rgb = C_TEAL; circ.line.fill.background()
    add_text_box(slide, "◉", Inches(0.32), Inches(0.19), Inches(0.46), Inches(0.46),
                 font_size=16, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
    add_text_box(slide, "HydroAI", Inches(0.9), Inches(0.17), Inches(2.5), Inches(0.35),
                 font_size=18, bold=True, color=C_WHITE)
    add_text_box(slide, "BOREHOLE SITING", Inches(0.9), Inches(0.52), Inches(2.5), Inches(0.25),
                 font_size=7.5, bold=True, color=C_TEAL)

    # progress bar
    bar_left, bar_top = Inches(8.5), Inches(0.35)
    bar_w_total = Inches(4.5)
    add_rect(slide, bar_left, bar_top, bar_w_total, Inches(0.09), RGBColor(0x1e, 0x4a, 0x5e))
    filled = bar_w_total * (idx + 1) / TOTAL
    if filled > 0:
        add_rect(slide, bar_left, bar_top, filled, Inches(0.09), C_TEAL)
    add_text_box(slide, f"Step {idx+1} of {TOTAL}", Inches(8.5), Inches(0.15), Inches(4.5), Inches(0.25),
                 font_size=8, color=RGBColor(0x8c, 0xc8, 0xd4), align=PP_ALIGN.RIGHT)

    # tag badge
    tag = scene.get("tag", "")
    if tag:
        add_rect(slide, Inches(0.3), Inches(1.52), Inches(3.2), Inches(0.27), C_TEAL)
        add_text_box(slide, tag, Inches(0.35), Inches(1.53), Inches(3.1), Inches(0.25),
                     font_size=7.5, bold=True, color=C_WHITE)

    # title + subtitle
    add_text_box(slide, scene["title"], Inches(0.3), Inches(1.85), Inches(6.0), Inches(0.75),
                 font_size=28, bold=True, color=C_DARK)
    add_text_box(slide, scene["subtitle"], Inches(0.3), Inches(2.6), Inches(6.0), Inches(0.42),
                 font_size=11, color=C_SUB)

    # ── left body text ───────────────────────────────────────────────────────
    left_w = Inches(5.6) if scene.get("screenshot") else Inches(12.5)
    body_top = Inches(3.1)
    body_left = Inches(0.3)
    cur_top = body_top

    for line in scene["body"]:
        if line.startswith("##"):
            tb = slide.shapes.add_textbox(body_left, cur_top, left_w, Inches(0.32))
            tf = tb.text_frame; tf.word_wrap = True
            p = tf.paragraphs[0]
            run = p.add_run()
            run.text = line[2:].strip()
            run.font.size = Pt(9.5); run.font.bold = True
            run.font.color.rgb = C_TEAL
            cur_top += Inches(0.33)
        elif line.startswith("•"):
            tb = slide.shapes.add_textbox(body_left + Inches(0.18), cur_top, left_w - Inches(0.2), Inches(0.28))
            tf = tb.text_frame; tf.word_wrap = True
            p = tf.paragraphs[0]
            p.space_before = Pt(0); p.space_after = Pt(0)
            # bullet dot
            run0 = p.add_run()
            run0.text = "• "
            run0.font.size = Pt(8.5); run0.font.color.rgb = C_TEAL; run0.font.bold = True
            run = p.add_run()
            run.text = line[1:].strip()
            run.font.size = Pt(8.5); run.font.color.rgb = C_BODY
            cur_top += Inches(0.26)
        elif line == "---":
            add_rect(slide, body_left, cur_top + Inches(0.05), left_w * 0.6, Inches(0.01),
                     RGBColor(0xb0, 0xcc, 0xd8))
            cur_top += Inches(0.18)
        elif line:
            tb = slide.shapes.add_textbox(body_left, cur_top, left_w, Inches(0.26))
            tf = tb.text_frame; tf.word_wrap = True
            p = tf.paragraphs[0]
            run = p.add_run()
            run.text = line
            run.font.size = Pt(8.5); run.font.color.rgb = C_BODY
            cur_top += Inches(0.25)
        else:
            cur_top += Inches(0.1)

    # ── highlight box ────────────────────────────────────────────────────────
    hl = scene.get("highlight", "")
    if hl:
        hl_top = max(cur_top + Inches(0.1), Inches(6.65))
        add_rect(slide, body_left, hl_top, left_w, Inches(0.6),
                 RGBColor(0x0d, 0x3d, 0x4f), C_TEAL, Pt(1.5))
        add_text_box(slide, f"Key point:  {hl}", body_left + Inches(0.12), hl_top + Inches(0.05),
                     left_w - Inches(0.2), Inches(0.5),
                     font_size=8, color=RGBColor(0x7d, 0xdf, 0xe8), wrap=True)

    # ── screenshot ───────────────────────────────────────────────────────────
    ss_key = scene.get("screenshot")
    if ss_key:
        ss_path = SS / ss_key
        if ss_path.exists():
            # fit into right panel
            panel_l = Inches(6.1)
            panel_t = Inches(1.52)
            panel_w = Inches(6.9)
            panel_h = Inches(5.8)
            with Image.open(ss_path) as pss:
                nat_w, nat_h = pss.size
            scale = min(panel_w / nat_w, panel_h / nat_h)
            disp_w = nat_w * scale
            disp_h = nat_h * scale
            # border rectangle
            add_rect(slide,
                     panel_l + (panel_w - disp_w) / 2 - Inches(0.03),
                     panel_t + (panel_h - disp_h) / 2 - Inches(0.03),
                     disp_w + Inches(0.06), disp_h + Inches(0.06),
                     C_TEAL)
            slide.shapes.add_picture(
                str(ss_path),
                panel_l + (panel_w - disp_w) / 2,
                panel_t + (panel_h - disp_h) / 2,
                disp_w, disp_h,
            )

    # ── footer ───────────────────────────────────────────────────────────────
    add_rect(slide, 0, Inches(7.22), SLIDE_W, Inches(0.28), C_DARK)
    add_text_box(slide,
                 "HydroAI  ·  Groundwater Borehole Siting  ·  Prototype walkthrough  ·  For planning purposes only",
                 Inches(0.3), Inches(7.24), Inches(10), Inches(0.24),
                 font_size=7, color=RGBColor(0x40, 0x60, 0x70))
    add_text_box(slide, "hydroai.app", Inches(12.3), Inches(7.24), Inches(0.9), Inches(0.24),
                 font_size=7, color=RGBColor(0x40, 0x60, 0x70), align=PP_ALIGN.RIGHT)


def ppt_summary(prs: Presentation) -> None:
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    add_rect(slide, 0, 0, SLIDE_W, SLIDE_H, C_DARK)
    add_rect(slide, 0, 0, SLIDE_W, Inches(0.065), C_TEAL)
    add_rect(slide, 0, Inches(7.44), SLIDE_W, Inches(0.065), C_TEAL)

    add_text_box(slide, "DISCLAIMERS & DATA SOURCES",
                 Inches(0.6), Inches(0.25), Inches(12), Inches(0.4),
                 font_size=10, bold=True, color=C_TEAL)
    add_text_box(slide, "Important notices for all users of this platform",
                 Inches(0.6), Inches(0.65), Inches(12), Inches(0.35),
                 font_size=14, color=RGBColor(0xaa, 0xcc, 0xd4))

    items = [
        ("Estimates",
         "All groundwater figures (potential, depth, water level, yield, cost) are model-derived "
         "indicators for preliminary planning only. Confirm through a qualified hydrogeological "
         "field investigation before any drilling decision."),
        ("Demo data",
         "Marketplace provider listings (Ridgeway Water & Drilling, Deepwell Drillers Co., "
         "Savanna Borehole Services) are fictional sample entries. Real company data is not implied."),
        ("Accounts",
         "Sample names and email addresses shown in sign-up screenshots are fictional and used "
         "for demonstration purposes only."),
        ("Data sources",
         "Rainfall: Open-Meteo (open-meteo.com). Satellite imagery: Esri World Imagery and "
         "OpenStreetMap — follow their attribution requirements. Borehole data: included sample "
         "PostGIS dataset."),
        ("Scope",
         "The analysis accepts a map coordinate — it is a point estimate. It does not perform "
         "high-resolution parcel mapping or regulatory compliance assessment."),
        ("Security",
         "Configure strong credentials and HTTPS before exposing the application publicly. "
         "Add rate limiting and monitoring before production deployment."),
    ]
    base = Inches(1.1)
    row_h = Inches(0.88)
    for i, (k, v) in enumerate(items):
        bg = RGBColor(0x0d, 0x2a, 0x3c) if i % 2 == 0 else RGBColor(0x09, 0x1e, 0x2b)
        add_rect(slide, Inches(0.4), base + i * row_h, Inches(12.53), row_h, bg)
        add_text_box(slide, k, Inches(0.55), base + i * row_h + Inches(0.06),
                     Inches(2.0), row_h, font_size=9.5, bold=True, color=C_TEAL)
        add_text_box(slide, v, Inches(2.7), base + i * row_h + Inches(0.06),
                     Inches(10.1), row_h, font_size=9, color=RGBColor(0xc0, 0xd8, 0xe0), wrap=True)


def build_pptx() -> None:
    prs = Presentation()
    prs.slide_width  = SLIDE_W
    prs.slide_height = SLIDE_H

    # ensure at least one blank layout exists (layout index 6)
    while len(prs.slide_layouts) < 7:
        prs.slide_layouts.add_slide()

    ppt_cover(prs)
    for idx, scene in enumerate(SCENES):
        ppt_scene(prs, idx, scene)
        print(f"  slide {idx+1}/{TOTAL}: {scene['title']}")
    ppt_summary(prs)

    prs.save(str(OUT_PPT))
    print(f"✓ PPTX → {OUT_PPT}")


# ══════════════════════════════════════════════════════════════════════════════
if __name__ == "__main__":
    import sys
    mode = sys.argv[1] if len(sys.argv) > 1 else "both"
    print(f"HydroAI voiced demo generator  ·  mode={mode}  ·  {TOTAL} scenes")
    if mode in ("pptx", "both"):
        print("Building PowerPoint presentation…")
        build_pptx()
    if mode in ("video", "both"):
        print("Rendering voiced video…")
        render_voiced_video()
    print("All done.")
