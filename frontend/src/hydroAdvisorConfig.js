import { Compass, Pickaxe, Waves, Zap, FlaskConical, Wrench } from "lucide-react";

export const AI_ROLES = [
  {
    id: "hydrogeologist",
    name: "Dr. Kiprono",
    title: "Senior Hydrogeologist",
    badge: "Hydrogeology & Siting",
    icon: Compass,
    focus: "Aquifer siting, lithology, fault permeability & water quality",
    starter:
      "Jambo! I am Dr. Kiprono, Senior Hydrogeologist. I analyze East African rift geology, fracture lineaments, static water levels, and aquifer yields using your live site telemetry. Ask me about this coordinate or tap a prompt below.",
    prompts: [
      "Give a full aquifer siting assessment for this site",
      "Check fluoride & groundwater chemistry risks here",
      "How does the nearest fault lineament affect yield?",
      "Estimate sustainable borehole yield",
    ],
  },
  {
    id: "driller",
    name: "Eng. Maina",
    title: "Drilling Operations Advisor",
    badge: "Drilling & Rig Spec",
    icon: Pickaxe,
    focus: "Rig selection (DTH vs mud), casing schedule, pump sizing & KES cost",
    starter:
      "Habari! I am Eng. Maina, Drilling Operations Specialist. Ask me about DTH hammer vs mud rotary selection, casing & slotted screen placement, gravel pack sizing, solar pump TDH, or verified local drillers.",
    prompts: [
      "Recommend the optimal drilling rig & casing schedule",
      "Estimate turnkey drilling cost & verified drillers",
      "Specify submersible pump depth and solar sizing",
    ],
  },
  {
    id: "geophysicist",
    name: "Geophysical Specialist",
    title: "1D VES Inversion Expert",
    badge: "VES & Resistivity",
    icon: Waves,
    focus: "Schlumberger AB/2 soundings, apparent resistivity & fracture zones",
    starter:
      "Geophysical Specialist online. Ask about Schlumberger AB/2 electrode spacing, distinguishing 15–120 Ω·m fractured aquifers from conductive clays, or validating 1D VES RMS error limits.",
    prompts: [
      "What AB/2 spacing & resistivity signature should I target?",
      "How do I distinguish conductive clay from fractured aquifer?",
      "Explain 1D VES inversion RMS error limits",
    ],
  },
  {
    id: "rapid",
    name: "Rapid Field AI",
    title: "3-Point Field Briefing",
    badge: "Fast Synopsis",
    icon: Zap,
    focus: "Fast GO/NO-GO synopsis for engineers on site",
    starter:
      "Rapid Field AI active. Request an instant 3-point GO/NO-GO drilling feasibility summary, field checks, or test-pumping procedure for the active coordinate.",
    prompts: [
      "Generate an instant 3-point GO/NO-GO briefing",
      "Top field checks before mobilizing a rig today",
      "Recommended 24-hour test pumping & commissioning steps",
    ],
  },
  {
    id: "water_quality",
    name: "Dr. Ochieng",
    title: "Water Quality & Treatment Advisor",
    badge: "Chemistry & Purification",
    icon: FlaskConical,
    focus: "EC/TDS screening, lab-ion analysis, RO vs media selection, brine disposal",
    starter:
      "Dr. Ochieng here. I interpret EC/TDS trends, advise on accredited lab panels (Na, Cl, SO4, F, NO3, metals, microbes), and match treatment—sediment, carbon, disinfection, or brackish-water RO—to confirmed contaminants. I also flag when brine/concentrate requires environmental approval.",
    prompts: [
      "My TDS reads 850 mg/L—what does that mean and what should I test?",
      "Which treatment for confirmed sodium-chloride salinity?",
      "Can I reuse RO concentrate as irrigation or salt?",
    ],
  },
  {
    id: "equipment",
    name: "Eng. Wambui",
    title: "Household Water Systems Engineer",
    badge: "Metering, Storage & Pumping",
    icon: Wrench,
    focus: "Pulse meters, EC/TDS sensors, storage sizing, booster pumps, leak detection",
    starter:
      "Eng. Wambui here. I size household water systems: pulse-output totalizers, calibrated EC/TDS probes, raw-water tanks, treatment trains, booster pumps, and leak-detection logic. Ask me to spec a complete household water package from source to tap.",
    prompts: [
      "Spec a household water system: meter, tank, treatment, pump",
      "How do I detect leaks with flow telemetry?",
      "Size a booster pump for 3-story house with 2.5 bar target",
    ],
  },
];

export const QUICK_PRESETS = [
  { label: "Nairobi Upper Hill", lat: -1.2921, lng: 36.8219, area: "Nairobi Upper Hill, Kenya" },
  { label: "Karen Rift Edge", lat: -1.32, lng: 36.71, area: "Karen / Langata, Nairobi" },
  { label: "Kitengela Plains", lat: -1.474, lng: 36.956, area: "Kitengela, Kajiado" },
  { label: "Machakos Valley", lat: -1.5177, lng: 37.2634, area: "Machakos, Kenya" },
  { label: "Kisumu Basin", lat: -0.0917, lng: 34.768, area: "Kisumu, Kenya" },
];
