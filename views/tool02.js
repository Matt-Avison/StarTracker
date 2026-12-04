import { stages, ready, invalidate, complete, fail, exportLog } from '../modules/pipeline.js';
import { openCamera, capture, loadImage } from '../modules/image_acquisition.js';
export function render(container) {
    let page = 'menu', stream = null, generation = 0, disposed = false;
    const stop = () => { generation++; stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const button = (label, action, parent = container) => { const b = document.createElement('button'); b.textContent = label; b.onclick = action; parent.append(b); return b; };
    const text = (value, parent = container) => { const p = document.createElement('p'); p.textContent = value; parent.append(p); };
    function menu() {
        stop(); page = 'menu'; container.innerHTML = '<div class="pipeline-list"></div>';
        const list = container.firstElementChild;
        const next = stages.findIndex(s => s.status !== 'complete');
        stages.forEach((s,i) => {
            const row = document.createElement('div'); row.className = `pipeline-row ${s.status}`; list.append(row);
            const run = button(ready(i) ? '▶' : '🔒', () => i === 0 ? acquisition() : inspector(i), row);
            run.disabled = !ready(i) || i > 0; run.className = i === next && ready(i) ? 'pipeline-ready' : ''; run.setAttribute('aria-label', `Run ${s.title}`);
            const center = button(`${i+1}. ${s.title}`, () => i === 0 ? acquisition() : inspector(i), row); center.className = 'pipeline-center';
            const sub = document.createElement('small'); sub.textContent = s.status === 'complete' ? 'Complete' : s.status === 'failed' ? 'Failed' : !ready(i) ? 'Awaiting input' : i > 0 ? 'Ready · Not implemented' : 'Ready'; center.append(sub);
            const gear = button('⚙', () => config(i), row); gear.setAttribute('aria-label', `Configure ${s.title}`);
        });
        const actions = document.createElement('div'); actions.className='pipeline-actions'; container.append(actions);
        button('Reset pipeline', () => { if(confirm('Clear all processing outputs?')) { invalidate(); menu(); } }, actions);
        button('Export log', exportLog, actions);
    }
    function inspector(i) { stop(); page='detail'; container.replaceChildren(); text(stages[i].title); text(stages[i].error || 'No output available. This stage is not implemented yet.'); }
    function config(i) { stop(); page='detail'; container.replaceChildren(); text(`${stages[i].title} — Configuration`); text(i===0 ? 'Rear camera preferred. Live browser capture; exposure controls depend on the device. Imported images have no synchronized IMU data.' : 'Configuration options will be added with this stage.'); }
    function acquisition() {
        stop(); page='detail'; container.replaceChildren(); const s=stages[0], out=s.output;
        const preview=button('', () => out ? imageActions() : camera()); preview.className='pipeline-preview';
        if(out) { const img=document.createElement('img'); img.src=out.url; img.alt='Captured sky image'; preview.append(img); } else preview.textContent='Tap to open camera';
        const input=document.createElement('input'); input.type='file'; input.accept='image/*'; input.hidden=true; container.append(input);
        button('Load existing image',()=>input.click());
        input.onchange=async()=>{ if(!input.files[0])return; const token=++generation; try {const result=await loadImage(input.files[0]); if(disposed||token!==generation){URL.revokeObjectURL(result.url);return;} complete(0,result); acquisition();}catch(e){if(!disposed&&token===generation){fail(0,e);acquisition();}} };
        if(s.error) text(s.error);
        text(`UTC: ${out?.utc ?? '—'}`); text(`Image: ${out ? `${out.width} × ${out.height}` : '—'}`);
        for(const [key,label] of [['orientation','Orientation'],['gravityAcceleration','Acceleration including gravity'],['acceleration','Linear acceleration'],['angularVelocity','Angular velocity'],['compass','Compass']]) {
            const sample=out?.sensors?.[key]; const fields=key==='orientation'?['alpha','beta','gamma']:key==='compass'?['heading','accuracy']:['x','y','z'];
            text(`${label}: ${fields.map(f=>`${f}: ${Number.isFinite(sample?.[f])?sample[f].toFixed(3):'—'}`).join(' · ')} ${sample?.unit??''} ${sample ? `(${sample.status}; age ${sample.timestamp ? Date.parse(out.utc)-sample.timestamp : '—'} ms)` : ''}`);
        }
        if(out) text(out.timing);
    }
    function imageActions() { page='detail'; container.replaceChildren(); button('View full image',()=>{container.replaceChildren(); const img=document.createElement('img');img.className='pipeline-full';img.src=stages[0].output.url;container.append(img);button('Back to acquisition',acquisition);}); button('Take new image',camera); button('Cancel',acquisition); }
    async function camera() {
        stop(); page='detail'; container.replaceChildren(); const token=generation;
        const video=document.createElement('video');video.className='pipeline-full';video.playsInline=true;video.muted=true;container.append(video);
        const shutter=button('Capture image',async()=>{shutter.disabled=true;try{const result=await capture(video);if(disposed||token!==generation){URL.revokeObjectURL(result.url);return;}complete(0,result);acquisition();}catch(e){if(!disposed&&token===generation){fail(0,e);acquisition();}}}); shutter.disabled=true;
        button('Cancel',acquisition);
        try { const opened=await openCamera(video);if(disposed||token!==generation){opened.getTracks().forEach(t=>t.stop());return;}stream=opened;shutter.disabled=false; }catch(e){if(!disposed&&token===generation){fail(0,e);acquisition();}}
    }
    function back(event) { if(page!=='menu'){event.preventDefault();menu();} }
    container.addEventListener('tool-back',back); menu();
    return ()=>{disposed=true;stop();container.removeEventListener('tool-back',back);};
}
