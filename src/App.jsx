import { useState, useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Popup,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./App.css";


const initialRiders = [
  { id: 1, name: "Akash Singh", bike: "Lead Rider", initials: "AS", color: "blue", status: "You", battery: 86 },
  { id: 2, name: "Rider 02", bike: "Royal Enfield", initials: "R2", color: "purple", status: "Connected", battery: 72 },
  { id: 3, name: "Rider 03", bike: "KTM Duke", initials: "R3", color: "orange", status: "Connected", battery: 54 },
  { id: 4, name: "Rider 04", bike: "Bajaj Dominar", initials: "R4", color: "green", status: "Last seen: demo", battery: 31 },
];

function RecenterMap({ location }) {
  const map = useMap();

  useEffect(() => {
    if (location) {
      map.setView(
        [location.latitude, location.longitude],
        15
      );
    }
  }, [location, map]);

  return null;
}

function App() {
  const [riders] = useState(initialRiders);
  const [location, setLocation] = useState(null);
  const [gpsError, setGpsError] = useState("");
  const [gpsLoading, setGpsLoading] = useState(false);
  const [rideCode, setRideCode] = useState("");
  const [notice, setNotice] = useState("");
  const [rideStarted, setRideStarted] = useState(false);
  const [activeTab, setActiveTab] = useState("Overview");

  function getMyLocation() {
    if (!navigator.geolocation) {
      setGpsError("Your browser does not support GPS location.");
      return;
    }

    setGpsLoading(true);
    setGpsError("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Math.round(position.coords.accuracy),
        });
        setGpsLoading(false);
        setNotice("Your current location was retrieved successfully.");
      },
      (error) => {
        setGpsLoading(false);

        const messages = {
          1: "Location permission denied. Allow location access in your browser.",
          2: "Location is currently unavailable. Check your device location settings.",
          3: "Location request timed out. Please try again.",
        };

        setGpsError(messages[error.code] || "Unable to retrieve your location.");
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }

  function createRide() {
    const code = "RIDE-" + Math.random().toString(36).slice(2, 6).toUpperCase();
    setRideCode(code);
    setRideStarted(true);
    setNotice("Demo ride created! Share the code with your group.");
  }

  async function copyCode() {
    if (!rideCode) return;
    try {
      await navigator.clipboard.writeText(rideCode);
      setNotice("Ride code copied!");
    } catch {
      setNotice("Your ride code is " + rideCode);
    }
  }

  const navItems = [
    { icon: "◫", label: "Overview" },
    { icon: "⌖", label: "Live Ride" },
    { icon: "♧", label: "My Groups" },
    { icon: "◷", label: "Ride History" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">🏍</div>
          <div>
            <h2>RideSafe<span>.</span></h2>
            <p>RIDE TOGETHER</p>
          </div>
        </div>

        <div className="side-label">WORKSPACE</div>
        <nav className="nav-list">
          {navItems.map((item) => (
            <button
              key={item.label}
              className={`nav-item ${activeTab === item.label ? "active" : ""}`}
              onClick={() => {
                setActiveTab(item.label);
                if (item.label !== "Overview") {
                  setNotice(item.label + " is a demo section. Live features are coming next.");
                }
              }}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
              {item.label === "Live Ride" && rideStarted && (
                <span className="nav-dot" />
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="safety-mini">
            <div className="shield">🛡️</div>
            <h3>Your safety matters</h3>
            <p>Stay connected. Ride responsibly. Reach together.</p>
          </div>
          <div className="profile">
            <div className="avatar blue">AS</div>
            <div className="profile-info">
              <strong>Akash Singh</strong>
              <span>Group administrator</span>
            </div>
            <span className="more">•••</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> {activeTab}</div>
          <div className="top-actions">
            <span className="demo-pill"><i /> DEMO MODE</span>
            <button className="icon-button" title="Notifications" onClick={() => setNotice("No new notifications.")}>♧</button>
            <div className="avatar blue small-avatar">AS</div>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <p className="eyebrow">SUNDAY RIDE CLUB</p>
              <h1>Ride safe, <span>ride together.</span></h1>
              <p className="subheading">
                Your ride, your people, one connected journey.
              </p>
            </div>
            <button className="primary-button" onClick={createRide}>
              <span>＋</span> Start a ride
            </button>
          </section>

          {notice && (
            <div className="notice">
              <span>{notice}</span>
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}

          <section className="panel gps-panel">
            <div>
              <h2>My current location</h2>
              <p>Retrieve your device's GPS coordinates.</p>
            </div>

            <button
              className="primary-button"
              onClick={getMyLocation}
              disabled={gpsLoading}
            >
              {gpsLoading ? "Getting location..." : "⌖ Get my location"}
            </button>

            {gpsError && <p className="gps-error">{gpsError}</p>}

            {location && (
              <div className="gps-details">
                <p>
                  <strong>Latitude:</strong> {location.latitude}
                </p>
                <p>
                  <strong>Longitude:</strong> {location.longitude}
                </p>
                <p>
                  <strong>Accuracy:</strong> approximately {location.accuracy} metres
                </p>

                <a
                  href={`https://www.google.com/maps?q=${location.latitude},${location.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open my location in Google Maps ↗
                </a>
              </div>
            )}
          </section>

          <section className="stats-grid">
            <div className="stat-card">
              <div className="stat-top">
                <span>Riders in group</span>
                <span className="stat-icon violet">♧</span>
              </div>
              <div className="stat-number">{riders.length}<span className="stat-unit"> riders</span></div>
              <p className="stat-foot"><span className="green-text">●</span> Sample group members</p>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Ride status</span>
                <span className="stat-icon orange">⌖</span>
              </div>
              <div className="stat-number status-number">{rideStarted ? "Ready" : "Not started"}</div>
              <p className="stat-foot">{rideStarted ? "Demo ride created" : "Start when your group is ready"}</p>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Distance</span>
                <span className="stat-icon cyan">↗</span>
              </div>
              <div className="stat-number">0.0 <span className="stat-unit">km</span></div>
              <p className="stat-foot">No GPS data recorded</p>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Safety checks</span>
                <span className="stat-icon green">✓</span>
              </div>
              <div className="stat-number">Ready</div>
              <p className="stat-foot">Demo checklist available below</p>
            </div>
          </section>

          <section className="content-grid">
            <div className="panel map-panel">
              <div className="panel-header">
                <div>
                  <h2>Ride overview</h2>
                  <p>Keep your group on the same journey</p>
                </div>
                <span className="map-badge"><span /> Preview map</span>
              </div>

              <div className="real-map-wrap">
                <MapContainer
                  center={[20.5937, 78.9629]}
                  zoom={5}
                  scrollWheelZoom={true}
                  className="real-map"
                >
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />

                  <RecenterMap location={location} />

                  {location && (
                    <CircleMarker
                      center={[location.latitude, location.longitude]}
                      radius={9}
                      pathOptions={{
                        color: "#ffffff",
                        weight: 3,
                        fillColor: "#7569f4",
                        fillOpacity: 1,
                      }}
                    >
                      <Popup>
                        <div>
                          <strong>Your current location</strong>
                          <br />
                          Latitude: {location.latitude}
                          <br />
                          Longitude: {location.longitude}
                          <br />
                          Accuracy: approximately {location.accuracy} metres
                        </div>
                      </Popup>
                    </CircleMarker>
                  )}
                </MapContainer>

                {!location && (
                  <div className="map-location-hint">
                    Click "Get my location" to show your position on the map.
                  </div>
                )}
              </div>

              <div className="map-footer">
                <div className="legend"><span className="legend-dot blue-dot" /> You</div>
                <div className="legend"><span className="legend-dot purple-dot" /> Group riders</div>
                <div className="legend"><span className="legend-dot green-dot" /> Destination</div>
                <button className="text-button" onClick={() => setNotice("Real maps and GPS tracking will be added in the next stage.")}>
                  Map details ↗
                </button>
              </div>
            </div>

            <div className="panel riders-panel">
              <div className="panel-header">
                <div>
                  <h2>Your riders</h2>
                  <p>People in your demo group</p>
                </div>
                <span className="count-badge">{riders.length}</span>
              </div>

              <div className="rider-list">
                {riders.map((rider) => (
                  <div className="rider-row" key={rider.id}>
                    <div className={`avatar ${rider.color}`}>{rider.initials}</div>
                    <div className="rider-info">
                      <strong>{rider.name}</strong>
                      <span>{rider.bike}</span>
                    </div>
                    <div className="rider-status">
                      <span className={`status-dot ${rider.id === 4 ? "muted-dot" : ""}`} />
                      <span>{rider.status}</span>
                    </div>
                  </div>
                ))}
              </div>

              <button className="secondary-button full-button" onClick={() => setNotice("Adding real riders requires the backend and group-joining feature.")}>
                ＋ Invite a rider
              </button>
              <p className="panel-footnote">Sample profiles · No riders connected yet</p>
            </div>
          </section>

          <section className="bottom-grid">
            <div className="panel ride-code-panel">
              <div className="section-icon">🔗</div>
              <div className="bottom-copy">
                <h3>{rideStarted ? "Your demo ride is ready" : "Start your next adventure"}</h3>
                <p>
                  {rideStarted
                    ? "Your local demo ride code has been generated."
                    : "Create a ride and get a shareable code for your group."}
                </p>
                {rideCode && (
                  <div className="ride-code">
                    <strong>{rideCode}</strong>
                    <button onClick={copyCode}>Copy code</button>
                  </div>
                )}
              </div>
              {!rideStarted && (
                <button className="primary-button compact-button" onClick={createRide}>
                  Create ride →
                </button>
              )}
            </div>

            <div className="panel checklist-panel">
              <div className="checklist-title">
                <div>
                  <h3>Pre-ride checklist</h3>
                  <p>Before you hit the road</p>
                </div>
                <span>🛡️</span>
              </div>
              <Checklist />
            </div>
          </section>

          <footer className="footer">
            <span>RideSafe © 2026</span>
            <span>Built for safer group rides <span className="footer-heart">♥</span></span>
            <span>Prototype · Not for emergency use</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

function Checklist() {
  const [checked, setChecked] = useState([false, false, false, false]);
  const items = [
    "Helmet and protective gear",
    "Fuel and bike condition",
    "Phones charged",
    "Route discussed with group",
  ];

  return (
    <div className="checklist-items">
      {items.map((item, index) => (
        <label className="check-item" key={item}>
          <input
            type="checkbox"
            checked={checked[index]}
            onChange={() =>
              setChecked((previous) =>
                previous.map((value, i) => i === index ? !value : value)
              )
            }
          />
          <span className="custom-check">{checked[index] ? "✓" : ""}</span>
          <span className={checked[index] ? "checked-label" : ""}>{item}</span>
        </label>
      ))}
      <div className="check-progress">
        <div className="progress-track">
          <div style={{ width: `${checked.filter(Boolean).length * 25}%` }} />
        </div>
        <span>{checked.filter(Boolean).length}/4 completed</span>
      </div>
    </div>
  );
}

export default App;
