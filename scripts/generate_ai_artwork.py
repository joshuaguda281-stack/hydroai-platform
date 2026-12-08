#!/usr/bin/env python3
"""Generate custom high-definition vector artwork for the HydroAI platform."""

from pathlib import Path

OUT_DIR = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images"
OUT_DIR.mkdir(parents=True, exist_ok=True)


HERO_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 720" fill="none">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1200" y2="720" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#061320"/>
      <stop offset="55%" stop-color="#0b243b"/>
      <stop offset="100%" stop-color="#0e3b52"/>
    </linearGradient>
    <radialGradient id="glow" cx="52%" cy="42%" r="48%">
      <stop offset="0%" stop-color="#38b8c7" stop-opacity="0.38"/>
      <stop offset="60%" stop-color="#0e8799" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#061320" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="beam" x1="600" y1="120" x2="600" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#67e8f9" stop-opacity="0.72"/>
      <stop offset="55%" stop-color="#22d3ee" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#06b6d4" stop-opacity="0.04"/>
    </linearGradient>
    <linearGradient id="aquifer" x1="180" y1="520" x2="1020" y2="620" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0284c7" stop-opacity="0.88"/>
      <stop offset="50%" stop-color="#06b6d4" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.82"/>
    </linearGradient>
    <filter id="blurGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="8" result="blur"/>
      <feComposite in="SourceGraphic" in2="blur" operator="over"/>
    </filter>
  </defs>
  <rect width="1200" height="720" fill="url(#sky)"/>
  <rect width="1200" height="720" fill="url(#glow)"/>
  <!-- Starfield & orbital grid -->
  <g stroke="#38bdf8" stroke-opacity="0.12" stroke-width="1">
    <ellipse cx="600" cy="240" rx="520" ry="150" stroke-dasharray="6 8"/>
    <ellipse cx="600" cy="240" rx="380" ry="105" stroke-dasharray="4 6"/>
    <line x1="80" y1="430" x2="1120" y2="430"/>
    <line x1="140" y1="485" x2="1060" y2="485"/>
    <line x1="180" y1="540" x2="1020" y2="540"/>
  </g>
  <g fill="#bae6fd" fill-opacity="0.65">
    <circle cx="140" cy="95" r="2"/><circle cx="260" cy="65" r="1.5"/><circle cx="385" cy="120" r="2"/>
    <circle cx="840" cy="80" r="2"/><circle cx="960" cy="140" r="1.5"/><circle cx="1075" cy="90" r="2.2"/>
    <circle cx="720" cy="55" r="1.5"/><circle cx="490" cy="70" r="1.8"/>
  </g>
  <!-- Orbital Satellite -->
  <g transform="translate(540,68)">
    <rect x="-110" y="14" width="76" height="32" rx="4" fill="#0f3d5e" stroke="#38bdf8" stroke-width="2"/>
    <line x1="-85" y1="14" x2="-85" y2="46" stroke="#38bdf8" stroke-opacity="0.5"/>
    <line x1="-60" y1="14" x2="-60" y2="46" stroke="#38bdf8" stroke-opacity="0.5"/>
    <rect x="94" y="14" width="76" height="32" rx="4" fill="#0f3d5e" stroke="#38bdf8" stroke-width="2"/>
    <line x1="119" y1="14" x2="119" y2="46" stroke="#38bdf8" stroke-opacity="0.5"/>
    <line x1="144" y1="14" x2="144" y2="46" stroke="#38bdf8" stroke-opacity="0.5"/>
    <rect x="-34" y="20" width="128" height="20" rx="3" fill="#1e4d6b"/>
    <rect x="8" y="0" width="44" height="58" rx="8" fill="#e2e8f0" stroke="#38bdf8" stroke-width="2"/>
    <circle cx="30" cy="58" r="10" fill="#22d3ee" filter="url(#blurGlow)"/>
    <circle cx="30" cy="24" r="7" fill="#0284c7"/>
  </g>
  <!-- LiDAR / Subsurface Radar Cone -->
  <polygon points="570,126 260,550 940,550" fill="url(#beam)"/>
  <line x1="570" y1="126" x2="600" y2="590" stroke="#67e8f9" stroke-width="2" stroke-dasharray="6 6" stroke-opacity="0.8"/>
  <!-- Topographic Surface -->
  <path d="M90 420 Q280 355 460 395 T810 385 T1110 415 L1110 470 L90 470 Z" fill="#143d32" stroke="#34d399" stroke-width="2"/>
  <path d="M90 470 L1110 470 L1110 528 L90 528 Z" fill="#3a2a1d"/>
  <path d="M90 528 L1110 528 L1110 598 L90 598 Z" fill="#1f2937"/>
  <path d="M90 598 L1110 598 L1110 675 L90 675 Z" fill="#0f172a"/>
  <!-- Glowing Underground Aquifer -->
  <path d="M210 548 Q410 520 600 545 T990 540 L990 592 Q790 612 600 590 T210 594 Z" fill="url(#aquifer)" filter="url(#blurGlow)"/>
  <!-- Fracture / Fault Lineaments -->
  <path d="M470 395 L535 550 L565 655" stroke="#fbbf24" stroke-width="3" stroke-dasharray="8 5"/>
  <path d="M740 390 L690 540 L670 650" stroke="#fbbf24" stroke-width="2.5" stroke-dasharray="8 5"/>
  <!-- Target Borehole Column -->
  <rect x="593" y="388" width="14" height="205" fill="#e0f2fe" fill-opacity="0.85" rx="3"/>
  <circle cx="600" cy="390" r="24" stroke="#22d3ee" stroke-width="2.5" fill="#22d3ee" fill-opacity="0.18"/>
  <circle cx="600" cy="390" r="44" stroke="#22d3ee" stroke-width="1.5" stroke-dasharray="5 5" stroke-opacity="0.7"/>
  <!-- AI Telemetry HUD Rings -->
  <g stroke="#67e8f9" stroke-opacity="0.75" fill="none">
    <circle cx="240" cy="290" r="42" stroke-dasharray="14 6"/>
    <circle cx="960" cy="280" r="48" stroke-dasharray="18 8"/>
  </g>
  <g fill="#67e8f9">
    <circle cx="240" cy="290" r="5"/><circle cx="960" cy="280" r="5"/>
    <circle cx="535" cy="550" r="6"/><circle cx="690" cy="540" r="6"/>
  </g>
