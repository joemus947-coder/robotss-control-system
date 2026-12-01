
/* =====================================
   NEXUS ROBOTICS MANAGEMENT SYSTEM
   ESP32 + ESP32-CAM AI THINKER
===================================== */

const $ = id => document.getElementById(id);

const state = {
    socket: null,
    connected: false,
    cameraConnected: false,
    movement: "stop",
    speed: 50,
    sensors: [null, null, null, null, null],
    commands: 0,
    movementCommands: 0,
    stopCommands: 0,
    sensorUpdates: 0,
    cameraSessions: 0,
    started: Date.now(),
    lastCommand: 0,
    logs: []
};

const config = {
    ws: "ws://192.168.4.1/ws",
    camera: "",
    snapshot: ""
};

let toastTimer;
let cameraTimer;


/* =====================================
   NOTIFICATIONS
===================================== */

function notify(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2500);
}


/* =====================================
   ACTIVITY LOGS
===================================== */

function addLog(message) {
    const time = new Date().toLocaleTimeString();

    state.logs.unshift({message, time});
    state.logs = state.logs.slice(0, 100);

    renderLogs();
}

function renderLogs() {
    $("logsList").innerHTML = state.logs.map(log => `
        <div class="log-item">
            <i class="fa-solid fa-circle-check"></i>
            <div>
                ${escapeHTML(log.message)}
                <small>${escapeHTML(log.time)}</small>
            </div>
        </div>
    `).join("") || "<p class='muted'>No activities recorded.</p>";
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}


/* =====================================
   PAGE NAVIGATION
===================================== */

function showPage(page) {
    document.querySelectorAll(".page").forEach(p => {
        p.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach(link => {
        link.classList.remove("active");
    });

    const target = $(page);

    if (!target) return;

    target.classList.add("active");

    const activeLink = document.querySelector(
        `.nav-link[data-page="${page}"]`
    );

    if (activeLink) activeLink.classList.add("active");

    const title = activeLink
        ? activeLink.textContent.trim()
        : "Dashboard";

    $("pageTitle").textContent = title;
    $("breadcrumb").textContent = title;

    $("sidebar").classList.remove("open");

    if (page === "camera" && config.camera) {
        connectCamera();
    }
}

document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
        showPage(link.dataset.page);
    });
});

document.querySelectorAll("[data-goto]").forEach(button => {
    button.addEventListener("click", () => {
        showPage(button.dataset.goto);
    });
});

$("menuBtn").addEventListener("click", () => {
    $("sidebar").classList.toggle("open");
});


/* =====================================
   ESP32 WEBSOCKET CONNECTION
===================================== */

function connectESP32() {
    if (state.socket) {
        state.socket.onclose = null;
        state.socket.close();
    }

    state.connected = false;
    updateConnectionUI();

    try {
        const socket = new WebSocket(config.ws);
        state.socket = socket;

        socket.onopen = () => {
            state.connected = true;

            updateConnectionUI();
            addLog("ESP32 main controller connected.");

            notify("ESP32 Connected");
        };

        socket.onmessage = event => {
            try {
                const data = JSON.parse(event.data);
                handleESP32Data(data);
            } catch (error) {
                console.error("Invalid ESP32 data:", error);
            }
        };

        socket.onclose = () => {
            if (state.socket !== socket) return;

            state.connected = false;
            updateConnectionUI();

            addLog("ESP32 connection disconnected.");

            setTimeout(() => {
                if (!state.connected && state.socket === socket) {
                    connectESP32();
                }
            }, 4000);
        };

        socket.onerror = () => {
            state.connected = false;
            updateConnectionUI();
        };

    } catch (error) {
        console.error(error);
    }
}

function updateConnectionUI() {
    const connected = state.connected;

    $("connectionText").textContent =
        connected ? "ESP32 Online" : "ESP32 Offline";

    $("robotStatus").textContent =
        connected ? "ONLINE" : "OFFLINE";

    $("robotStatus").style.color =
        connected ? "#22c55e" : "#ef4444";

    $("controlBadge").textContent =
        connected ? "Connected" : "Not Connected";

    $("mainConnection").querySelector(".online-dot").style.background =
        connected ? "#22c55e" : "#ef4444";
}


/* =====================================
   ESP32 DATA HANDLER

   Expected example:
   {
       "sensors": [0,1,1,0,1],
       "status": "running"
   }
===================================== */

function handleESP32Data(data) {
    if (Array.isArray(data.sensors)) {
        state.sensors = data.sensors.slice(0, 5);
        state.sensorUpdates++;

        renderSensors();
    }

    if (typeof data.status === "string") {
        $("movementStatus").textContent = data.status;
        $("analyticsMovement").textContent = data.status;
    }

    if (typeof data.speed === "number") {
        updateSpeedDisplay(data.speed);
    }

    if (typeof data.movement === "string") {
        state.movement = data.movement;
    }

    updateAnalytics();
}


/* =====================================
   MOTOR CONTROL
===================================== */

