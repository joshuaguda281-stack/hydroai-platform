import math
from typing import List, Literal, Optional, Tuple

from fastapi import APIRouter
from pydantic import BaseModel, Field

router = APIRouter(prefix="/soil-digging", tags=["Soil & Digging"])


class SoilDiggingRequest(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    slope_deg: float = Field(default=3.0, ge=0.0)
    nearest_fault_m: Optional[float] = Field(default=None, ge=0.0)
    estimated_static_water_level_m: float = Field(default=25.0, ge=0.0)
    depth_min_m: int = Field(default=80, gt=0)
    depth_max_m: int = Field(default=140, gt=0)
    soil_moisture_0_10cm: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    shallow_resistivity_ohm_m: Optional[float] = Field(default=None, gt=0.0)
    is_open_water: bool = False
    water_body_type: str = "Land Site"
    water_body_name: str = "Inland / Terrestrial Ground"
    water_column_depth_m: Optional[float] = Field(default=None, ge=0.0)
    intended_use: Literal["domestic", "irrigation", "commercial"] = "domestic"


class SoilDiggingResponse(BaseModel):
    dominant_soil_type: str
    soil_drainage_and_workability: str
    manual_digging_feasible: bool
    manual_digging_feasibility_label: str
    manual_digging_notes: str
    rock_hindrance_risk: str
    expected_rock_and_boulder_notes: str
    recommended_drilling_methods: List[str]
    drilling_method_rationale: str


def evaluate_soil_and_digging(req: SoilDiggingRequest) -> SoilDiggingResponse:
    depth_range_m: Tuple[int, int] = (
        req.depth_min_m,
        max(req.depth_min_m + 10, req.depth_max_m),
    )

    if req.is_open_water:
        return SoilDiggingResponse(
            dominant_soil_type=f"Submerged Bed / Sediments under {req.water_body_name}",
            soil_drainage_and_workability=(
                f"Coordinate sits in {req.water_body_type.lower()} ({req.water_body_name}); "
                f"estimated water depth is ~{req.water_column_depth_m if req.water_column_depth_m is not None else 'N/A'} m above the bed."
            ),
            manual_digging_feasible=False,
            manual_digging_feasibility_label="Not Applicable (Open Water Body)",
            manual_digging_notes=(
                "Manual ground digging does not apply inside a lake or ocean. "
                "Use an onshore intake or site a well on dry land."
            ),
            rock_hindrance_risk="Submerged Bed / Marine or Lacustrine Floor",
            expected_rock_and_boulder_notes=(
                "Lakebeds and seabeds may contain soft silt or mud over sand, gravel, or rock outcrops, "
                "requiring marine or lacustrine sampling equipment rather than land rigs."
            ),
            recommended_drilling_methods=[
                "Not a standard land borehole site (use onshore well or surface intake)",
                "Bathymetric / Bed-Sampling Survey (if bed sediment data is needed)",
            ],
            drilling_method_rationale=(
                "Land drilling rigs operate on dry, stable ground rather than inside open water bodies."
            ),
        )

    near_water = req.water_body_type == "Near Water Body"
    if near_water:
        soil_type = "Alluvial / Lacustrine-Riparian Sand, Silt & Clayey Loam"
    elif req.shallow_resistivity_ohm_m is not None:
        if req.shallow_resistivity_ohm_m < 18.0:
            soil_type = "Expansive / Alluvial Clay-Silt Overburden"
        elif req.shallow_resistivity_ohm_m > 140.0:
            soil_type = "Sandy / Gravelly / Lateritic Crust"
        else:
            soil_type = "Reddish-Brown Lateritic Loam & Weathered Saprolite"
    else:
        soil_options = [
            "Reddish-Brown Lateritic Loam & Weathered Saprolite",
            "Clay-Loam / Alluvial Fine Sediments",
            "Sandy-Gravel / Colluvial Overburden",
            "Volcanic / Weathered Tuffaceous Regolith",
        ]
        soil_idx = int(abs(math.sin(req.latitude * 3.1 + req.longitude * 1.9)) * 4) % 4
        soil_type = soil_options[soil_idx]

    if near_water:
        drainage_note = (
            f"Near {req.water_body_name}: shallow soil is often damp or saturated with higher water inflow and wall-slumping risk during excavation."
        )
    elif req.soil_moisture_0_10cm is not None and req.soil_moisture_0_10cm >= 0.32:
        drainage_note = (
            f"High near-surface moisture ({req.soil_moisture_0_10cm:.3f} m³/m³); expect sticky excavation and higher pit-wall slumping risk."
        )
    elif req.slope_deg >= 8.0:
        drainage_note = (
            f"Sloping terrain ({req.slope_deg}°) favors faster runoff and thinner topsoil; expect earlier transition into stony or weathered horizons."
        )
    else:
        drainage_note = (
            f"Moderate terrain slope ({req.slope_deg}°) with workable topsoil or regolith; verify perched vs. main water table."
        )

    manual_feasible = (req.estimated_static_water_level_m <= 14.0 and req.slope_deg <= 10.0) or (
        near_water and req.estimated_static_water_level_m <= 12.0 and req.slope_deg <= 8.0
    )
    if manual_feasible:
        manual_label = (
            "Potentially Feasible — Easier Shallow Digging Near Water"
            if near_water
            else "Potentially Feasible (Shallow Water Table)"
        )
        manual_notes = (
            f"Estimated water level (~{req.estimated_static_water_level_m} m below ground) is relatively shallow, so manual digging or an auger "
            "can work in soft topsoil or alluvium if no hard rock stops progress. Use shoring or caisson rings and protect against contamination."
        )
    else:
        manual_label = "Not Recommended / High Risk (Deep Water or Hard Strata)"
        manual_notes = (
            f"Estimated static water level (~{req.estimated_static_water_level_m} m) and target depth ({depth_range_m[0]}–{depth_range_m[1]} m) "
            "exceed practical manual digging limits due to cave-in risk, hard strata, or dry-season drawdown."
        )

    near_fault = req.nearest_fault_m is not None and req.nearest_fault_m <= 1500.0
    if near_water and req.slope_deg < 6.0:
        rock_risk = "Lower Shallow Rock Risk (Alluvial/Sedimentary Likely; Deeper Rock Possible)"
        rock_notes = (
            "Proximity to surface water or basin deposits often corresponds to thicker unconsolidated sand, silt, or clay near the surface, "
            "though gravel lenses, cobbles, or deeper bedrock can still occur."
        )
    elif req.slope_deg >= 10.0 or (
        req.shallow_resistivity_ohm_m is not None and req.shallow_resistivity_ohm_m > 160.0
    ):
        rock_risk = "High Underground Rock / Hardpan Hindrance"
        rock_notes = (
            "Expect corestones, boulders, hardpan, or shallow fractured/competent rock that can slow hand tools or low-torque rigs."
        )
    elif near_fault or req.slope_deg >= 5.0:
        rock_risk = "Moderate Underground Rock / Boulder Hindrance"
        rock_notes = (
            "Interbedded weathered rock, boulders, or fractured bedrock lenses are likely at depth; "
            "manual excavation may hit refusal before reaching the target aquifer."
        )
    else:
        rock_risk = "Low-to-Moderate Shallow Rock (Deeper Rock Likely)"
        rock_notes = (
            "Upper meters are more likely to be soil or weathered regolith, while consolidated or fractured rock is expected deeper down."
        )

    if near_water and depth_range_m[1] <= 50:
        methods = [
            "Rotary Mud / Direct Circulation Drilling (with casing)",
            "Cable-Tool / Percussion Rig",
            "Hand / Mechanical Auger or Jetting (shallow soft sediments only)",
        ]
        rationale = (
            "Near-surface water and softer alluvial or sedimentary layers favor cased mud-rotary or cable-tool drilling "
            "to stabilize borehole walls and manage inflow."
        )
    elif near_fault or depth_range_m[1] >= 100:
        methods = [
            "Down-The-Hole (DTH) Air Percussion + Rotary",
            "Dual Rotary / Mud-Rotary (for overburden & casing)",
            "Cable-Tool / Percussion (backup for fractured or bouldery rock)",
        ]
        rationale = (
            f"Target depth ({depth_range_m[0]}–{depth_range_m[1]} m) and structural setting favor DTH air hammer drilling "
            "through hard or fractured rock with casing through caving overburden."
        )
    else:
        methods = [
            "Rotary Mud / Air-Flush Drilling",
            "Down-The-Hole (DTH) Hammer (if hard rock or boulders appear)",
            "Cable-Tool / Percussion Rig",
        ]
        rationale = (
            f"Mid-range drilling depth ({depth_range_m[0]}–{depth_range_m[1]} m) suits rotary drilling "
            "(mud in loose or caving zones, air or DTH in consolidated or fractured rock)."
        )

    return SoilDiggingResponse(
        dominant_soil_type=soil_type,
        soil_drainage_and_workability=drainage_note,
        manual_digging_feasible=manual_feasible,
        manual_digging_feasibility_label=manual_label,
        manual_digging_notes=manual_notes,
        rock_hindrance_risk=rock_risk,
        expected_rock_and_boulder_notes=rock_notes,
        recommended_drilling_methods=methods,
        drilling_method_rationale=rationale,
    )


@router.get("/health")
def soil_digging_health():
    return {"status": "ok", "router": "soil_digging"}


@router.post("/assess", response_model=SoilDiggingResponse)
def assess_soil_and_digging(payload: SoilDiggingRequest):
    return evaluate_soil_and_digging(payload)