</svg>"""


VES_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" fill="none">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="900" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#091d32"/>
      <stop offset="100%" stop-color="#102f4c"/>
    </linearGradient>
    <linearGradient id="curve" x1="110" y1="160" x2="780" y2="230" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#2dd4bf"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect width="900" height="560" rx="24" fill="url(#bg)"/>
  <!-- Isometric Earth Strata Block -->
  <polygon points="130,305 450,230 770,305 450,380" fill="#1b4332" stroke="#34d399" stroke-width="2"/>
  <polygon points="130,305 450,380 450,435 130,360" fill="#5c4033"/>
  <polygon points="450,380 770,305 770,360 450,435" fill="#463026"/>
  <polygon points="130,360 450,435 450,492 130,417" fill="#0e7490"/>
  <polygon points="450,435 770,360 770,417 450,492" fill="#0891b2"/>
  <polygon points="130,417 450,492 450,535 130,460" fill="#1e293b"/>
  <polygon points="450,492 770,417 770,460 450,535" fill="#0f172a"/>
  <!-- Resistivity Sounding Arcs -->
  <g stroke="#38bdf8" stroke-width="2" stroke-opacity="0.55" fill="none">
    <path d="M270 305 Q450 435 630 305"/>
    <path d="M200 305 Q450 480 700 305"/>
    <path d="M335 305 Q450 385 565 305"/>
  </g>
  <!-- AI Neural Inversion Curve -->
  <rect x="85" y="45" width="730" height="175" rx="16" fill="#071626" fill-opacity="0.82" stroke="#1e4e72"/>
  <path d="M125 170 C215 95, 305 92, 395 145 C475 192, 560 198, 650 120 C705 75, 745 88, 780 105" stroke="url(#curve)" stroke-width="5" stroke-linecap="round"/>
  <g fill="#67e8f9">
    <circle cx="125" cy="170" r="6"/><circle cx="265" cy="108" r="6"/>
    <circle cx="395" cy="145" r="6"/><circle cx="545" cy="184" r="6"/>
    <circle cx="650" cy="120" r="6"/><circle cx="780" cy="105" r="6"/>
  </g>
  <!-- Electrodes -->
  <g fill="#fbbf24">
    <rect x="197" y="286" width="6" height="22" rx="2"/>
    <rect x="267" y="286" width="6" height="22" rx="2"/>
    <rect x="627" y="286" width="6" height="22" rx="2"/>
    <rect x="697" y="286" width="6" height="22" rx="2"/>
  </g>
</svg>"""


