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
const unsupported = new Set(['magnetometer', 'pressure', 'temperature', 'ambientLight']);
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
    store('compass', { heading: event.webkitCompassHeading, accuracy: event.webkitCompassAccuracy >= 0 ? event.webkitCompassAccuracy : null }, timestamp);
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
        if (o === 'pending') window.addEventListener('deviceorientation', orientation);
        running = m === 'pending' || o === 'pending';
    }).finally(() => { starting = null; });
    return starting;
}
export function stop() {
    if (starting) return starting.then(stop);
    window.removeEventListener('devicemotion', motion);
    window.removeEventListener('deviceorientation', orientation);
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
