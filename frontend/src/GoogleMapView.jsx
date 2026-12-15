import React, { useEffect, useRef, useState, useMemo } from "react";
import {
  APIProvider,
  Map as GMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
} from "@vis.gl/react-google-maps";
import {
  Layers,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Compass,
  Satellite,
  Droplets,
  Crosshair,
} from "lucide-react";
import "./ai-dashboard.css";

/**
 * Camera controller that smoothly centers the Google Map when site coordinates change.
 */
function CameraController({ center }) {
  const map = useMap();
  const prevCenterRef = useRef(null);

  useEffect(() => {
    if (!map || !center) return;
    const isDifferent =
      !prevCenterRef.current ||
      Math.abs(prevCenterRef.current.lat - center.lat) > 0.0001 ||
      Math.abs(prevCenterRef.current.lng - center.lng) > 0.0001;

    if (isDifferent) {
      prevCenterRef.current = center;
      map.panTo(center);
    }
  }, [map, center]);

  return null;
}

/**
 * Imperative Circle overlay for 500m siting buffer.
 * Stored in useRef to prevent re-render thrashing.
 */
function CircleOverlay({ center, radius, visible }) {
  const map = useMap();
  const circleRef = useRef(null);

  useEffect(() => {
    if (!map || typeof google === "undefined" || !google.maps) return;

    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        strokeColor: "#06b6d4",
        strokeOpacity: 0.85,
        strokeWeight: 2,
        fillColor: "#0891b2",
        fillOpacity: 0.16,
        map: visible ? map : null,
        center,
        radius,
        visible,
      });
    } else {
      circleRef.current.setCenter(center);
      circleRef.current.setRadius(radius);
      circleRef.current.setVisible(visible);
      circleRef.current.setMap(visible ? map : null);
    }
  }, [map, center, radius, visible]);

  useEffect(() => {
    return () => {
      if (circleRef.current) {
        circleRef.current.setMap(null);
      }
    };
  }, []);

  return null;
}

/**
 * Imperative Polyline overlay for Rift Valley fault lineaments.
 */
function FaultLinesOverlay({ lines, visible }) {
  const map = useMap();
  const polylinesRef = useRef([]);

  useEffect(() => {
    polylinesRef.current.forEach((pl) => pl.setMap(null));
    polylinesRef.current = [];

    if (!map || !visible || !lines || typeof google === "undefined" || !google.maps) {
      return;
    }

    const created = lines.map((line) => {
      const path = (line.coordinates || []).map((pt) => ({
        lat: pt[0],
        lng: pt[1],
      }));

      return new google.maps.Polyline({
        path,
        geodesic: true,
        strokeColor: "#f59e0b",
        strokeOpacity: 0.9,
        strokeWeight: 3.5,
        map,
      });
    });

    polylinesRef.current = created;

    return () => {
      created.forEach((pl) => pl.setMap(null));
    };
  }, [map, lines, visible]);

  return null;
}

/**
 * Main GoogleMapView component utilizing @vis.gl/react-google-maps
 */