RIG_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" fill="none">
  <defs>
    <linearGradient id="dusk" x1="0" y1="0" x2="900" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f2942"/>
      <stop offset="55%" stop-color="#174666"/>
      <stop offset="100%" stop-color="#0d3b4c"/>
    </linearGradient>
    <linearGradient id="sun" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="900" height="560" rx="24" fill="url(#dusk)"/>
  <circle cx="690" cy="145" r="140" fill="#f59e0b" fill-opacity="0.16"/>
  <circle cx="690" cy="145" r="64" fill="#fbbf24" fill-opacity="0.32"/>
  <!-- Savanna Horizon -->
  <path d="M0 370 Q240 330 480 365 T900 345 L900 560 L0 560 Z" fill="#11362b"/>
  <path d="M0 405 L900 405 L900 560 L0 560 Z" fill="#182838"/>
  <!-- AR Target Rings -->
  <ellipse cx="470" cy="410" rx="170" ry="38" stroke="#22d3ee" stroke-width="2.5" stroke-dasharray="10 6"/>
  <ellipse cx="470" cy="410" rx="105" ry="22" stroke="#38bdf8" stroke-width="2"/>
  <!-- Drilling Truck & Mast -->
  <rect x="275" y="330" width="185" height="62" rx="10" fill="#e2e8f0"/>
  <rect x="230" y="346" width="54" height="46" rx="8" fill="#0284c7"/>
  <rect x="240" y="354" width="32" height="18" rx="3" fill="#bae6fd"/>
  <circle cx="268" cy="396" r="22" fill="#0f172a" stroke="#94a3b8" stroke-width="5"/>
  <circle cx="385" cy="396" r="22" fill="#0f172a" stroke="#94a3b8" stroke-width="5"/>
  <circle cx="436" cy="396" r="22" fill="#0f172a" stroke="#94a3b8" stroke-width="5"/>
  <!-- Derrick Mast -->
  <polygon points="452,330 488,330 478,95 462,95" fill="#cbd5e1" stroke="#38bdf8" stroke-width="2"/>
  <rect x="466" y="110" width="8" height="390" fill="#38bdf8"/>
  <!-- Underground Water Plume -->
  <path d="M350 470 Q470 445 590 470 L590 520 Q470 540 350 520 Z" fill="#06b6d4" fill-opacity="0.55"/>
  <circle cx="470" cy="495" r="14" fill="#67e8f9"/>
</svg>"""


COMMAND_HUB_SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560" fill="none">
  <defs>
    <linearGradient id="hubBg" x1="0" y1="0" x2="900" y2="560" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#071321"/>
      <stop offset="100%" stop-color="#0d2942"/>
    </linearGradient>
  </defs>
  <rect width="900" height="560" rx="24" fill="url(#hubBg)"/>
  <!-- Topographic Contours -->
  <g stroke="#14b8a6" stroke-opacity="0.28" stroke-width="1.5" fill="none">
    <ellipse cx="450" cy="310" rx="360" ry="160"/>
    <ellipse cx="450" cy="310" rx="280" ry="122"/>
    <ellipse cx="450" cy="310" rx="200" ry="86"/>
    <ellipse cx="450" cy="310" rx="120" ry="50"/>
  </g>
  <!-- Glassmorphic Telemetry Cards -->
  <rect x="65" y="58" width="240" height="125" rx="16" fill="#0f2e4a" fill-opacity="0.86" stroke="#38bdf8" stroke-opacity="0.45"/>
  <rect x="595" y="58" width="240" height="125" rx="16" fill="#0f2e4a" fill-opacity="0.86" stroke="#2dd4bf" stroke-opacity="0.45"/>
  <rect x="330" y="385" width="240" height="115" rx="16" fill="#0f2e4a" fill-opacity="0.9" stroke="#60a5fa" stroke-opacity="0.45"/>
  <!-- Mini Charts inside cards -->
  <path d="M90 148 L130 120 L170 132 L215 95 L275 108" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
  <g fill="#2dd4bf">
    <rect x="625" y="130" width="18" height="34" rx="4"/>
    <rect x="655" y="110" width="18" height="54" rx="4"/>
    <rect x="685" y="92" width="18" height="72" rx="4"/>
    <rect x="715" y="118" width="18" height="46" rx="4"/>
    <rect x="745" y="84" width="18" height="80" rx="4"/>
    <rect x="775" y="102" width="18" height="62" rx="4"/>
  </g>
  <!-- Center Radar Pulse -->
  <circle cx="450" cy="255" r="56" fill="#0ea5e9" fill-opacity="0.2" stroke="#38bdf8" stroke-width="2.5"/>
  <circle cx="450" cy="255" r="24" fill="#22d3ee"/>
  <path d="M185 183 L415 245 M715 183 L485 245 M450 385 L450 311" stroke="#67e8f9" stroke-width="2" stroke-dasharray="5 5"/>
</svg>"""


def main():
    files = {
        "hero-hydroai-satellite.svg": HERO_SVG,
        "ai-subsurface-ves.svg": VES_SVG,
        "drilling-rig-ai.svg": RIG_SVG,
        "ai-command-hub.svg": COMMAND_HUB_SVG,
    }
    for name, content in files.items():
        path = OUT_DIR / name
        path.write_text(content, encoding="utf-8")
        print(f"Generated {path}")


if __name__ == "__main__":
    main()