function sendCommand(command) {
    if (!state.connected || !state.socket ||
        state.socket.readyState !== WebSocket.OPEN) {

        notify("ESP32 is not connected.");
        return false;
    }

    const payload = {
        command: command,
        speed: state.speed
    };

    state.socket.send(JSON.stringify(payload));

    state.commands++;
    state.lastCommand = Date.now();

    if (command === "stop") {
        state.stopCommands++;
    } else {
        state.movementCommands++;
    }

    state.movement = command;

    $("movementStatus").textContent =
        command === "stop" ? "Stopped" : command;

    $("analyticsMovement").textContent =
        command === "stop" ? "Stopped" : command;

    updateAnalytics();

    return true;
}

function moveRobot(direction) {
    if (state.movement === direction) return;

    if (sendCommand(direction)) {
        state.movement = direction;
        addLog("Robot movement: " + direction);
    }
}

function stopRobot() {
    if (sendCommand("stop")) {
        state.movement = "stop";
        addLog("Robot stopped.");
    }
}


/* =====================================
   DIRECTION BUTTONS
===================================== */

document.querySelectorAll("[data-move]").forEach(button => {

    const startMove = event => {
        event.preventDefault();

        if (button.dataset.pointer) return;

        button.dataset.pointer = "active";
        button.classList.add("pressed");

        moveRobot(button.dataset.move);
    };

    const endMove = event => {
        if (event) event.preventDefault();

        if (!button.dataset.pointer) return;

        delete button.dataset.pointer;
        button.classList.remove("pressed");

        if (state.movement === button.dataset.move) {
            stopRobot();
        }
    };

    button.addEventListener("pointerdown", startMove);
    button.addEventListener("pointerup", endMove);
    button.addEventListener("pointercancel", endMove);
    button.addEventListener("lostpointercapture", endMove);
});

$("stopBtn").addEventListener("click", stopRobot);


/* =====================================
   KEYBOARD CONTROL
===================================== */

const keys = {
    w: "forward",
    ArrowUp: "forward",
    s: "backward",
    ArrowDown: "backward",
    a: "left",
    ArrowLeft: "left",
    d: "right",
    ArrowRight: "right"
};

document.addEventListener("keydown", event => {
    if (event.repeat) return;

    if (event.code === "Space") {
        if (document.activeElement?.tagName === "INPUT") return;
        event.preventDefault();
        stopRobot();
        return;
    }

    const direction = keys[event.key];

    if (direction && !isTyping()) {
        event.preventDefault();
        moveRobot(direction);
    }
});

document.addEventListener("keyup", event => {
    const direction = keys[event.key];

    if (direction && state.movement === direction) {
        stopRobot();
    }
});

function isTyping() {
    const element = document.activeElement;

    return element &&
        ["INPUT", "TEXTAREA"].includes(element.tagName);
}


/* =====================================
   SPEED CONTROL
===================================== */

$("speedSlider").addEventListener("input", event => {
    updateSpeedDisplay(Number(event.target.value));
});

function updateSpeedDisplay(value) {
    state.speed = Math.max(0, Math.min(100, value));

    $("speedValue").textContent = state.speed + "%";
    $("controllerSpeed").innerHTML = state.speed + "<span>%</span>";
}


/* =====================================
   EMERGENCY STOP
===================================== */

$("emergencyBtn").addEventListener("click", () => {
    stopRobot();

    addLog("EMERGENCY STOP activated.");
    notify("Emergency stop command sent.");
});


/* =====================================
   SENSOR DISPLAY
===================================== */

function renderSensors() {
    const html = state.sensors.map((value, index) => {

        const available = value !== null;
        const detected = Number(value) === 1;

        return `
            <div class="sensor-item">
                <i class="fa-solid fa-satellite-dish"></i>
                <h4>IR SENSOR ${index + 1}</h4>
                <strong style="color:${
                    !available ? "#8b9bb2" :
                    detected ? "#22c55e" : "#f59e0b"
                }">
                    ${!available ? "NO DATA" :
                    detected ? "DETECTED" : "CLEAR"}
                </strong>
                <small>Value: ${available ? escapeHTML(value) : "--"}</small>
            </div>
        `;
    }).join("");

    $("dashboardSensors").innerHTML = html;
    $("allSensors").innerHTML = html;

    const count = state.sensors.filter(v => v !== null).length;

    $("sensorCount").textContent = count + " / 5";

    $("sensorBadge").textContent =
        count === 5 ? "Receiving Data" : "Incomplete Data";
}


/* =====================================
   ESP32-CAM
===================================== */

function connectCamera() {
    if (!config.camera) {
        notify("Configure camera IP in Settings first.");
        return;
    }

    const preview = $("cameraPreview");
    const large = $("cameraLarge");

    preview.onload = cameraLoaded;
    large.onload = cameraLoaded;

    preview.onerror = cameraFailed;
    large.onerror = cameraFailed;

    preview.src = config.camera;
    large.src = config.camera;

    $("cameraAddressLabel").textContent = config.camera;

    addLog("Camera connection requested.");
}