export default function GoogleMapView({
  apiKey,
  coords,
  onSelectLocation,
  placeLabel,
  showRadius = true,
  showBoreholes = true,
  showFaults = true,
  spatialLayers = { boreholes: [], fault_lines: [] },
}) {
  const [mapType, setMapType] = useState("hybrid");
  const [selectedBorehole, setSelectedBorehole] = useState(null);

  const center = useMemo(() => ({ lat: coords.lat, lng: coords.lng }), [coords.lat, coords.lng]);

  const handleMapClick = (e) => {
    if (e.detail && e.detail.latLng) {
      const lat = Number(e.detail.latLng.lat.toFixed(6));
      const lng = Number(e.detail.latLng.lng.toFixed(6));
      if (onSelectLocation) {
        onSelectLocation({ lat, lng });
      }
    }
  };

  if (!apiKey) {
    return (
      <div className="google-map-fallback-banner">
        <AlertTriangle size={20} color="#fbbf24" />
        <div>
          <strong>Google Maps API key not detected</strong>
          <p>Please configure VITE_GOOGLE_MAPS_API_KEY to activate high-resolution Google Satellite view.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="google-map-container-wrapper">
      <APIProvider apiKey={apiKey}>
        <GMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={["gmp_mcp_codeassist_v1_aistudio"]}
          defaultCenter={center}
          defaultZoom={13}
          mapTypeId={mapType}
          gestureHandling="greedy"
          disableDefaultUI={false}
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={false}
          onClick={handleMapClick}
          style={{ width: "100%", height: "100%" }}
        >
          <CameraController center={center} />

          {/* 500m Buffer Radius Circle */}
          <CircleOverlay center={center} radius={500} visible={showRadius} />

          {/* Fault Lineaments */}
          <FaultLinesOverlay lines={spatialLayers.fault_lines} visible={showFaults} />

          {/* Active Site Marker */}
          <AdvancedMarker
            position={center}
            title={placeLabel || "Selected Borehole Site"}
            zIndex={100}
          >
            <div className="active-site-advanced-marker">
              <div className="marker-sonar-pulse" />
              <div className="marker-core-target">
                <Crosshair size={16} color="#67e8f9" />
              </div>
              <div className="marker-site-label-tooltip">
                <span className="site-name">{placeLabel || "Active Borehole Site"}</span>
                <span className="site-coords mono-tabular">
                  {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                </span>
              </div>
            </div>
          </AdvancedMarker>

          {/* Reference Boreholes with Status-Aware Styling */}
          {showBoreholes &&
            spatialLayers.boreholes.map((bh) => {
              const isSelected = selectedBorehole && selectedBorehole.id === bh.id;
              const stateClass = bh.high_fluoride
                ? "is-fluoride"
                : bh.is_successful
                  ? "is-success"
                  : "is-dry";

              return (
                <AdvancedMarker
                  key={`gmp-bh-${bh.id}`}
                  position={{ lat: bh.latitude, lng: bh.longitude }}
                  title={`${bh.site_code} — ${bh.area_name}`}
                  onClick={() => setSelectedBorehole(bh)}
                  zIndex={isSelected ? 90 : 50}
                >
                  <button
                    type="button"
                    aria-label={`Borehole ${bh.site_code}`}
                    className={`gmp-bh-pin ${stateClass}`}
                  >
                    <Droplets size={13} color="#ffffff" />
                    <span className="hydro-sr-only">{bh.site_code}</span>
                  </button>
                </AdvancedMarker>
              );
            })}

          {/* Selected Borehole InfoWindow */}
          {selectedBorehole && (
            <InfoWindow
              position={{
                lat: selectedBorehole.latitude,
                lng: selectedBorehole.longitude,
              }}
              onCloseClick={() => setSelectedBorehole(null)}
              headerContent={
                <div className="gmp-infowindow-header">
                  <MapPin size={15} color="#0891b2" />
                  <span>
                    {selectedBorehole.site_code} · {selectedBorehole.area_name}
                  </span>
                </div>
              }
            >
              <div className="gmp-infowindow-body">
                <div className="gmp-infowindow-badges">
                  <span
                    className={`gmp-status-tag ${
                      selectedBorehole.is_successful ? "is-ok" : "is-dry"
                    }`}
                  >
                    {selectedBorehole.is_successful ? (
                      <CheckCircle2 size={12} />
                    ) : (
                      <AlertTriangle size={12} />
                    )}
                    {selectedBorehole.is_successful ? "Productive Aquifer" : "Dry / Low Yield"}
                  </span>
                  {selectedBorehole.high_fluoride && (
                    <span className="gmp-status-tag is-warn">High F⁻</span>
                  )}
                </div>

                <div className="gmp-infowindow-grid">
                  <div>
                    <span>Drilled Depth</span>
                    <strong>{selectedBorehole.total_depth_m} m</strong>
                  </div>
                  <div>
                    <span>Tested Yield</span>
                    <strong>{selectedBorehole.yield_m3_hr} m³/h</strong>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onSelectLocation({
                      lat: selectedBorehole.latitude,
                      lng: selectedBorehole.longitude,
                    });
                    setSelectedBorehole(null);
                  }}
                  className="gmp-infowindow-btn"
                >
                  <Crosshair size={13} />
                  <span>Analyze This Location</span>
                </button>
              </div>
            </InfoWindow>
          )}
        </GMap>
      </APIProvider>

      {/* Floating Map Controls HUD */}
      <div className="gmp-map-floating-hud">
        <button
          type="button"
          onClick={() => setMapType("hybrid")}
          className={`gmp-mode-btn ${mapType === "hybrid" ? "is-active" : ""}`}
        >
          <Satellite size={13} />
          <span>Satellite</span>
        </button>
        <button
          type="button"
          onClick={() => setMapType("terrain")}
          className={`gmp-mode-btn ${mapType === "terrain" ? "is-active" : ""}`}
        >
          <Compass size={13} />
          <span>Terrain</span>
        </button>
        <button
          type="button"
          onClick={() => setMapType("roadmap")}
          className={`gmp-mode-btn ${mapType === "roadmap" ? "is-active" : ""}`}
        >
          <Layers size={13} />
          <span>Roadmap</span>
        </button>
      </div>
    </div>
  );
}
