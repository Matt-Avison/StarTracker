// Shared browser sensor adapter. No DOM or view dependencies.
// Device frame: +X right, +Y up, +Z out of screen in portrait.
// Timestamps are browser event receipt times, not hardware sample times.
const schema = {
    acceleration: ['m/s²', ['x', 'y', 'z']],
    gravityAcceleration: ['m/s²', ['x', 'y', 'z']],
    angularVelocity: ['°/s', ['x', 'y', 'z']],
    orientation: ['°', ['alpha', 'beta', 'gamma']],
    compass: ['°', ['heading', 'accuracy']],
    magnetometer: ['µT', ['x', 'y', 'z']],
    pressure: ['hPa', ['value']],
    temperature: ['°C', ['value']],
    ambientLight: ['lux', ['value']],
    motionInterval: ['ms', ['value']],
    motionRate: ['Hz', ['value']]
};
const optionalSensors = { magnetometer: 'Magnetometer', ambientLight: 'AmbientLightSensor' };
const unsupported = new Set(['pressure', 'temperature']);
const sensors = new Map();
let appleHeading = false;
let absoluteHeading = false;
const motionKeys = ['acceleration', 'gravityAcceleration', 'angularVelocity', 'motionInterval', 'motionRate'];
const orientationKeys = ['orientation', 'compass'];
const state = {};
let running = false;
let starting = null;
let previous = null;
let rate = null;
function reset(keys, status) {
    for (const key of keys) {
        const [unit, fields] = schema[key];
        state[key] = { unit, timestamp: null, status, ...Object.fromEntries(fields.map(f => [f, null])) };
    }
}
reset(Object.keys(schema), 'pending');
reset(unsupported, 'unavailable');
for (const [key, api] of Object.entries(optionalSensors)) {
    if (typeof window[api] !== 'function') reset([key], 'unavailable');
}
function store(key, values, timestamp) {
    const [unit, fields] = schema[key];
    const data = Object.fromEntries(fields.map(f => [f, Number.isFinite(values?.[f]) ? values[f] : null]));
    state[key] = { ...data, unit, timestamp, status: Object.values(data).some(v => v !== null) ? 'available' : 'unavailable' };
}
function motion(event) {
    const timestamp = Date.now();
    const now = performance.now();
    if (previous !== null && now > previous) {
        const instant = 1000 / (now - previous);
        rate = rate === null ? instant : 0.9 * rate + 0.1 * instant;
    }
    previous = now;
    store('acceleration', event.acceleration, timestamp);
    store('gravityAcceleration', event.accelerationIncludingGravity, timestamp);
    const r = event.rotationRate;
    store('angularVelocity', { x: r?.beta, y: r?.gamma, z: r?.alpha }, timestamp);
    store('motionInterval', { value: event.interval }, timestamp);
    store('motionRate', { value: rate }, timestamp);
}
function orientation(event) {
    const timestamp = Date.now();
    store('orientation', event, timestamp);
    if (Number.isFinite(event.webkitCompassHeading) && event.webkitCompassHeading >= 0) {
        appleHeading = true;
        store('compass', { heading: event.webkitCompassHeading % 360,
            accuracy: event.webkitCompassAccuracy >= 0 ? event.webkitCompassAccuracy : null }, timestamp);
    } else if (!appleHeading && event.absolute === true) {
        absoluteOrientation(event);
    } else if (!appleHeading && !absoluteHeading) {
        reset(['compass'], 'unavailable');
    }
}
function absoluteOrientation(event) {
    if (appleHeading || !Number.isFinite(event.alpha)) return;
    absoluteHeading = true;
    // Absolute alpha is Earth-referenced; heading is clockwise from north.
    store('compass', { heading: ((360 - event.alpha) % 360 + 360) % 360,
        accuracy: null }, Date.now());
}
function startOptional(key, api) {
    if (!window.isSecureContext || typeof window[api] !== 'function') {
        reset([key], 'unavailable');
        return false;
    }
    let sensor;
    try {
        sensor = new window[api]();
        sensors.set(key, sensor);
        reset([key], 'pending');
        sensor.addEventListener('reading', () => {
            if (sensors.get(key) !== sensor) return;
            store(key, key === 'magnetometer' ? sensor : { value: sensor.illuminance }, Date.now());
        });
        sensor.addEventListener('error', event => {
            if (sensors.get(key) !== sensor) return;
            sensors.delete(key);
            try { sensor.stop(); } catch {}
            reset([key], event.error?.name === 'NotAllowedError' ? 'denied' : 'unavailable');
        });
        sensor.start();
        return true;
    } catch (error) {
        sensors.delete(key);
        try { sensor?.stop(); } catch {}
        reset([key], error.name === 'NotAllowedError' || error.name === 'SecurityError' ? 'denied' : 'unavailable');
        return false;
    }
}
async function permission(api) {
    if (!api || !window.isSecureContext) return 'unavailable';
    try {
        return typeof api.requestPermission === 'function' && await api.requestPermission() !== 'granted' ? 'denied' : 'pending';
    } catch { return 'denied'; }
}
// Call from a user gesture. Acquisition persists across views until stop().
export function start() {
    if (running) return Promise.resolve();
    if (starting) return starting;
    starting = Promise.all([permission(window.DeviceMotionEvent), permission(window.DeviceOrientationEvent)]).then(([m, o]) => {
        reset(motionKeys, m);
        reset(orientationKeys, o);
        if (m === 'pending') window.addEventListener('devicemotion', motion);
        if (o === 'pending') {
            window.addEventListener('deviceorientation', orientation);
            window.addEventListener('deviceorientationabsolute', absoluteOrientation);
        }
        const optionalStarted = Object.entries(optionalSensors).map(([key, api]) => startOptional(key, api));
        running = m === 'pending' || o === 'pending' || optionalStarted.some(Boolean);
    }).finally(() => { starting = null; });
    return starting;
}
export function stop() {
    if (starting) return starting.then(stop);
    window.removeEventListener('devicemotion', motion);
    window.removeEventListener('deviceorientation', orientation);
    window.removeEventListener('deviceorientationabsolute', absoluteOrientation);
    for (const [key, sensor] of sensors) {
        sensors.delete(key);
        try { sensor.stop(); } catch {}
    }
    for (const [key, api] of Object.entries(optionalSensors)) {
        reset([key], typeof window[api] === 'function' ? 'pending' : 'unavailable');
    }
    appleHeading = absoluteHeading = false;
    running = false;
    previous = rate = null;
    reset([...motionKeys, ...orientationKeys], 'pending');
}
export function getMeasurement(key) {
    if (!state[key]) throw new Error(`Unknown measurement: ${key}`);
    const sample = { ...state[key] };
    if (sample.status === 'available' && Date.now() - sample.timestamp > 2000) sample.status = 'stale';
    return sample;
}
export const getAcceleration = () => getMeasurement('acceleration');
export const getAccelerationIncludingGravity = () => getMeasurement('gravityAcceleration');
export const getAngularVelocity = () => getMeasurement('angularVelocity');
export const getOrientation = () => getMeasurement('orientation');
export const getCompassHeading = () => getMeasurement('compass');
export const getMagnetometer = () => getMeasurement('magnetometer');
export const getPressure = () => getMeasurement('pressure');
export const getTemperature = () => getMeasurement('temperature');
export const getAmbientLight = () => getMeasurement('ambientLight');
export const getSnapshot = () => Object.fromEntries(Object.keys(schema).map(key => [key, getMeasurement(key)]));
export const getStatus = () => ({ running, starting: Boolean(starting) });
