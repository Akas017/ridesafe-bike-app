import { useState, useEffect, useRef } from "react";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Popup,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "./App.css";


const API_BASE = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const WS_BASE = API_BASE.replace(/^https:/, "wss:").replace(/^http:/, "ws:");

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

function distanceBetweenMeters(a, b) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(h)));
}

function App() {
  const [remoteRiders, setRemoteRiders] = useState([]);
  const [distanceKm, setDistanceKm] = useState(() => {
    const saved = Number(sessionStorage.getItem("ridesafe_distance_km") || 0);
    return Number.isFinite(saved) && saved >= 0 ? saved : 0;
  });
  const [lastGpsUpdate, setLastGpsUpdate] = useState(null);
  const lastTrackedLocationRef = useRef(null);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [connectionStatus, setConnectionStatus] = useState("Disconnected");
  const socketRef = useRef(null);
  const watchIdRef = useRef(null);
  const myRiderIdRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const shouldReconnectRef = useRef(false);
  const activeCodeRef = useRef("");
  const riders = [
    { id: "you", name: "You", bike: "Your device", initials: "ME", color: "blue", status: connectionStatus === "Connected" ? "Connected" : "You" },
    ...remoteRiders.map((rider, index) => ({
      id: rider.rider_id,
      name: `Rider ${String(index + 2).padStart(2, "0")}`,
      bike: "Group rider",
      initials: `R${index + 2}`,
      color: "purple",
      status: "Connected",
    })),
  ];

  useEffect(() => {
    // Restore the current tab's ride after a refresh. sessionStorage survives
    // reloads in this tab, but is cleared when the tab/session is closed.
    const savedCode = sessionStorage.getItem("ridesafe_active_ride_code");
    if (savedCode && /^[A-F0-9]{6}$/.test(savedCode)) {
      setRideCode(savedCode);
      setJoinCodeInput(savedCode);
      connectToRide(savedCode);
    }

    return () => {
      // Avoid reconnecting while the component is being torn down.
      shouldReconnectRef.current = false;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      socketRef.current?.close();
    };
  }, []);

  function disconnectRide() {
    // A user-requested leave must not trigger automatic reconnection.
    shouldReconnectRef.current = false;
    activeCodeRef.current = "";
    sessionStorage.removeItem("ridesafe_active_ride_code");
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    socketRef.current?.close(1000, "Rider left ride");
    socketRef.current = null;
    myRiderIdRef.current = null;
    setRemoteRiders([]);
    setDistanceKm(0);
    sessionStorage.removeItem("ridesafe_distance_km");
    lastTrackedLocationRef.current = null;
    setLastGpsUpdate(null);
    setConnectionStatus("Disconnected");
    setRideStarted(false);
    setRideCode("");
    setJoinCodeInput("");
    setNotice("You left the ride.");
  }

  function connectToRide(code) {
    const normalizedCode = code.trim().toUpperCase();
    if (!/^[A-F0-9]{6}$/.test(normalizedCode)) {
      setNotice("Enter a valid 6-character ride code.");
      return;
    }

    const previouslySavedCode = sessionStorage.getItem("ridesafe_active_ride_code");
    if (previouslySavedCode && previouslySavedCode !== normalizedCode) {
      setDistanceKm(0);
      sessionStorage.removeItem("ridesafe_distance_km");
      lastTrackedLocationRef.current = null;
      setLastGpsUpdate(null);
    }

    shouldReconnectRef.current = true;
    activeCodeRef.current = normalizedCode;
    sessionStorage.setItem("ridesafe_active_ride_code", normalizedCode);
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    socketRef.current?.close();
    if (watchIdRef.current !== null) {
      navigator.geolocation?.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setRemoteRiders([]);
    setGpsError("");
    setConnectionStatus("Connecting...");

    const socket = new WebSocket(`${WS_BASE}/ws/rides/${normalizedCode}`);
    socketRef.current = socket;

    socket.onopen = () => {
      if (socketRef.current !== socket) return;
      setRideCode(normalizedCode);
      setRideStarted(true);
      setConnectionStatus("Connected");
      setNotice("Connected to ride. Allow location access to share your position.");
      if (!navigator.geolocation) {
        setGpsError("This browser does not support location sharing.");
        return;
      }

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          const nextLocation = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: Math.round(position.coords.accuracy),
          };
          setLocation(nextLocation);
          setLastGpsUpdate(Date.now());

          // Estimate distance from consecutive GPS fixes. Ignore tiny GPS drift
          // and implausibly large jumps caused by inaccurate fixes.
          const previousLocation = lastTrackedLocationRef.current;
          if (previousLocation) {
            const deltaMeters = distanceBetweenMeters(previousLocation, nextLocation);
            const driftThreshold = Math.max(
              8,
              Math.min(25, (previousLocation.accuracy + nextLocation.accuracy) * 0.08)
            );
            if (deltaMeters >= driftThreshold && deltaMeters <= 1000) {
              setDistanceKm((currentKm) => {
                const nextKm = currentKm + deltaMeters / 1000;
                sessionStorage.setItem("ridesafe_distance_km", String(nextKm));
                return nextKm;
              });
            }
          }
          lastTrackedLocationRef.current = nextLocation;

          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({
              type: "location",
              lat: nextLocation.latitude,
              lng: nextLocation.longitude,
              accuracy: nextLocation.accuracy,
            }));
          }
        },
        (error) => {
          const messages = {
            1: "Location permission denied. Enable location to share your position.",
            2: "Location is unavailable. Check your device settings.",
            3: "Location request timed out. Try again.",
          };
          setGpsError(messages[error.code] || "Unable to share your location.");
        },
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
      );
    };

    socket.onmessage = (event) => {
      if (socketRef.current !== socket) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      if (message.type === "welcome") {
        myRiderIdRef.current = message.rider_id;
        setRemoteRiders((message.riders || []).filter(
          (rider) => rider.rider_id !== message.rider_id
        ));
      } else if (message.type === "rider_location") {
        setRemoteRiders((current) => [
          ...current.filter((rider) => rider.rider_id !== message.rider_id),
          message,
        ]);
      } else if (message.type === "rider_left") {
        setRemoteRiders((current) =>
          current.filter((rider) => rider.rider_id !== message.rider_id)
        );
      }
    };

    socket.onerror = () => {
      setConnectionStatus("Connection error");
      setNotice("Could not connect. Check the backend URL and try again.");
    };

    socket.onclose = (event) => {
      if (socketRef.current !== socket) return;

      setConnectionStatus("Disconnected");
      if (watchIdRef.current !== null) {
        navigator.geolocation?.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      socketRef.current = null;

      if (event.code === 1008) {
        // The backend rejected the code, so don't retry forever.
        shouldReconnectRef.current = false;
        activeCodeRef.current = "";
        sessionStorage.removeItem("ridesafe_active_ride_code");
        setNotice("Ride not found or ride code invalid. Create a new ride or check the code.");
        setRideStarted(false);
        setRideCode("");
        return;
      }

      if (shouldReconnectRef.current && activeCodeRef.current) {
        setConnectionStatus("Reconnecting...");
        setNotice("Connection interrupted. Trying to reconnect to your ride...");
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          if (shouldReconnectRef.current && activeCodeRef.current) {
            connectToRide(activeCodeRef.current);
          }
        }, 1500);
      }
    };
  }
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

  async function createRide() {
    try {
      setNotice("Creating ride...");
      const response = await fetch(`${API_BASE}/api/rides`, { method: "POST" });
      if (!response.ok) throw new Error(`Server returned ${response.status}`);
      const data = await response.json();
      setRideCode(data.ride_code);
      setJoinCodeInput(data.ride_code);
      connectToRide(data.ride_code);
    } catch (error) {
      setNotice(`Could not create ride: ${error.message}. Is the FastAPI backend running?`);
    }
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
            <span className="demo-pill"><i /> {rideStarted ? "LIVE RIDE" : "READY"}</span>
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
              <p className="stat-foot"><span className="green-text">●</span> Live ride members</p>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Ride status</span>
                <span className="stat-icon orange">⌖</span>
              </div>
              <div className="stat-number status-number">{rideStarted ? "Ready" : "Not started"}</div>
              <p className="stat-foot">{rideStarted ? connectionStatus : "Start when your group is ready"}</p>
            </div>
            <div className="stat-card">
              <div className="stat-top">
                <span>Distance</span>
                <span className="stat-icon cyan">↗</span>
              </div>
              <div className="stat-number">{distanceKm.toFixed(2)} <span className="stat-unit">km</span></div>
              <p className="stat-foot">
                {lastGpsUpdate
                  ? `GPS updated ${new Date(lastGpsUpdate).toLocaleTimeString()}`
                  : location
                    ? "Location available; start a ride to record distance"
                    : "No GPS data recorded"}
              </p>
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

                  {remoteRiders.map((rider) => (
                    <CircleMarker
                      key={rider.rider_id}
                      center={[rider.lat, rider.lng]}
                      radius={8}
                      pathOptions={{
                        color: "#ffffff",
                        weight: 2,
                        fillColor: "#8b5cf6",
                        fillOpacity: 1,
                      }}
                    >
                      <Popup>
                        <strong>Group rider</strong>
                        <br />
                        Updated: {new Date(rider.updated_at).toLocaleTimeString()}
                        <br />
                        Accuracy: approximately {Math.round(rider.accuracy)} metres
                      </Popup>
                    </CircleMarker>
                  ))}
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
                <button className="text-button" onClick={() => setNotice("Live rider markers update as other riders share GPS coordinates.")}>
                  Map details ↗
                </button>
              </div>
            </div>

            <div className="panel riders-panel">
              <div className="panel-header">
                <div>
                  <h2>Your riders</h2>
                  <p>Riders currently sharing location</p>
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
              <p className="panel-footnote">{remoteRiders.length} other rider(s) sharing location · {connectionStatus}</p>
            </div>
          </section>

          <section className="bottom-grid">
            <div className="panel ride-code-panel">
              <div className="section-icon">🔗</div>
              <div className="bottom-copy">
                <h3>{rideStarted ? "Your ride is active" : "Start your next adventure"}</h3>
                <p>
                  {rideStarted
                    ? "Share this code with riders you want to join."
                    : "Create a ride and get a shareable code for your group."}
                </p>
                {rideCode && (
                  <div className="ride-code">
                    <strong>{rideCode}</strong>
                    <button onClick={copyCode}>Copy code</button>
                  </div>
                )}
              </div>
              {!rideStarted ? (
                <button className="primary-button compact-button" onClick={createRide}>
                  Create ride →
                </button>
              ) : (
                <button className="secondary-button compact-button" onClick={disconnectRide}>
                  Leave ride
                </button>
              )}
              {!rideStarted && (
                <div className="join-ride-controls" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                  <input
                    aria-label="Ride code to join"
                    value={joinCodeInput}
                    onChange={(event) => setJoinCodeInput(event.target.value.toUpperCase())}
                    placeholder="Enter 6-character code"
                    maxLength={6}
                    style={{ minWidth: 160, padding: "10px 12px", borderRadius: 8, border: "1px solid #d1d5db" }}
                  />
                  <button
                    className="secondary-button compact-button"
                    onClick={() => connectToRide(joinCodeInput)}
                  >
                    Join ride →
                  </button>
                </div>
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
