#!/usr/bin/env python3
"""
HydroAI – 4-minute prototype walkthrough video + PDF documentation.

Outputs:
  artifacts/hydroai-demo-4min.mp4   – 4-minute narrated slide video (1920×1080)
  artifacts/hydroai-demo-guide.pdf  – matching PDF with screenshots and captions
"""
from __future__ import annotations
import os, shutil, subprocess, tempfile, textwrap
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_JUSTIFY
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Image as RLImage,
    HRFlowable, Table, TableStyle, PageBreak,
)

# ── paths ──────────────────────────────────────────────────────────────────────
ROOT   = Path(__file__).resolve().parent
SS     = ROOT / "live-app-screenshots"
OUT_MP4 = ROOT / "hydroai-demo-4min.mp4"
OUT_PDF = ROOT / "hydroai-demo-guide.pdf"

W, H  = 1920, 1080          # video canvas
FPS   = 30
TEAL  = "#0d7a8a"
DARK  = "#0b2033"
WHITE = "#ffffff"
LIGHT = "#e8f4f7"
AMBER = "#fef3c7"
GREEN = "#d1fae5"

# ── colour helpers ─────────────────────────────────────────────────────────────
def hex2rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)

# ── font loading ───────────────────────────────────────────────────────────────
def _font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold
        else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf" if bold
        else "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

# ── slide rendering ────────────────────────────────────────────────────────────
def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font, max_w: int,
               xy: tuple[int,int], fill: str, line_h: int | None = None) -> int:
    """Draw word-wrapped text, return bottom y."""
    words = text.split()
    lines: list[str] = []
    current = ""
    for w in words:
        trial = (current + " " + w).strip()
        bbox = draw.textbbox((0, 0), trial, font=font)
        if bbox[2] - bbox[0] <= max_w:
            current = trial
        else:
            if current:
                lines.append(current)
            current = w
    if current:
        lines.append(current)
    x, y = xy
    lh = line_h or (font.size + 6)
    for line in lines:
        draw.text((x, y), line, font=font, fill=fill)
        y += lh
    return y

