#!/usr/bin/env python3
"""Generate a self-contained, illustrated HydroAI customer-journey prototype video."""

from __future__ import annotations

import html
import shutil
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "hydroai-prototype-demo.mp4"
WIDTH = 1280
HEIGHT = 720
FPS = 30
SCENE_SECONDS = 4


def text(x: int, y: int, value: str, size: int = 16, color: str = "#183047",
         weight: int = 400, anchor: str = "start") -> str:
    return (
        f'<text x="{x}" y="{y}" fill="{color}" font-family="DejaVu Sans, sans-serif" '
        f'font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">'
        f"{html.escape(value)}</text>"
    )


def rect(x: int, y: int, width: int, height: int, fill: str,
         radius: int = 10, stroke: str = "none") -> str:
    return (
        f'<rect x="{x}" y="{y}" width="{width}" height="{height}" rx="{radius}" '
        f'fill="{fill}" stroke="{stroke}"/>'
    )


def button(x: int, y: int, width: int, label: str, fill: str,
           color: str = "#ffffff") -> str:
    return rect(x, y, width, 34, fill, 8) + text(x + width // 2, y + 22, label, 12, color, 700, "middle")


def map_art(x: int, y: int, width: int, height: int) -> str:
    roads = [
        f'<path d="M{x-20} {y+height*.24} Q{x+width*.28} {y+height*.13} {x+width*.43} {y+height*.43} T{x+width+40} {y+height*.53}" />',
        f'<path d="M{x+width*.12} {y-20} Q{x+width*.24} {y+height*.4} {x+width*.61} {y+height*.55} T{x+width*.78} {y+height+20}" />',
        f'<path d="M{x-20} {y+height*.82} Q{x+width*.37} {y+height*.6} {x+width*.54} {y+height*.8} T{x+width+20} {y+height*.74}" />',
        f'<path d="M{x+width*.88} {y-10} Q{x+width*.72} {y+height*.32} {x+width*.92} {y+height*.52}" />',
    ]
    paths = "".join(
        f'<path d="{road.split(chr(34))[1]}" fill="none" stroke="#ded5bb" stroke-width="8" opacity=".8"/>'
        for road in roads
    )
    blocks = []
    for row in range(4):
        for col in range(8):
            bx = x + 24 + col * (width - 48) / 8 + ((row % 2) * 11)
            by = y + 18 + row * (height - 36) / 4
            bw = 27 + ((row + col) % 3) * 8
            bh = 17 + ((row * 2 + col) % 3) * 6
            blocks.append(
                f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bw}" height="{bh}" rx="3" '
                f'fill="{("#a6ad8c", "#b8ae91", "#929f81")[(row + col) % 3]}" opacity=".78"/>'
            )
    pin_x, pin_y = x + width * .54, y + height * .47
    marker = (
        f'<circle cx="{pin_x}" cy="{pin_y}" r="23" fill="#38bdf8" opacity=".23"/>'
        f'<circle cx="{pin_x}" cy="{pin_y}" r="11" fill="#0284c7" stroke="#ffffff" stroke-width="4"/>'
        f'<path d="M{pin_x} {pin_y+10} l-7 15 h14 z" fill="#0284c7"/>'
    )
    return (
        rect(x, y, width, height, "#a9b393", 0)
        + "".join(blocks)
        + paths
        + marker
        + text(x + 16, y + height - 14, "Satellite imagery  •  Nairobi, Kenya", 11, "#ffffff", 600)
        + f'<rect x="{x}" y="{y}" width="{width}" height="{height}" fill="none" stroke="#d4e0e8"/>'
    )


def browser_frame(content: str) -> str:
    return (
        rect(70, 162, 1140, 478, "#ffffff", 15, "#cad7df")
        + rect(70, 162, 1140, 34, "#f4f7f9", 15)
        + rect(70, 184, 1140, 12, "#f4f7f9", 0)
        + '<circle cx="92" cy="179" r="5" fill="#fb7185"/><circle cx="109" cy="179" r="5" fill="#fbbf24"/><circle cx="126" cy="179" r="5" fill="#34d399"/>'
        + rect(168, 168, 520, 22, "#e7edf1", 7)
        + text(190, 183, "hydroai.app", 11, "#617486")
        + content
    )


