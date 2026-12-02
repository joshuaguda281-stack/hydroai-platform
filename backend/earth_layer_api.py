from typing import List, Optional, Tuple

from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/earth-layer", tags=["Earth Layer Profile"])


class EarthLayerProfileItem(BaseModel):
    zone_name: str
    depth_span_label: str
    composition: str
    physical_state: str
    relevance_to_project: str


class EarthLayerRequest(BaseModel):
    depth_min_m: int = Field(default=80, gt=0)
    depth_max_m: int = Field(default=140, gt=0)
    estimated_static_water_level_m: float = Field(default=25.0, ge=0.0)
    dominant_soil_type: str = "Reddish-Brown Lateritic Loam & Weathered Saprolite"
    is_open_water: bool = False
    water_body_type: str = "Land Site"
    water_body_name: str = "Inland / Terrestrial Ground"
    water_column_depth_m: Optional[float] = Field(default=None, ge=0.0)


class EarthLayerResponse(BaseModel):
    layers: List[EarthLayerProfileItem]


def build_earth_layout(req: EarthLayerRequest) -> List[EarthLayerProfileItem]:
    depth_range_m: Tuple[int, int] = (
        req.depth_min_m,
        max(req.depth_min_m + 10, req.depth_max_m),
    )

    if req.is_open_water:
        w_depth = req.water_column_depth_m if req.water_column_depth_m is not None else 30.0
        first_layer = EarthLayerProfileItem(
            zone_name=f"1. Open Water Column ({req.water_body_name})",
            depth_span_label=f"0 m surface to ~{w_depth} m bed",
            composition=f"Surface water body ({req.water_body_type}) overlying bottom lakebed or seabed mud, sand, or rock.",
            physical_state="Liquid water column above bed",
            relevance_to_project="Site sits on open water; land borehole drilling and manual ground digging do not apply here.",
        )
    else:
        first_layer = EarthLayerProfileItem(
            zone_name="1. Topsoil & Vadose (Unsaturated) Zone",
            depth_span_label=f"0 m to ~{max(2.0, round(req.estimated_static_water_level_m, 1))} m below ground",
            composition=f"{req.dominant_soil_type}; air- and water-filled pore spaces above the water table.",
            physical_state="Solid soil or weathered regolith with variable moisture",
            relevance_to_project="Surface recharge intake, root zone, and manual or auger starting horizon.",
        )

    return [
        first_layer,
        EarthLayerProfileItem(
            zone_name="2. Saturated Aquifer & Fractured/Weathered Zone",
            depth_span_label=f"~{max(2, int(round(req.estimated_static_water_level_m)))} m to {depth_range_m[1]} m",
            composition="Water-saturated fractures, weathered rock, sand/gravel lenses, or sedimentary strata.",
            physical_state="Fluid-filled porous or fractured rock",
            relevance_to_project="Primary groundwater target zone on land for well or borehole screen placement.",
        ),
        EarthLayerProfileItem(
            zone_name="3. Continental Crust & Lithosphere",
            depth_span_label="0 km to ~30–100 km (varies by crust type)",
            composition="Granitic/metamorphic upper crust, mafic lower crust, and rigid uppermost mantle lid.",
            physical_state="Rigid brittle-to-ductile rock",
            relevance_to_project="Hosts all water wells and boreholes; tectonic plates move over the asthenosphere below.",
        ),
        EarthLayerProfileItem(
            zone_name="4. Mantle (Asthenosphere & Lower Mantle)",
            depth_span_label="~100 km to ~2,890 km",
            composition="Silicate minerals rich in magnesium and iron (olivine, pyroxene, garnet, bridgmanite).",
            physical_state="Slowly convecting solid rock (plastic over geological time)",
            relevance_to_project="Drives mantle convection, volcanism, and rifting—far deeper than any water borehole.",
        ),
        EarthLayerProfileItem(
            zone_name="5. Outer Core",
            depth_span_label="~2,890 km to ~5,150 km",
            composition="Molten iron and nickel alloy with lighter elements (sulfur, oxygen, silicon).",
            physical_state="Liquid metal",
            relevance_to_project="Convecting liquid metal generates Earth's geomagnetic field (geodynamo).",
        ),
        EarthLayerProfileItem(
            zone_name="6. Inner Core",
            depth_span_label="~5,150 km to ~6,371 km (Earth's center)",
            composition="Predominantly crystalline iron-nickel alloy under extreme pressure.",
            physical_state="Solid metal (despite ~5,000+ °C temperatures, due to high pressure)",
            relevance_to_project="Deepest structural layer at the center of the planet.",
        ),
    ]


@router.get("/health")
def earth_layer_health():
    return {"status": "ok", "router": "earth_layer"}


@router.post("/profile", response_model=EarthLayerResponse)
def get_earth_layer_profile(payload: EarthLayerRequest):
    return EarthLayerResponse(layers=build_earth_layout(payload))