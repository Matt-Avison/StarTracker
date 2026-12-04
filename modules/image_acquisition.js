import { start, getSnapshot } from './imu.js';
export async function openCamera(video) {
    // Request motion permission directly from the initiating user gesture.
    await start();
    const stream = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ideal:'environment'}, width:{ideal:1920}, height:{ideal:1080} } });
    try { video.srcObject = stream; await video.play(); return stream; }
    catch (error) { stream.getTracks().forEach(t => t.stop()); throw error; }
}
export async function capture(video) {
    if (!video.videoWidth || !video.videoHeight) throw new Error('Camera is not ready.');
    const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const timestamp = Date.now(); const sensors = getSnapshot();
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Image encoding failed.');
    return { blob, url:URL.createObjectURL(blob), width:canvas.width, height:canvas.height, utc:new Date(timestamp).toISOString(), sensors, source:'live camera', timing:'Browser capture request time; not hardware exposure time', screenAngle:screen.orientation?.angle ?? window.orientation ?? null };
}
export async function loadImage(file) {
    const url = URL.createObjectURL(file);
    try { const img = new Image(); img.src = url; await img.decode(); return {blob:file,url,width:img.naturalWidth,height:img.naturalHeight,utc:null,sensors:null,source:'imported image',filename:file.name,timing:'Original exposure time and IMU unavailable'}; }
    catch(error) { URL.revokeObjectURL(url); throw error; }
}