def brand_nav(active: str = "Site analysis", signed_in: bool = False) -> str:
    labels = ["Site analysis", "Customer", "Driller portal", "Evidence"]
    result = rect(70, 196, 1140, 52, "#ffffff", 0)
    result += text(94, 227, "◉", 22, "#087e91", 700)
    result += text(122, 220, "HydroAI", 17, "#102c43", 800)
    result += text(122, 236, "BOREHOLE SITING", 8, "#718397", 700)
    for index, label in enumerate(labels):
        tx = 565 + index * 138
        if label == active:
            result += rect(tx - 8, 207, 122, 28, "#e5f4f5", 8)
        result += text(tx + 52, 225, label, 10, "#0e7490" if label == active else "#607386", 700, "middle")
    result += text(
        1150, 224, "Alex · Sign out" if signed_in else "Sign in",
        10, "#426074", 600, "middle",
    )
    return result


def site_panel(step: int, body: str, side: str | None = None) -> str:
    page = brand_nav("Site analysis")
    page += rect(70, 248, 412, 392, "#f8fafc", 0)
    page += text(94, 279, "GROUNDWATER INTELLIGENCE", 10, "#0e8799", 800)
    page += text(94, 309, "New Site Assessment", 22, "#102c43", 800)
    page += text(94, 331, "Plan a groundwater investigation.", 12, "#627488")
    page += body
    page += map_art(482, 248, 728, 392)
    if side:
        page += side
    return browser_frame(page)


def provider_card(y: int, initials: str, name: str, rate: str, rating: str,
                  areas: str, color: str = "#dff3ea") -> str:
    return (
        rect(104, y, 1050, 70, "#ffffff", 10, "#e1e9ee")
        + rect(120, y + 15, 40, 40, color, 12)
        + text(140, y + 40, initials, 12, "#087e91", 800, "middle")
        + text(176, y + 26, name, 13, "#102c43", 700)
        + text(176, y + 45, areas, 10, "#6a7c8e")
        + text(716, y + 28, "✓ WRA LICENSED", 10, "#16825d", 700)
        + text(716, y + 48, "Taking bookings", 10, "#16825d", 600)
        + text(933, y + 28, rate, 13, "#102c43", 700)
        + text(933, y + 49, f"★ {rating}  ·  Verified", 10, "#68798a", 600)
        + button(1030, y + 18, 106, "Request quote", "#087e91")
    )


def customer_dashboard() -> str:
    page = brand_nav("Customer", signed_in=True)
    page += rect(70, 248, 1140, 392, "#f7fafb", 0)
    page += text(104, 283, "CUSTOMER PORTAL", 10, "#0e8799", 800)
    page += text(104, 313, "Your drilling requests", 23, "#102c43", 800)
    page += text(104, 337, "Track your quote requests and permit checklist.", 12, "#68798a")
    for x, label, value in [(104, "REQUESTS SENT", "1"), (364, "SITE AREA", "Nairobi"), (624, "PERMITS READY", "0 / 4")]:
        page += rect(x, 355, 236, 65, "#ffffff", 10, "#e1e9ee")
        page += text(x + 16, 379, label, 9, "#75869a", 700)
        page += text(x + 16, 405, value, 18, "#102c43", 800)
    page += rect(104, 438, 1050, 70, "#ffffff", 10, "#e1e9ee")
    page += text(126, 465, "Ridgeway Water & Drilling", 13, "#102c43", 700)
    page += text(126, 486, "Nairobi  ·  120 m  ·  Domestic  ·  Est. KSh 708,000", 10, "#68798a")
    page += rect(1031, 456, 95, 29, "#fff7e2", 15)
    page += text(1079, 475, "New request", 10, "#986618", 700, "middle")
    page += text(104, 544, "PERMITTING CHECKLIST", 10, "#0e8799", 800)
    page += text(104, 570, "Hydrogeological survey     WRA authorization     NEMA assessment     County NOC", 11, "#40586d", 600)
    page += text(104, 610, "Checklist items are planning aids; confirm requirements with the relevant authorities.", 10, "#76879a")
    return browser_frame(page)


