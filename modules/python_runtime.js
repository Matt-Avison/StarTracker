let worker = null, serial = 0, pending = null;
export function stopPython() {
    worker?.terminate(); worker = null;
    if (pending) { pending.reject(Error('Detection cancelled')); pending = null; }
}
export async function detectStars(image, config, region = null) {
    const img = new Image(); img.src = image.url; await img.decode();
    const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', {willReadFrequently:true}); ctx.drawImage(img,0,0);
    const pixels = ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const width = canvas.width, height = canvas.height; canvas.width = canvas.height = 0;
    return request({pixels:pixels.buffer,width,height,config,region},[pixels.buffer]);
}
export function processStage(payload, onProgress) { return request({payload}, [], onProgress); }
function request(message, transfer = [], onProgress = null) {
    if (pending) throw Error('Python is already processing');
    if (!worker) {
        worker = new Worker(new URL('./python_worker.js', import.meta.url));
        worker.onmessage = ({data}) => {
            if (!pending || data.id !== pending.id) return;
            if (data.progress) { pending.onProgress?.(data.progress); return; }
            const p = pending; pending = null;
            data.error ? p.reject(Error(data.error)) : p.resolve(data.result);
        };
        worker.onerror = e => { const p = pending; pending = null; worker.terminate(); worker = null; p?.reject(Error(e.message || 'Python worker failed')); };
    }
    return new Promise((resolve,reject) => {
        const id = ++serial; pending = {id,resolve,reject,onProgress};
        worker.postMessage({id,...message},transfer);
    });
}