function cameraLoaded() {
    state.cameraConnected = true;

    $("cameraPreview").classList.add("visible");
    $("cameraLarge").classList.add("visible");

    $("cameraPlaceholder").style.display = "none";
    $("largeCameraPlaceholder").style.display = "none";

    $("cameraStatus").textContent = "ONLINE";
    $("cameraStatus").style.color = "#22c55e";

    $("cameraBadge").textContent = "Connected";
    $("cameraPageBadge").textContent = "Connected";

    if (!state.cameraCounted) {
        state.cameraSessions++;
        state.cameraCounted = true;
        updateAnalytics();
    }
}

function cameraFailed() {
    state.cameraConnected = false;

    $("cameraPreview").classList.remove("visible");
    $("cameraLarge").classList.remove("visible");

    $("cameraPlaceholder").style.display = "flex";
    $("largeCameraPlaceholder").style.display = "flex";

    $("cameraStatus").textContent = "OFFLINE";
    $("cameraStatus").style.color = "#ef4444";

    $("cameraBadge").textContent = "Disconnected";
    $("cameraPageBadge").textContent = "Offline";

    state.cameraCounted = false;
}

$("connectCameraBtn").addEventListener("click", connectCamera);


/* =====================================
   CAMERA SNAPSHOT
===================================== */

$("snapshotBtn").addEventListener("click", () => {
    if (!config.snapshot) {
        notify("Configure snapshot URL first.");
        return;
    }

    const link = document.createElement("a");

    link.href = config.snapshot;
    link.download = "nexus-robot-snapshot.jpg";

    document.body.appendChild(link);
    link.click();
    link.remove();

    addLog("Camera snapshot requested.");
});


/* =====================================
   CAMERA FULLSCREEN
===================================== */

$("fullscreenBtn").addEventListener("click", async () => {
    const camera = $("cameraLarge");

    try {
        if (!document.fullscreenElement) {
            await camera.requestFullscreen();
        } else {
            await document.exitFullscreen();
        }
    } catch (error) {
        notify("Fullscreen not supported.");
    }
});


/* =====================================
   SETTINGS
===================================== */

function loadSettings() {
    $("wsAddress").value = config.ws;
    $("cameraAddress").value = config.camera;
    $("snapshotAddress").value = config.snapshot;
}

$("saveSettingsBtn").addEventListener("click", () => {
    const ws = $("wsAddress").value.trim();
    const camera = $("cameraAddress").value.trim();
    const snapshot = $("snapshotAddress").value.trim();

    if (!ws.startsWith("ws://") && !ws.startsWith("wss://")) {
        notify("Invalid WebSocket URL.");
        return;
    }

    if (camera && !/^https?:\/\//i.test(camera)) {
        notify("Invalid camera URL.");
        return;
    }

    if (snapshot && !/^https?:\/\//i.test(snapshot)) {
        notify("Invalid snapshot URL.");
        return;
    }

    config.ws = ws;
    config.camera = camera;
    config.snapshot = snapshot;

    localStorage.setItem("nexusSettings", JSON.stringify(config));

    addLog("System settings updated.");

    notify("Settings saved.");

    connectESP32();
    cameraFailed();
});

function restoreSettings() {
    try {
        const saved = JSON.parse(
            localStorage.getItem("nexusSettings")
        );

        if (saved) {
            config.ws = saved.ws || config.ws;
            config.camera = saved.camera || "";
            config.snapshot = saved.snapshot || "";
        }
    } catch (error) {
        console.error(error);
    }
}


/* =====================================
   ANALYTICS
===================================== */

function updateAnalytics() {
    $("commandCount").textContent = state.commands;
    $("movementCommands").textContent = state.movementCommands;
    $("stopCommands").textContent = state.stopCommands;
    $("sensorUpdates").textContent = state.sensorUpdates;
    $("cameraSessions").textContent = state.cameraSessions;
}


/* =====================================
   CLEAR LOGS
===================================== */

$("clearLogsBtn").addEventListener("click", () => {
    state.logs = [];
    renderLogs();
    notify("Activity logs cleared.");
});


/* =====================================
   REFRESH
===================================== */

$("refreshBtn").addEventListener("click", () => {
    connectESP32();

    if (config.camera) {
        connectCamera();
    }

    notify("Reconnecting devices...");
});


/* =====================================
   DATE AND UPTIME
===================================== */

function updateClock() {
    $("currentDate").textContent =
        new Date().toLocaleDateString("en-MY", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });

    const seconds = Math.floor(
        (Date.now() - state.started) / 1000
    );

    const minutes = Math.floor(seconds / 60);

    $("uptime").textContent =
        String(Math.floor(minutes / 60)).padStart(2, "0") + ":" +
        String(minutes % 60).padStart(2, "0");
}


/* =====================================
   INITIALIZATION
===================================== */

function initialize() {
    restoreSettings();
    loadSettings();

    renderSensors();
    renderLogs();

    updateClock();
    updateSpeedDisplay(50);

    connectESP32();

    setInterval(updateClock, 1000);

    addLog("NEXUS Robotics System initialized.");
}

initialize();