def make_slide(
    scene_index: int,
    total: int,
    title: str,
    subtitle: str,
    body_lines: list[str],
    screenshot_path: str | Path | None,
    tag: str = "",
    highlight: str | None = None,
) -> Image.Image:
    img = Image.new("RGB", (W, H), hex2rgb(DARK))
    draw = ImageDraw.Draw(img)

    # gradient header bar (simulate with solid + lighter strip)
    for y in range(140):
        t = y / 140
        r = int(11 + t * 10)
        g = int(32 + t * 50)
        b = int(51 + t * 70)
        draw.line([(0, y), (W, y)], fill=(r, g, b))

    # teal accent line
    draw.rectangle([0, 140, W, 147], fill=hex2rgb(TEAL))

    # logo circle
    draw.ellipse([52, 22, 102, 72], fill=hex2rgb(TEAL))
    draw.text((77, 36), "◉", font=_font(26, True), fill=WHITE, anchor="mm")

    # brand
    draw.text((118, 28), "HydroAI", font=_font(32, True), fill=WHITE)
    draw.text((118, 65), "BOREHOLE SITING  ·  PROTOTYPE WALKTHROUGH", font=_font(13), fill="#8cc8d4")

    # scene counter + progress
    pct = (scene_index + 1) / total
    bar_x, bar_y, bar_w, bar_h = W - 420, 44, 380, 10
    draw.rounded_rectangle([bar_x, bar_y, bar_x + bar_w, bar_y + bar_h], radius=5, fill="#1e4a5e")
    fill_w = int(bar_w * pct)
    if fill_w > 0:
        draw.rounded_rectangle([bar_x, bar_y, bar_x + fill_w, bar_y + bar_h], radius=5, fill=hex2rgb(TEAL))
    draw.text((bar_x, bar_y - 20), f"Step {scene_index + 1} of {total}", font=_font(14), fill="#8cc8d4")

    # tag badge
    if tag:
        tbbox = draw.textbbox((0,0), tag, font=_font(13, True))
        tw = tbbox[2] - tbbox[0] + 24
        draw.rounded_rectangle([52, 158, 52 + tw, 185], radius=6, fill=hex2rgb(TEAL))
        draw.text((52 + 12, 162), tag, font=_font(13, True), fill=WHITE)

    # title
    draw.text((52, 198), title, font=_font(48, True), fill=WHITE)
    draw.text((52, 258), subtitle, font=_font(22), fill="#aaccd4")

    # body text area – left column
    body_x, body_y = 52, 310
    body_max_w = 740 if screenshot_path else W - 100

    for line in body_lines:
        if line.startswith("##"):
            heading = line[2:].strip()
            draw.text((body_x, body_y), heading, font=_font(20, True), fill=hex2rgb(TEAL))
            body_y += 36
        elif line.startswith("•"):
            bullet_text = line[1:].strip()
            draw.ellipse([body_x, body_y + 7, body_x + 8, body_y + 15], fill=hex2rgb(TEAL))
            body_y = _wrap_text(draw, bullet_text, _font(18), body_max_w - 30,
                                (body_x + 20, body_y), "#c8dde6", 28)
            body_y += 4
        elif line == "---":
            draw.line([(body_x, body_y + 6), (body_x + body_max_w - 40, body_y + 6)],
                      fill="#1e4a5e", width=1)
            body_y += 20
        elif line:
            body_y = _wrap_text(draw, line, _font(18), body_max_w,
                                (body_x, body_y), "#c8dde6", 28)
            body_y += 6
        else:
            body_y += 16

    # highlight box
    if highlight:
        hbox_y = max(body_y + 10, 820)
        hbox_y = min(hbox_y, 860)
        draw.rounded_rectangle([52, hbox_y, 760, hbox_y + 60], radius=8,
                               fill=hex2rgb("#0d3d4f"), outline=hex2rgb(TEAL), width=2)
        _wrap_text(draw, highlight, _font(16), 680, (72, hbox_y + 12), "#7ddfe8", 24)

    # screenshot – right column
    if screenshot_path:
        ss_path = Path(screenshot_path)
        if ss_path.exists():
            ss_img = Image.open(ss_path).convert("RGB")
            # fit into right panel 1060×800 at x=820
            panel_w, panel_h = 1060, 800
            ss_img.thumbnail((panel_w, panel_h), Image.LANCZOS)
            sw, sh = ss_img.size
            sx = 820 + (panel_w - sw) // 2
            sy = 155 + (panel_h - sh) // 2
            # shadow
            shadow = Image.new("RGBA", (sw + 16, sh + 16), (0, 0, 0, 0))
            sdraw = ImageDraw.Draw(shadow)
            sdraw.rounded_rectangle([8, 8, sw + 16, sh + 16], radius=14, fill=(0, 0, 0, 100))
            img.paste(shadow.convert("RGB"), (sx - 4, sy + 4), mask=shadow.split()[3])
            # border
            border = Image.new("RGB", (sw + 4, sh + 4), hex2rgb(TEAL))
            img.paste(border, (sx - 2, sy - 2))
            img.paste(ss_img, (sx, sy))

    # footer
    draw.rectangle([0, H - 44, W, H], fill=hex2rgb("#07141e"))
    draw.text((52, H - 28), "HydroAI  ·  Groundwater Borehole Siting Platform  ·  Prototype walkthrough  ·  For planning purposes only",
              font=_font(13), fill="#3d6070")
    draw.text((W - 52, H - 28), "hydroai.app", font=_font(13), fill="#3d6070", anchor="ra")

    return img