SCENES = [
    {
        "title": "Launch HydroAI",
        "subtitle": "Open the site and start a groundwater assessment.",
        "content": lambda: site_panel(
            1,
            rect(94, 351, 352, 88, "#ffffff", 10, "#e1e9ee")
            + text(112, 378, "Welcome to HydroAI", 14, "#102c43", 700)
            + text(112, 400, "Satellite + subsurface groundwater intelligence", 10, "#68798a")
            + button(112, 412, 113, "Start assessment", "#087e91"),
        ),
    },
    {
        "title": "Choose a location",
        "subtitle": "Search an area or select a point on the satellite map.",
        "content": lambda: site_panel(
            2,
            rect(94, 351, 352, 54, "#ffffff", 9, "#dce5ec")
            + text(112, 374, "FIND AN AREA", 9, "#718397", 700)
            + text(112, 393, "Nairobi, Kenya", 12, "#183047", 600)
            + button(364, 361, 66, "Find", "#087e91")
            + rect(94, 418, 352, 72, "#ffffff", 9, "#dce5ec")
            + text(112, 446, "LATITUDE", 9, "#718397", 700)
            + text(112, 473, "-1.292100°", 15, "#183047", 700)
            + text(282, 446, "LONGITUDE", 9, "#718397", 700)
            + text(282, 473, "36.821900°", 15, "#183047", 700),
        ),
    },
    {
        "title": "Configure the assessment",
        "subtitle": "Select domestic water use and add optional VES survey data.",
        "content": lambda: site_panel(
            3,
            rect(94, 351, 352, 67, "#ffffff", 9, "#dce5ec")
            + text(112, 375, "INTENDED WATER USE", 9, "#718397", 700)
            + text(112, 402, "Domestic / Household   ▾", 12, "#183047", 600)
            + rect(94, 430, 352, 65, "#ffffff", 9, "#dce5ec")
            + text(112, 454, "GEOPHYSICAL SURVEY · OPTIONAL", 9, "#718397", 700)
            + text(112, 479, "Upload VES survey CSV", 12, "#183047", 600)
            + button(94, 524, 352, "ANALYZE BOREHOLE SITE  →", "#087e91"),
        ),
    },
    {
        "title": "Review site intelligence",
        "subtitle": "Inspect the preliminary groundwater, depth and water-level estimates.",
        "content": lambda: (
            brand_nav("Site analysis")
            + rect(70, 248, 1140, 392, "#f7fafb", 0)
            + text(104, 282, "HYDROAI · BOREHOLE INTELLIGENCE REPORT", 10, "#0e8799", 800)
            + text(104, 311, "Borehole Site & Water Analysis", 22, "#102c43", 800)
            + text(104, 334, "Nairobi, Kenya  ·  -1.292100, 36.821900", 11, "#65788c")
            + rect(104, 354, 1050, 32, "#e8f7ed", 8)
            + text(124, 375, "LAND SITE  ·  Preliminary estimates available", 11, "#27734b", 700)
            + rect(104, 402, 248, 90, "#ffffff", 10, "#e1e9ee")
            + rect(365, 402, 248, 90, "#ffffff", 10, "#e1e9ee")
            + rect(626, 402, 248, 90, "#ffffff", 10, "#e1e9ee")
            + rect(887, 402, 267, 90, "#ffffff", 10, "#e1e9ee")
            + text(124, 428, "WATER POTENTIAL", 9, "#75869a", 700)
            + text(124, 466, "72%", 26, "#087e91", 800)
            + text(385, 428, "TARGET DEPTH", 9, "#75869a", 700)
            + text(385, 466, "90–140 m", 22, "#102c43", 800)
            + text(646, 428, "STATIC WATER LEVEL", 9, "#75869a", 700)
            + text(646, 466, "35 m", 24, "#102c43", 800)
            + text(907, 428, "EST. DRILLING", 9, "#75869a", 700)
            + text(907, 466, "Indicative", 18, "#102c43", 800)
            + rect(104, 510, 1050, 45, "#fff7e2", 8)
            + text(124, 538, "Planning estimates only — confirm through professional field investigation.", 11, "#795b20", 600)
            + button(104, 576, 178, "Export site report", "#087e91")
            + button(296, 576, 204, "Review drillers  ↓", "#102c43")
        ),
    },
    {
        "title": "Compare local drillers",
        "subtitle": "Compare sample providers, service areas, availability and indicative rates.",
        "content": lambda: (
            brand_nav("Site analysis")
            + rect(70, 248, 1140, 392, "#f7fafb", 0)
            + text(104, 280, "DRILLING COMPANIES  ·  DEMO LISTINGS", 10, "#0e8799", 800)
            + text(104, 309, "Find a driller for your site", 22, "#102c43", 800)
            + text(104, 331, "Compare listings near Nairobi and request an itemized quote.", 11, "#68798a")
            + rect(104, 346, 1050, 34, "#ffffff", 8, "#e1e9ee")
            + text(124, 368, "Search drillers or service areas", 10, "#718397")
            + text(1026, 368, "Sort: Recommended  ▾", 10, "#40586d", 600)
            + provider_card(392, "RW", "Ridgeway Water & Drilling", "KSh 5,900 / m", "4.9", "Nairobi · Kiambu · Machakos")
            + provider_card(471, "DW", "Deepwell Drillers Co.", "KSh 6,500 / m", "4.8", "Kiambu · Nairobi · Murang'a", "#e4effa")
            + provider_card(550, "SB", "Savanna Borehole Services", "KSh 5,200 / m", "4.7", "Nairobi · Kajiado · Nakuru", "#f7ecd9")
        ),
    },
    {
        "title": "Build an itemized quote request",
        "subtitle": "Choose the depth, water use and permit support before submitting.",
        "content": lambda: (
            brand_nav("Site analysis")
            + rect(70, 248, 1140, 392, "#f7fafb", 0)
            + text(104, 283, "DRILLING COMPANIES  ·  DEMO LISTINGS", 10, "#0e8799", 800)
            + text(104, 313, "Compare a driller before requesting a quote.", 18, "#102c43", 700)
            + provider_card(362, "RW", "Ridgeway Water & Drilling", "KSh 5,900 / m", "4.9", "Nairobi · Kiambu · Machakos")
            + '<rect x="398" y="214" width="484" height="406" rx="16" fill="#ffffff" stroke="#d8e3e9" filter="url(#shadow)"/>'
            + text(430, 251, "ITEMIZED QUOTE REQUEST", 10, "#0e8799", 800)
            + text(430, 281, "Ridgeway Water & Drilling", 18, "#102c43", 800)
            + text(430, 305, "Site: Nairobi  ·  KSh 5,900 / m", 11, "#68798a")
            + text(430, 346, "Target borehole depth", 10, "#40586d", 600)
            + rect(430, 356, 420, 37, "#f8fafc", 7, "#dce5ec")
            + text(447, 380, "120 m", 12, "#183047", 600)
            + text(430, 418, "Intended water use", 10, "#40586d", 600)
            + rect(430, 428, 420, 37, "#f8fafc", 7, "#dce5ec")
            + text(447, 452, "Domestic / Household", 12, "#183047", 600)
            + rect(430, 480, 15, 15, "#087e91", 4)
            + text(454, 492, "Include survey and permit support", 10, "#40586d", 500)
            + text(430, 528, "Indicative drilling estimate", 10, "#68798a", 500)
            + text(850, 528, "KSh 708,000", 15, "#102c43", 800, "end")
            + button(430, 553, 420, "Send quote request", "#087e91")
        ),
    },
    {
        "title": "Create a customer account",
        "subtitle": "Sign up or sign in to submit and track the quote request.",
        "content": lambda: (
            brand_nav("Site analysis")
            + rect(70, 248, 1140, 392, "#f7fafb", 0)
            + text(104, 300, "Your quote is ready to submit", 22, "#102c43", 800)
            + text(104, 328, "Sign in to save this request to your customer dashboard.", 12, "#68798a")
            + '<rect x="348" y="209" width="584" height="413" rx="16" fill="#ffffff" stroke="#d8e3e9" filter="url(#shadow)"/>'
            + text(640, 250, "HYDROAI CUSTOMER ACCOUNT", 10, "#0e8799", 800, "middle")
            + text(640, 282, "Create your account", 22, "#102c43", 800, "middle")
            + text(392, 322, "Full name", 10, "#40586d", 600)
            + rect(392, 332, 496, 37, "#f8fafc", 7, "#dce5ec")
            + text(409, 356, "Alex Morgan", 12, "#183047", 500)
            + text(392, 391, "Email", 10, "#40586d", 600)
            + rect(392, 401, 496, 37, "#f8fafc", 7, "#dce5ec")
            + text(409, 425, "alex@example.com", 12, "#183047", 500)
            + text(392, 460, "Password", 10, "#40586d", 600)
            + rect(392, 470, 496, 37, "#f8fafc", 7, "#dce5ec")
            + text(409, 494, "••••••••••••", 12, "#183047", 500)
            + button(392, 527, 496, "Create customer account & send request", "#087e91")
            + text(640, 586, "Sample name and email shown for demo only.", 9, "#8998a6", 500, "middle")
        ),
    },
    {
        "title": "Track requests and permits",
        "subtitle": "View the submitted request and prepare the required compliance steps.",
        "content": customer_dashboard,
    },
    {
        "title": "Export the site report",
        "subtitle": "Return to the assessment to download a copy of the site report.",
        "content": lambda: (
            brand_nav("Site analysis", signed_in=True)
            + rect(70, 248, 1140, 392, "#f7fafb", 0)
            + text(104, 282, "HYDROAI · BOREHOLE INTELLIGENCE REPORT", 10, "#0e8799", 800)
            + text(104, 312, "Borehole Site & Water Analysis", 22, "#102c43", 800)
            + text(104, 337, "Nairobi, Kenya  ·  Domestic water use", 11, "#65788c")
            + rect(104, 357, 700, 150, "#ffffff", 12, "#e1e9ee")
            + text(128, 389, "ASSESSMENT SUMMARY", 10, "#0e8799", 800)
            + text(128, 420, "Indicative depth range: 90–140 m", 15, "#102c43", 700)
            + text(128, 446, "Review field evidence before making drilling decisions.", 10, "#68798a")
            + button(128, 455, 174, "Download report", "#087e91")
            + rect(830, 357, 326, 150, "#eaf7f7", 12)
            + text(854, 390, "ACCOUNT", 10, "#0e8799", 800)
            + text(854, 419, "Alex · Customer", 14, "#102c43", 700)
            + text(854, 447, "Use Sign out in the top navigation when finished.", 10, "#68798a")
            + text(104, 541, "The report is a preliminary model-assisted estimate, not a field confirmation.", 10, "#795b20", 600)
            + text(104, 583, "HydroAI · Demo marketplace listings are fictional.", 10, "#76879a")
        ),
    },
    {
        "title": "Sign out and finish",
        "subtitle": "Your session closes and HydroAI returns to the site assessment start.",
        "content": lambda: site_panel(
            10,
            rect(94, 351, 352, 88, "#ffffff", 10, "#e1e9ee")
            + text(112, 378, "Welcome to HydroAI", 14, "#102c43", 700)
            + text(112, 400, "You are signed out. Start a new site assessment anytime.", 10, "#68798a")
            + button(112, 412, 150, "New assessment", "#087e91"),
        ),
    },
]


