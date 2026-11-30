import { LocateFixed, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";

/** Render only the supplied native point; load Leaflet on demand and release maps/observers when vehicle scope ends. */
export default function VehicleMap({ lat, lng }: { lat: number; lng: number }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [initialized, setInitialized] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let map: LeafletMap | undefined;
    let observer: ResizeObserver | undefined;
    Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")])
      .then(([leaflet]) => {
        if (!active || !container.current) return;
        map = leaflet
          .map(container.current, {
            scrollWheelZoom: false,
            trackResize: false,
          })
          .setView([lat, lng], 16);
        mapRef.current = map;
        leaflet
          .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            referrerPolicy: "origin",
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
          })
          .on("tileerror", () => {
            if (active)
              setProblem(
                "Some map tiles could not load. Your reported coordinates are still available below.",
              );
          })
          .addTo(map);
        const label = document.createElement("span");
        label.textContent = "Vehicle position";
        leaflet
          .marker([lat, lng], {
            icon: leaflet.divIcon({
              className: "vehicle-map-pin",
              html: "",
              iconSize: [24, 24],
              iconAnchor: [12, 12],
            }),
            title: "Vehicle position",
            alt: "Vehicle position",
          })
          .bindPopup(label)
          .addTo(map);
        // Keep the geographic centre fixed while desktop/mobile container widths change.
        observer = new ResizeObserver(() =>
          map?.invalidateSize({ animate: false }),
        );
        observer.observe(container.current);
        setInitialized(true);
      })
      .catch(() => {
        if (active)
          setProblem(
            "The map could not load. Your reported coordinates are still available below.",
          );
      });
    return () => {
      active = false;
      observer?.disconnect();
      map?.remove();
      if (mapRef.current === map) mapRef.current = null;
    };
  }, [lat, lng, attempt]);
  /** Retry only the basemap, without another Toyota read or a request to the vehicle. */
  function retryMap() {
    setProblem(null);
    setInitialized(false);
    setAttempt((previous) => previous + 1);
  }
  return (
    <div className="vehicle-map">
      <div className="vehicle-map-frame">
        <div
          ref={container}
          className="vehicle-map-canvas"
          role="region"
          aria-label="Vehicle location map"
        />
        {!initialized && !problem && (
          <span className="vehicle-map-loading" role="status">
            Loading map…
          </span>
        )}
        <button
          className="button secondary vehicle-map-recenter"
          aria-label="Recenter on vehicle"
          disabled={!initialized}
          onClick={() =>
            mapRef.current?.setView([lat, lng], 16, { animate: false })
          }
        >
          <LocateFixed size={17} />
          <span>Recenter</span>
        </button>
      </div>
      {problem && (
        <div className="notice warning vehicle-map-warning" role="alert">
          <span>{problem}</span>
          <button className="text-button" onClick={retryMap}>
            Retry map <RefreshCw size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