# ── scene definitions ──────────────────────────────────────────────────────────
# Each scene: title, subtitle, tag, body_lines, screenshot, highlight, duration_s
SCENES: list[dict] = [
    # 1 ─ Launch
    dict(
        title="Launch HydroAI",
        subtitle="Open the site at hydroai.app — the platform loads instantly.",
        tag="STEP 01  ·  HOME",
        body=[
            "## What you see on arrival",
            "• The HydroAI Borehole Siting header with version badge: HydroAI v2.5 — Satellite & Subsurface AI Active.",
            "• Five navigation tabs: Site analysis · Customer · Driller portal · Evidence registry · AI Platform.",
            "• A 'Welcome to HydroAI' panel with Sign in / Sign up buttons.",
            "• Below the tabs, the groundwater intelligence section begins with 'New Site Assessment'.",
            "• The right half of the screen is a live Esri satellite map of the selected region.",
            "---",
            "The map already shows Nairobi, Kenya with a blue location pin and the Site Selection Active overlay.",
        ],
        screenshot="01-live-home.png",
        highlight="All five platform modules are accessible from the top navigation without signing in.",
        duration=24,
    ),
    # 2 ─ Location search
    dict(
        title="Search for a Location",
        subtitle="Type a place name or click the satellite map to set your assessment point.",
        tag="STEP 02  ·  LOCATION",
        body=[
            "## Find an Area panel",
            "• The search box accepts any town, area, landmark, or lake name.",
            "• Typing 'Nairobi, Kenya' and clicking Find zooms the map and sets the region.",
            "## Assessment location coordinates",
            "• LATITUDE  –1.2921   LONGITUDE  36.8219 appear below the search box.",
            "• A small note confirms: 'Coordinates update with your selected map location.'",
            "• The satellite map updates its blue pin to the exact clicked point.",
            "---",
            "You can click anywhere directly on the map — the coordinates update live.",
        ],
        screenshot="02-live-location.png",
        highlight="Nominatim (OpenStreetMap) powers the place search; clicking the map sets sub-metre precision.",
        duration=24,
    ),
    # 3 ─ Configuration
    dict(
        title="Configure the Assessment",
        subtitle="Set water use type and optionally attach a VES geophysical CSV.",
        tag="STEP 03  ·  CONFIGURATION",
        body=[
            "## Water requirements section",
            "• The dropdown 'Intended water use' offers Domestic / Household, Irrigation, or Commercial.",
            "• A notice clarifies the analysis is a point estimate, not a high-resolution parcel map.",
            "## Geophysical survey (optional)",
            "• If you have a Vertical Electrical Sounding (VES) field survey, upload its CSV here.",
            "• Expected format: ab2 and rho_a numeric columns (see sample_ves.csv).",
            "• The API will automatically run a 1D VES inversion to refine subsurface layer depths.",
            "---",
            "Click 'Analyze borehole site' to run the full AI assessment.",
        ],
        screenshot="03-live-site-configuration.png",
        highlight="Without a VES file the platform uses PostGIS boreholes, terrain, and rainfall as sole inputs.",
        duration=24,
    ),
    # 4 ─ Analysis overview
    dict(
        title="Site Assessment Overview",
        subtitle="Four key groundwater indicators appear immediately after analysis.",
        tag="STEP 04  ·  RESULTS",
        body=[
            "## Groundwater Indicators panel",
            "• INDICATIVE WATER POTENTIAL — 95% (model-derived, not a calibrated success probability).",
            "• ESTIMATED BOREHOLE DEPTH — 158–201 m indicative drilling depth range.",
            "• STATIC WATER LEVEL — 66.4 m estimated below ground level.",
            "• ESTIMATED YIELD — 5.5–9.6 m³/h (cubic metres per hour).",
            "## Cost estimate",
            "• ESTIMATED DRILLING & EQUIPPING COST: KSh 1,185,000 – 1,909,500",
            "• Indicative Kenyan Shillings range; actual quotes depend on site conditions.",
            "---",
            "All figures are tagged 'Indicative estimates' and require field verification.",
        ],
        screenshot="04-live-analysis-overview.png",
        highlight="The XGBoost model uses PostGIS boreholes, water bodies, slope, and rainfall to produce these figures.",
        duration=24,
    ),
    # 5 ─ Full report tabs
    dict(
        title="Full Report Tabs",
        subtitle="Navigate Well & Summary · Subsurface & VES · Soil & Drilling · Rainfall & Evidence.",
        tag="STEP 05  ·  FULL REPORT",
        body=[
            "## Report header",
            "• Title: 'Borehole Site & Water Analysis' with coordinate and site-type badges.",
            "• Site type detected: Land borehole site · Inland / Terrestrial Ground.",
            "## Four report tabs",
            "• Well & Summary — headline KPIs and actionable guidance.",
            "• Subsurface & VES — 1D geological profile and VES layer inversion.",
            "• Soil & Drilling — ground material, excavation risk, drilling method guidance.",
            "• Rainfall & Evidence — rainfall outlook and data-source transparency.",
            "---",
            "Click 'Full Report' at the bottom of the overview to expand all tabs.",
        ],
        screenshot="08-live-full-report.png",
        highlight="Each tab is independently scrollable; the satellite map remains visible on the right throughout.",
        duration=24,
    ),
    # 6 ─ Subsurface
    dict(
        title="Subsurface Intelligence",
        subtitle="Inspect the conceptual geological profile interpreted from VES and PostGIS data.",
        tag="STEP 06  ·  SUBSURFACE & VES",
        body=[
            "## Geological Subsurface Profile",
            "• The Subsurface & VES tab shows interpreted soil/rock layers from surface to aquifer.",
            "## Layer 01 — Surface zone",
            "• 0 m to ~66.4 m below ground: Topsoil & Vadose (Unsaturated) zone.",
            "• Context note: Nearest Fault is 4,564 m away.",
            "• Nearby Boreholes: 4 found (100% success rate, median depth 177.5 m).",
            "## Data sources listed",
            "• PostGIS water_bodies · Land Surface Classification",
            "• Open-Meteo 30d Rain & ET0 · Historical Archive (60d)",
            "• Terrain slope model · PostGIS fault_lines · PostGIS boreholes",
            "---",
            "Engine: Unvalidated heuristic estimate — not a calibrated probability.",
        ],
        screenshot="05-live-subsurface.png",
        highlight="When a VES CSV is uploaded, the API adds a 4-layer inversion result to this section.",
        duration=24,
    ),
    # 7 ─ Soil & drilling
    dict(
        title="Soil & Drilling Intelligence",
        subtitle="Understand ground material, excavation risk, and recommended drilling method.",
        tag="STEP 07  ·  SOIL & DRILLING",
        body=[
            "## Three drilling intelligence cards",
            "• 01 DOMINANT GROUND MATERIAL — Reddish-Brown Lateritic Loam & Weathered Saprolite.",
            "  Moderate terrain slope (3.22°) with workable topsoil/regolith.",
            "• 02 MANUAL EXCAVATION — Not Recommended / High Risk (Deep Water or Hard Strata).",
            "  Estimated static water level ~66.4 m; target borehole depth 158–201 m.",
            "• 03 ROCK & BOULDER HINDRANCE — Low-to-Moderate Shallow Rock (Deeper Rock Likely).",
            "  Top few metres may be unconsolidated soil.",
            "---",
            "DTH Air Hammer and Rotary methods are recommended for this profile.",
        ],
        screenshot="06-live-drilling.png",
        highlight="These cards directly inform the driller selection — depth and rock class filter the marketplace.",
        duration=24,
    ),
    # 8 ─ Evidence & quality
    dict(
        title="Assessment Quality & Evidence",
        subtitle="See exactly which data sources contributed to the analysis — full transparency.",
        tag="STEP 08  ·  EVIDENCE",
        body=[
            "## Report Transparency panel",
            "• Data score: 7 of 8 data sections available for this site.",
            "• Progress bar shows overall data coverage visually.",
            "## Data section status",
            "• ✓ Site coordinates · ✓ Water-body assessment · ✓ Terrain & spatial context",
            "• ✓ Soil & drilling assessment · ✓ Geological interpretation",
            "• ✓ Rainfall information · ✓ Water-quality alerts",
            "• — VES survey interpretation: Unavailable (no CSV uploaded)",
            "## Reported data sources",
            "• PostGIS water_bodies · Land Surface Classification",
            "• Open-Meteo 14d Forecast · 30d Rain & ET0 · Historical Archive",
        ],
        screenshot="07-live-evidence.png",
        highlight="Every analysis result links to a named data source — no black-box outputs.",
        duration=24,
    ),
    # 9 ─ Marketplace
    dict(
        title="Find a Driller",
        subtitle="Browse WRA-licensed drilling companies near your site and compare rates.",
        tag="STEP 09  ·  MARKETPLACE",
        body=[
            "## Drilling Companies panel (Demo listings)",
            "• Section header: 'Find a driller for your site'",
            "• Search bar filters by driller name, county, or rig type.",
            "• Sort dropdown: Recommended / Price / Rating.",
            "## First listing — Ridgeway Water & Drilling",
            "• Service areas: Nairobi · Kiambu · Machakos",
            "• Rate: KSh 5,900 / m  ·  Rating ★ 4.9 (38 reviews)",
            "• Methods: DTH Air Hammer & Mud Rotary (up to 300 m)",
            "• Badges: WRA Licensed · NCA Registered · Taking bookings",
            "• Button: 'Request a quote' — opens the itemized quote modal.",
            "---",
            "Additional listings: Deepwell Drillers Co. (KSh 6,500/m) · Savanna Borehole Services (KSh 5,200/m).",
        ],
        screenshot="09-live-marketplace.png",
        highlight="Provider listings are demo/sample data; real company records are linked once marketplace storage is live.",
        duration=24,
    ),
    # 10 ─ Quote form
    dict(
        title="Request an Itemized Quote",
        subtitle="Complete the quote modal — depth, water use, survey support, terrain notes.",
        tag="STEP 10  ·  QUOTE REQUEST",
        body=[
            "## Itemized Quote Request modal",
            "• Header: 'ITEMIZED QUOTE REQUEST — Ridgeway Water & Drilling'",
            "• Site area: Nairobi, Kenya  ·  Base rate: KSh 5,900 / m",
            "## Form fields",
            "• Target borehole depth (meters) — pre-filled: 120",
            "• Intended water use — pre-filled: Domestic / Household",
            "• Checkbox: Include Hydrogeological Survey & WRA/NEMA permit support ☑",
            "• Site access / terrain notes (optional) — free text",
            "## Estimated cost shown live",
            "• Bottom of the modal shows the indicative drilling estimate in KSh.",
            "• Confirm the form and click 'Send quote request'.",
            "---",
            "Submitting the form requires a HydroAI customer account — the sign-up prompt appears next.",
        ],
        screenshot="10-live-quote-context.png",
        highlight="The depth and water-use fields are carried forward from the site analysis — no double entry.",
        duration=24,
    ),
    # 11 ─ Sign up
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
            "• Account type — dropdown: Customer  (or Drilling provider)",
            "• Email address — email input",
            "• Password — minimum 12 characters required",
            "---",
            "After creating the account, your quote request is submitted automatically.",
            "If you already have an account, tap 'Sign in' — a separate 'Welcome back' modal appears with email + password fields.",
        ],
        screenshot="12-live-signup-form.png",
        highlight="Account records are stored in PostgreSQL; sessions use an HttpOnly SameSite=Lax cookie.",
        duration=24,
    ),
    # 12 ─ Sign in
    dict(
        title="Sign In — Returning Users",
        subtitle="Existing customers sign in with email and password to reach their dashboard.",
        tag="STEP 12  ·  SIGN IN",
        body=[
            "## Welcome back modal",
            "• Title: 'Welcome back'",
            "• Tagline: 'Sign in to continue to your customer or driller dashboard.'",
            "## Form fields",
            "• Email address",
            "• Password",
            "• 'Sign in' button (teal, full width)",
            "• Below: 'New to HydroAI? Sign up' link  ·  'Cancel' link",
            "---",
            "On successful sign-in the modal closes and your name appears in the top navigation bar.",
            "The Customer or Driller portal tab activates depending on your account type.",
        ],
        screenshot="13-live-customer-signin.png",
        highlight="Session lifetime is 168 hours (7 days) by default — configurable via HYDROAI_SESSION_TTL_HOURS.",
        duration=24,
    ),
    # 13 ─ Evidence registry
    dict(
        title="Evidence Registry",
        subtitle="Browse borehole evidence, provenance records, and independent review status.",
        tag="STEP 13  ·  EVIDENCE REGISTRY",
        body=[
            "## Borehole Evidence Registry",
            "• Tagline: 'Evidence provenance, source records and independent review.'",
            "## Summary counters",
            "• Total evidence records · Boreholes with evidence",
            "• Awaiting review · Independently verified",
            "## Find evidence by borehole",
            "• Enter a borehole database ID and click 'Find evidence' to retrieve its record.",
            "• A Refresh button re-queries the backend for the latest data.",
            "---",
            "This registry is read-only. Evidence review and verification are protected backend operations.",
            "Review status does not automatically certify borehole outcome or site suitability.",
        ],
        screenshot="23-live-evidence-dashboard.png",
        highlight="Evidence data feeds from the same PostGIS boreholes table used by the site analysis engine.",
        duration=24,
    ),
    # 14 ─ AI Platform
    dict(
        title="AI Platform Overview",
        subtitle="Explore the full AI capability stack — VES inversion, XGBoost, drilling marketplace.",
        tag="STEP 14  ·  AI PLATFORM",
        body=[
            "## HydroAI Platform v2.5 hero section",
            "• Title: 'Modern AI Groundwater & Borehole Siting'",
            "• Combines: orbital satellite imagery, PostGIS borehole & fault-line intelligence,",
            "  1D VES inversion, Open-Meteo rainfall telemetry, and a verified drilling marketplace.",
            "## Three feature cards",
            "• 1D VES & XGBoost Subsurface AI — upload AB/2, rho_a CSVs for automated 4-layer",
            "  geophysical inversion fused with trained XGBoost feasibility modeling.",
            "• Verified Drilling Marketplace — match target depth, rock hardness, and rig requirements",
            "  with licensed Kenyan drilling contractors and track live quote requests.",
            "• Django-Style Admin Command Plane — full control over users, boreholes, fault lines,",
            "  providers, quote requests, evidence verification, AI settings, and audit logs.",
            "---",
            "Two entry buttons: 'Open Satellite Siting' and 'Open Django-Style Admin'.",
        ],
        screenshot="21-live-ai-hero.png",
        highlight="All three modules share the same FastAPI backend — a single /analyze-site endpoint powers the analysis.",
        duration=24,
    ),
    # 15 ─ Wrap up
    dict(
        title="Complete Workflow — Summary",
        subtitle="From satellite map to quote request in under five minutes.",
        tag="STEP 15  ·  SUMMARY",
        body=[
            "## Full journey recap",
            "• Step 01  Open hydroai.app — platform loads with satellite map of Kenya.",
            "• Step 02  Search 'Nairobi, Kenya' — click to pin exact coordinates.",
            "• Step 03  Select water use: Domestic / Household; optionally upload VES CSV.",
            "• Step 04  Read the four groundwater KPIs — 95% potential, 158–201 m depth.",
            "• Step 05-08  Explore the full report tabs — subsurface, soil, evidence, rainfall.",
            "• Step 09  Browse the driller marketplace filtered to Nairobi.",
            "• Step 10  Open the Ridgeway Water & Drilling quote modal — set depth 120 m.",
            "• Step 11  Create a customer account (or sign in) to submit the quote.",
            "• Step 12  Customer dashboard shows the pending request and permitting checklist.",
            "• Step 13  Evidence registry — review borehole provenance data.",
            "• Step 14  AI Platform page — explore VES, XGBoost, and admin modules.",
            "---",
            "All estimates are preliminary — confirm through qualified field investigation.",
        ],
        screenshot=None,
        highlight="HydroAI v2.5 is live at hydroai.app — open source, deployable via Docker Compose in one command.",
        duration=24,
    ),
]