def make_svg(index: int, scene: dict[str, object]) -> str:
    title = str(scene["title"])
    subtitle = str(scene["subtitle"])
    content = scene["content"]()
    progress_width = int(450 * (index + 1) / len(SCENES))
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">
<defs>
  <linearGradient id="header" x1="0" x2="1">
    <stop offset="0" stop-color="#0b2033"/><stop offset="1" stop-color="#0e5264"/>
  </linearGradient>
  <filter id="shadow" x="-10%" y="-10%" width="120%" height="125%">
    <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#183047" flood-opacity=".15"/>
  </filter>
</defs>
<rect width="1280" height="720" fill="#eef3f6"/>
<rect width="1280" height="132" fill="url(#header)"/>
<text x="70" y="41" fill="#65d9df" font-family="DejaVu Sans, sans-serif" font-size="10" font-weight="700" letter-spacing="2">HYDROAI  ·  PROTOTYPE WALKTHROUGH</text>
<text x="70" y="83" fill="#ffffff" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="700">{html.escape(title)}</text>
<text x="70" y="108" fill="#c6d9e3" font-family="DejaVu Sans, sans-serif" font-size="13">{html.escape(subtitle)}</text>
<text x="1196" y="55" fill="#ffffff" font-family="DejaVu Sans, sans-serif" font-size="12" font-weight="700" text-anchor="end">{index + 1:02d} / {len(SCENES):02d}</text>
<rect x="746" y="85" width="450" height="5" rx="3" fill="#315263"/>
<rect x="746" y="85" width="{progress_width}" height="5" rx="3" fill="#5ed5d2"/>
{content}
<text x="70" y="681" fill="#708293" font-family="DejaVu Sans, sans-serif" font-size="10">Illustrative interface and example values • Demo providers/accounts are fictional • Estimates require field verification</text>
<text x="1210" y="681" fill="#708293" font-family="DejaVu Sans, sans-serif" font-size="10" text-anchor="end">HydroAI</text>
</svg>"""


def run(command: list[str]) -> None:
    subprocess.run(command, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def main() -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        raise SystemExit("ffmpeg is required to generate the video.")

    ROOT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="hydroai-demo-") as temp_dir:
        temp = Path(temp_dir)
        clips: list[Path] = []
        for index, scene in enumerate(SCENES):
            svg = temp / f"scene-{index:02}.svg"
            clip = temp / f"scene-{index:02}.mp4"
            svg.write_text(make_svg(index, scene), encoding="utf-8")
            run([
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-loop", "1", "-framerate", str(FPS), "-i", str(svg),
                "-t", str(SCENE_SECONDS), "-vf", "format=yuv420p",
                "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
                "-r", str(FPS), "-movflags", "+faststart", str(clip),
            ])
            clips.append(clip)

        inputs: list[str] = []
        filter_parts: list[str] = []
        for clip in clips:
            inputs.extend(["-i", str(clip)])
        prior = "[0:v]"
        for index in range(1, len(clips)):
            output_label = f"[v{index}]"
            offset = SCENE_SECONDS * index - 0.35 * index
            filter_parts.append(
                f"{prior}[{index}:v]xfade=transition=fade:duration=0.35:"
                f"offset={offset:.2f}{output_label}"
            )
            prior = output_label
        run([
            ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            *inputs, "-filter_complex", ";".join(filter_parts),
            "-map", prior, "-an", "-c:v", "libx264", "-preset", "medium",
            "-crf", "19", "-pix_fmt", "yuv420p", "-r", str(FPS),
            "-movflags", "+faststart", str(OUTPUT),
        ])

    print(OUTPUT)


if __name__ == "__main__":
    main()
