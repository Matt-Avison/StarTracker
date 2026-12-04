import { start, stop, getStatus, getSnapshot } from './imu.js';
export async function openCamera(video) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1080} } });
    try { video.srcObject = stream; await video.play(); return stream; }
    catch (error) { stream.getTracks().forEach(t => t.stop()); throw error; }
}
export async function capture(video) {
    if (!video.videoWidth || !video.videoHeight) throw new Error('Camera is not ready.');
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const timestamp = Date.now();
    canvas.getContext('2d').drawImage(video, 0, 0);
    const measurement = await sampleIMU().catch(() => ({sensors:null, imuUTC:null})); const sensors = measurement.sensors;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image encoding failed.');
    return { blob, url:URL.createObjectURL(blob), width:canvas.width, height:canvas.height, utc:new Date(timestamp).toISOString(), sensors, imuUTC:measurement.imuUTC, imuSource:'live capture (after shutter request)', timeSource:'live capture request', source:'live camera', timing:'Browser capture request time; not hardware exposure time', screenAngle:screen.orientation?.angle ?? window.orientation ?? null };
}
export async function loadImage(file, source = 'imported image') {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return {blob:file,url,width:img.naturalWidth,height:img.naturalHeight,utc:null,sensors:null,source,filename:file.name,timing:'Original exposure time and IMU unavailable'}; }
    catch(error) { URL.revokeObjectURL(url); throw error; }
}

// Acquire fresh samples only while needed; preserve an existing telemetry session.
export async function sampleIMU() {
    const previous = getStatus();
    const owned = !previous.running && !previous.starting;
    const requested = Date.now();
    try {
        await start();
        const deadline = Date.now() + 1800;
        let sensors;
        do {
            sensors = getSnapshot();
            const g = sensors.gravityAcceleration;
            if (g.status === 'available' && g.timestamp >= requested && ['x','y','z'].every(k => Number.isFinite(g[k]))) {
                return { sensors, imuUTC:new Date(g.timestamp).toISOString(), screenAngle:screen.orientation?.angle ?? window.orientation ?? null };
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        } while (Date.now() < deadline && getStatus().running);
        throw new Error('No fresh IMU gravity sample. Check motion permissions.');
    } finally { if (owned) await stop(); }
}