# ── compute total duration → target 240 s (4 min) ─────────────────────────────
RAW_TOTAL = sum(s["duration"] for s in SCENES)
SCALE = 240.0 / RAW_TOTAL
for s in SCENES:
    s["duration"] = max(12, int(s["duration"] * SCALE))
# fix rounding to exactly 240 s
delta = 240 - sum(s["duration"] for s in SCENES)
SCENES[-1]["duration"] += delta

TOTAL_SCENES = len(SCENES)


# ── video generation ───────────────────────────────────────────────────────────
def render_video() -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg not found — install it and retry.")

    with tempfile.TemporaryDirectory(prefix="hydroai-v2-") as td:
        tmp = Path(td)
        clips: list[Path] = []

        for idx, scene in enumerate(SCENES):
            ss_key = scene.get("screenshot")
            ss_path = (SS / ss_key) if ss_key else None
            frame = make_slide(
                scene_index=idx,
                total=TOTAL_SCENES,
                title=scene["title"],
                subtitle=scene["subtitle"],
                body_lines=scene["body"],
                screenshot_path=ss_path,
                tag=scene.get("tag", ""),
                highlight=scene.get("highlight"),
            )
            png = tmp / f"slide-{idx:02d}.png"
            frame.save(str(png))
            clip = tmp / f"clip-{idx:02d}.mp4"
            dur = scene["duration"]
            subprocess.run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-loop", "1", "-framerate", str(FPS), "-i", str(png),
                "-t", str(dur), "-vf", "scale=1920:1080,format=yuv420p",
                "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "20",
                "-r", str(FPS), "-movflags", "+faststart", str(clip),
            ], check=True)
            clips.append(clip)
            print(f"  rendered scene {idx+1}/{TOTAL_SCENES}: {scene['title']} ({dur}s)")

        # concat with crossfade
        fade = 0.4
        inputs = []
        filter_parts = []
        for c in clips:
            inputs += ["-i", str(c)]
        prior = "[0:v]"
        for i in range(1, len(clips)):
            offset = sum(SCENES[j]["duration"] for j in range(i)) - fade * i
            out_label = f"[v{i}]"
            filter_parts.append(
                f"{prior}[{i}:v]xfade=transition=fade:duration={fade}:offset={offset:.2f}{out_label}"
            )
            prior = out_label

        subprocess.run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            *inputs,
            "-filter_complex", ";".join(filter_parts),
            "-map", prior,
            "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "20",
            "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-movflags", "+faststart", str(OUT_MP4),
        ], check=True)
    print(f"✓ Video → {OUT_MP4}")


