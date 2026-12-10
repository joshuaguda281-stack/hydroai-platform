import React, { useMemo, useState } from "react";
import { Sun, Wrench } from "lucide-react";

const USE_DEFAULT_DEMAND = {
  domestic: 4000,
  irrigation: 18000,
  commercial: 12000,
};

export default function SiteEngineeringCalculator({ report, intendedUse = "domestic" }) {
  const defaultDemand = USE_DEFAULT_DEMAND[intendedUse] || 5000;
  const [dailyDemandL, setDailyDemandL] = useState(defaultDemand);

  const calc = useMemo(() => {
    const dMin = Number(report?.estimated_depth_range_m?.[0] ?? 120);
    const dMax = Number(report?.estimated_depth_range_m?.[1] ?? 180);
    const avgDepthM = Math.round((dMin + dMax) / 2);

    const swlM = Number(
      report?.estimated_static_water_level_m ?? Math.round(avgDepthM * 0.35)
    );
    const yMin = Number(report?.spatial_context?.estimated_yield_m3_hr_range?.[0] ?? 1.8);
    const yMax = Number(report?.spatial_context?.estimated_yield_m3_hr_range?.[1] ?? 4.5);
    const designYieldM3Hr = Math.max(0.5, Number(((yMin + yMax) / 2).toFixed(2)));

    // Total Dynamic Head (m): SWL + 20m pumping drawdown + 12m elevated tank head + 6% friction
    const drawdownM = Math.min(35, Math.max(12, Math.round((avgDepthM - swlM) * 0.3)));
    const tdhM = Math.round((swlM + drawdownM + 12) * 1.06);

    const demandM3Day = dailyDemandL / 1000;
    const pumpHoursDay = Math.min(24, Number((demandM3Day / designYieldM3Hr).toFixed(1)));
    const hydraulicKw = (designYieldM3Hr * tdhM) / 367;
    const motorKw = Math.max(0.75, Number((hydraulicKw / 0.54).toFixed(2)));
    const solarKwp = Number((motorKw * 1.35).toFixed(2));

    // Itemized Kenya KES cost schedule calibrated to depth & solar sizing
    const surveyAndPermits = 95000;
    const drillingCost = Math.round(avgDepthM * 5600);
    const casingAndScreen = Math.round(avgDepthM * 1850);
    const gravelAndSeal = Math.round(Math.min(75000, Math.max(38000, avgDepthM * 320)));
    const testPumpAndLab = 58000;
    const solarPumpAndStorage = Math.round(185000 + solarKwp * 68000 + (dailyDemandL > 10000 ? 95000 : 45000));
    const totalKes =
      surveyAndPermits +
      drillingCost +
      casingAndScreen +
      gravelAndSeal +
      testPumpAndLab +
      solarPumpAndStorage;

    return {
      avgDepthM,
      swlM,
      designYieldM3Hr,
      tdhM,
      pumpHoursDay,
      motorKw,
      solarKwp,
      items: [
        ["Hydrogeological Survey, WRA & NEMA Permits", surveyAndPermits],
        [`Drilling & Rig Mobilization (${avgDepthM} m est.)`, drillingCost],
        [`uPVC/Steel Casing & Slotted Screen (${avgDepthM} m)`, casingAndScreen],
        ["Gravel Pack & Bentonite Sanitary Seal", gravelAndSeal],
        ["24-Hr Constant Rate Test Pumping & Water Lab", testPumpAndLab],
        [`Solar Submersible Pump (${motorKw} kW / ${solarKwp} kWp) & Tank`, solarPumpAndStorage],
      ],
      totalKes,
    };
  }, [report, dailyDemandL]);

  if (!report || report?.water_body?.is_open_water) return null;

  return (
    <section className="engineering-calc" aria-label="Pump Sizing and Borehole Budget Estimator">
      <div className="engineering-calc__header">
        <div>
          <span className="engineering-calc__eyebrow">ENGINEERING &amp; COST MODEL</span>
          <h4>Solar Pump Sizing &amp; Itemized Borehole Budget</h4>
        </div>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            fontSize: "11px",
            fontWeight: 700,
            color: "#0e7490",
            background: "#ecfeff",
            border: "1px solid #a5f3fc",
            borderRadius: "6px",
            padding: "4px 8px",
          }}
        >
          <Sun size={13} /> Solar-Ready
        </span>
      </div>

      <figure
        style={{
          margin: "0 0 12px",
          borderRadius: "9px",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
          background: "#0b2033",
          display: "grid",
          gridTemplateColumns: "110px 1fr",
          alignItems: "center",
        }}
      >
        <img
          src="/images/solar-borehole-pump.jpg"
          alt="Solar powered borehole pumping station and elevated storage tank"
          referrerPolicy="no-referrer"
          style={{ width: "110px", height: "74px", objectFit: "cover", display: "block" }}
        />
        <figcaption style={{ padding: "8px 12px", color: "#e2e8f0", fontSize: "11.5px", lineHeight: 1.45 }}>
          <strong style={{ display: "block", color: "#ffffff", fontSize: "12px" }}>
            Dynamic Head: <span className="mono-tabular">{calc.tdhM} m TDH</span> · Design Yield: <span className="mono-tabular">{calc.designYieldM3Hr} m³/hr</span>
          </strong>
          Adjust target daily demand below to size the submersible pump, solar PV array, and full turnkey budget.
        </figcaption>
      </figure>

      <div className="engineering-calc__slider-row">
        <div className="engineering-calc__slider-head">
          <span>Target Daily Water Demand</span>
          <strong>{dailyDemandL.toLocaleString("en-KE")} L / day</strong>
        </div>
        <input
          type="range"
          min={1000}
          max={40000}
          step={500}
          value={dailyDemandL}
          onChange={(e) => setDailyDemandL(Number(e.target.value))}
          aria-label="Target daily water demand in liters"
        />
      </div>

      <div className="engineering-calc__kpis">
        <div className="engineering-calc__kpi">
          <span>TOTAL DYNAMIC HEAD</span>
          <strong>{calc.tdhM} m</strong>
        </div>
        <div className="engineering-calc__kpi">
          <span>RECOMMENDED PUMP / PV</span>
          <strong>{calc.motorKw} kW · {calc.solarKwp} kWp</strong>
        </div>
        <div className="engineering-calc__kpi">
          <span>DAILY PUMP RUNTIME</span>
          <strong style={{ color: calc.pumpHoursDay > 9 ? "#b45309" : "#0e7490" }}>
            {calc.pumpHoursDay} hrs / day
          </strong>
        </div>
      </div>

      <div className="engineering-calc__breakdown">
        <div className="engineering-calc__breakdown-title">
          <Wrench size={12} style={{ verticalAlign: "-1px", marginRight: "5px" }} />
          Indicative Turnkey Budget Breakdown (KES)
        </div>
        {calc.items.map(([itemLabel, amount]) => (
          <div className="engineering-calc__row" key={itemLabel}>
            <span>{itemLabel}</span>
            <strong>KSh {amount.toLocaleString("en-KE")}</strong>
          </div>
        ))}
        <div className="engineering-calc__row is-total">
          <span>Estimated Total Turnkey Investment</span>
          <strong>KSh {calc.totalKes.toLocaleString("en-KE")}</strong>
        </div>
      </div>
    </section>
  );
}