# ── PDF generation ─────────────────────────────────────────────────────────────
PAGE_W, PAGE_H = A4   # 595.27 × 841.89 pt
MARGIN = 18 * mm

def build_pdf() -> None:
    doc = SimpleDocTemplate(
        str(OUT_PDF),
        pagesize=A4,
        leftMargin=MARGIN, rightMargin=MARGIN,
        topMargin=MARGIN, bottomMargin=MARGIN,
        title="HydroAI – Prototype Walkthrough Guide",
        author="HydroAI",
        subject="Full platform walkthrough from launch to quote submission",
    )

    styles = getSampleStyleSheet()
    # custom styles
    cover_title = ParagraphStyle("CoverTitle", parent=styles["Title"],
                                  fontSize=28, leading=34, textColor=colors.HexColor("#0b2033"),
                                  spaceAfter=6)
    cover_sub   = ParagraphStyle("CoverSub", parent=styles["Normal"],
                                  fontSize=13, leading=18, textColor=colors.HexColor("#0d7a8a"),
                                  spaceAfter=4)
    cover_body  = ParagraphStyle("CoverBody", parent=styles["Normal"],
                                  fontSize=10, leading=15, textColor=colors.HexColor("#2c4a5e"),
                                  spaceAfter=3)
    step_tag    = ParagraphStyle("StepTag", parent=styles["Normal"],
                                  fontSize=8, leading=11, textColor=colors.HexColor("#0d7a8a"),
                                  fontName="Helvetica-Bold", spaceBefore=14, spaceAfter=2)
    step_title  = ParagraphStyle("StepTitle", parent=styles["Heading2"],
                                  fontSize=16, leading=20, textColor=colors.HexColor("#0b2033"),
                                  spaceAfter=3)
    step_sub    = ParagraphStyle("StepSub", parent=styles["Normal"],
                                  fontSize=10, leading=14, textColor=colors.HexColor("#427080"),
                                  spaceAfter=6, fontName="Helvetica-Oblique")
    body_text   = ParagraphStyle("BodyText", parent=styles["Normal"],
                                  fontSize=9, leading=13, textColor=colors.HexColor("#2c3e50"),
                                  spaceAfter=3, leftIndent=0)
    bullet_text = ParagraphStyle("BulletText", parent=styles["Normal"],
                                  fontSize=9, leading=13, textColor=colors.HexColor("#2c3e50"),
                                  leftIndent=14, spaceAfter=2, bulletIndent=4)
    section_hd  = ParagraphStyle("SectionHd", parent=styles["Normal"],
                                  fontSize=9, leading=12, textColor=colors.HexColor("#0d7a8a"),
                                  fontName="Helvetica-Bold", spaceBefore=6, spaceAfter=2)
    highlight_s = ParagraphStyle("Highlight", parent=styles["Normal"],
                                  fontSize=8.5, leading=12, textColor=colors.HexColor("#0b4a5a"),
                                  backColor=colors.HexColor("#e0f4f8"),
                                  leftIndent=8, rightIndent=8, spaceBefore=6, spaceAfter=2,
                                  borderPad=4)
    footer_note = ParagraphStyle("Footer", parent=styles["Normal"],
                                  fontSize=7.5, leading=11, textColor=colors.HexColor("#7a9aaa"))

    story = []
    content_w = PAGE_W - 2 * MARGIN

    # ── cover page ─────────────────────────────────────────────────────────────
    story.append(Spacer(1, 10*mm))
    # teal header bar (use a 1-cell table as a coloured block)
    hdr_data = [[ Paragraph(
        "<font color='#ffffff'><b>HydroAI  ·  BOREHOLE SITING PLATFORM</b></font>",
        ParagraphStyle("hdr", fontSize=11, leading=14, textColor=colors.white)
    )]]
    hdr_tbl = Table(hdr_data, colWidths=[content_w], rowHeights=[22*mm])
    hdr_tbl.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,-1), colors.HexColor("#0b2033")),
        ("LEFTPADDING",  (0,0), (-1,-1), 10),
        ("VALIGN", (0,0), (-1,-1), "MIDDLE"),
        ("ROUNDEDCORNERS", [6]),
    ]))
    story.append(hdr_tbl)
    story.append(Spacer(1, 8*mm))

    story.append(Paragraph("Prototype Walkthrough Guide", cover_title))
    story.append(Paragraph("Complete platform tour — from landing page to quote submission", cover_sub))
    story.append(HRFlowable(width=content_w, thickness=2, color=colors.HexColor("#0d7a8a"), spaceAfter=8))

    cover_info = [
        ("Platform", "HydroAI Groundwater & Borehole Siting — v2.5"),
        ("Deployment", "hydroai.app  ·  Docker Compose or Vercel"),
        ("Stack", "React + Vite frontend  ·  FastAPI backend  ·  PostGIS database"),
        ("AI Engine", "XGBoost feasibility model + 1D VES inversion + heuristic estimator"),
        ("Sections covered", f"{TOTAL_SCENES} steps  ·  approx. 4 minutes total runtime"),
        ("Purpose", "Preliminary groundwater planning — not a substitute for field investigation"),
        ("Video file", "hydroai-demo-4min.mp4  (this document)"),
    ]
    ci_data = [[Paragraph(f"<b>{k}</b>", cover_body), Paragraph(v, cover_body)]
               for k, v in cover_info]
    ci_tbl = Table(ci_data, colWidths=[42*mm, content_w - 44*mm])
    ci_tbl.setStyle(TableStyle([
        ("VALIGN", (0,0), (-1,-1), "TOP"),
        ("ROWBACKGROUNDS", (0,0), (-1,-1), [colors.HexColor("#f0f8fa"), colors.white]),
        ("LEFTPADDING",  (0,0), (-1,-1), 6),
        ("RIGHTPADDING", (0,0), (-1,-1), 4),
        ("TOPPADDING",   (0,0), (-1,-1), 4),
        ("BOTTOMPADDING",(0,0), (-1,-1), 4),
        ("LINEBELOW", (0,-1), (-1,-1), 0.5, colors.HexColor("#b0cdd8")),
    ]))
    story.append(ci_tbl)
    story.append(Spacer(1, 6*mm))

    story.append(Paragraph(
        "This document accompanies the prototype walkthrough video and contains exact screenshots "
        "from the live application, with step-by-step explanations of every screen. "
        "All estimates shown are model-generated indicators for preliminary planning only. "
        "Demo marketplace listings and account names are fictional.",
        cover_body
    ))
    story.append(PageBreak())

    # ── one page per scene ────────────────────────────────────────────────────
    for idx, scene in enumerate(SCENES):
        story.append(Paragraph(scene.get("tag", f"STEP {idx+1:02d}"), step_tag))
        story.append(Paragraph(scene["title"], step_title))
        story.append(Paragraph(scene["subtitle"], step_sub))
        story.append(HRFlowable(width=content_w, thickness=0.5,
                                color=colors.HexColor("#b0ccd8"), spaceAfter=4))

        # screenshot if available
        ss_key = scene.get("screenshot")
        if ss_key:
            ss_path = SS / ss_key
            if ss_path.exists():
                # measure natural dims
                from PIL import Image as PILImage
                with PILImage.open(ss_path) as pss:
                    nat_w, nat_h = pss.size
                # scale to fit available width, cap height at 70 mm
                max_img_w = content_w
                max_img_h = 70 * mm
                scale = min(max_img_w / nat_w, max_img_h / nat_h)
                disp_w = nat_w * scale
                disp_h = nat_h * scale
                story.append(RLImage(str(ss_path), width=disp_w, height=disp_h))
                story.append(Spacer(1, 2*mm))

        # body text
        for line in scene["body"]:
            if line.startswith("##"):
                story.append(Paragraph(line[2:].strip(), section_hd))
            elif line.startswith("•"):
                story.append(Paragraph(line[1:].strip(), bullet_text,
                                       bulletText="•"))
            elif line == "---":
                story.append(HRFlowable(width=content_w * 0.5, thickness=0.4,
                                        color=colors.HexColor("#c8dde6"),
                                        spaceAfter=3, spaceBefore=4))
            elif line:
                story.append(Paragraph(line, body_text))
            else:
                story.append(Spacer(1, 3))

        # highlight
        hl = scene.get("highlight")
        if hl:
            story.append(Spacer(1, 2*mm))
            hl_data = [[Paragraph(f"<b>Key point:</b>  {hl}", highlight_s)]]
            hl_tbl = Table(hl_data, colWidths=[content_w])
            hl_tbl.setStyle(TableStyle([
                ("BACKGROUND", (0,0), (-1,-1), colors.HexColor("#e0f4f8")),
                ("LINEAFTER",  (0,0), (0,-1), 3, colors.HexColor("#0d7a8a")),
                ("LEFTPADDING",  (0,0), (-1,-1), 8),
                ("RIGHTPADDING", (0,0), (-1,-1), 6),
                ("TOPPADDING",   (0,0), (-1,-1), 5),
                ("BOTTOMPADDING",(0,0), (-1,-1), 5),
            ]))
            story.append(hl_tbl)

        # timing note
        story.append(Spacer(1, 2*mm))
        story.append(Paragraph(
            f"Video timestamp: step {idx+1} of {TOTAL_SCENES}  ·  "
            f"slide duration {scene['duration']} s  ·  "
            f"cumulative {sum(SCENES[j]['duration'] for j in range(idx+1))} s",
            footer_note
        ))

        if idx < TOTAL_SCENES - 1:
            story.append(PageBreak())

    # final disclaimer
    story.append(PageBreak())
    story.append(Spacer(1, 10*mm))
    story.append(Paragraph("Disclaimers & Data Sources", step_title))
    story.append(HRFlowable(width=content_w, thickness=1, color=colors.HexColor("#0d7a8a"), spaceAfter=6))
    disclaimers = [
        "All groundwater estimates (water potential, drilling depth, static water level, yield, cost) "
        "are model-derived indicators for preliminary planning only and must be verified by a "
        "qualified hydrogeologist through field investigation before any drilling decision is made.",
        "Demo marketplace provider listings (Ridgeway Water & Drilling, Deepwell Drillers Co., "
        "Savanna Borehole Services) are fictional sample entries. Real company data is not implied.",
        "Sample account names and email addresses shown in sign-up screenshots are fictional and "
        "used for demonstration purposes only.",
        "Rainfall data sourced from Open-Meteo (open-meteo.com) under their free-tier terms. "
        "Satellite imagery from Esri World Imagery and OpenStreetMap — follow their attribution requirements.",
        "The HydroAI analysis API is intended for land-based borehole siting at a point coordinate. "
        "It does not perform high-resolution parcel mapping or regulatory compliance assessment.",
        "Configure strong credentials and HTTPS before exposing the application publicly. "
        "The analysis API is public by default; add rate limiting and operational monitoring "
        "before production deployment.",
    ]
    for d in disclaimers:
        story.append(Paragraph(d, body_text))
        story.append(Spacer(1, 3))

    doc.build(story)
    print(f"✓ PDF  → {OUT_PDF}")


# ── entry point ────────────────────────────────────────────────────────────────
if __name__ == "__main__":
    import sys
    mode = sys.argv[1] if len(sys.argv) > 1 else "both"
    print(f"HydroAI demo generator  ·  mode={mode}")
    print(f"Scenes: {TOTAL_SCENES}  ·  Total video duration: {sum(s['duration'] for s in SCENES)} s")
    if mode in ("video", "both"):
        print("Rendering video frames and encoding…")
        render_video()
    if mode in ("pdf", "both"):
        print("Building PDF…")
        build_pdf()
    print("Done.")
