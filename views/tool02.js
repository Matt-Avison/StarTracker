import { detectStars, stopPython } from '../modules/python_runtime.js';
import { stages, ready, invalidate, complete, fail, exportLog } from '../modules/pipeline.js';
import { openCamera, capture, loadImage, sampleIMU } from '../modules/image_acquisition.js';
export function render(container) {
    let detectionToken = 0;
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
            const run = button(ready(i) ? '▶' : '🔒', () => i === 0 ? acquisition() : i === 1 ? runDetection() : inspector(i), row);
            run.disabled = !ready(i) || i > 1 || s.status === 'running'; run.className = i === next && ready(i) ? 'pipeline-ready' : ''; run.setAttribute('aria-label', `Run ${s.title}`);
            const center = button(`${i+1}. ${s.title}`, () => i === 0 ? acquisition() : inspector(i), row); center.className = 'pipeline-center';
            const sub = document.createElement('small'); sub.textContent = s.status === 'complete' ? 'Complete' : s.status === 'failed' ? 'Failed' : !ready(i) ? 'Awaiting input' : s.status === 'running' ? 'Processing' : i > 1 ? 'Ready · Not implemented' : 'Ready'; center.append(sub);
            const gear = button('⚙', () => config(i), row); gear.setAttribute('aria-label', `Configure ${s.title}`);
        });
        const actions = document.createElement('div'); actions.className='pipeline-actions'; container.append(actions);
        button('Reset pipeline', () => { if(confirm('Clear all processing outputs?')) { detectionToken++; stopPython(); invalidate(); menu(); } }, actions);
        button('Export log', exportLog, actions);
    }
    function inspector(i) { if(i===1) return detectionInspector(); stop(); page='detail'; container.replaceChildren(); text(stages[i].title); text(stages[i].error || 'No output available. This stage is not implemented yet.'); }
    function config(i) { if(i===1) return detectionConfig(); stop(); page='detail'; container.replaceChildren(); text(`${stages[i].title} — Configuration`); text(i===0 ? 'System camera requests native capture; Night Mode availability depends on iOS. Import native Night Mode photos if needed. Assign UTC and IMU independently.' : 'Configuration options will be added with this stage.'); }
    async function runDetection() {
        if (!ready(1) || stages[1].status === 'running') return;
        const token = ++detectionToken, source = stages[0].output;
        invalidate(1); stages[1].status = 'running'; detectionInspector();
        try {
            const result = await detectStars(source, {...stages[1].config}, source.region ?? null);
            if (token !== detectionToken || source !== stages[0].output) return;
            complete(1,result);
        } catch(e) { if(token === detectionToken && source === stages[0].output) fail(1,e); }
        if(!disposed && token === detectionToken && page === 'detection') detectionInspector();
        else if(!disposed && page === 'menu') menu();
    }
    function detectionConfig() {
        stop(); page='detail'; container.replaceChildren(); text('Star Detection — Configuration');
        const cfg=stages[1].config;
        text('Method: Connected components (StellarNavTools)');
        const fields = [['threshold','Brightness threshold (0–255)',0,255],['max_candidates','Maximum candidates',1,10000]];
        const inputs = fields.map(([key,label,min,max])=>{
            const l=document.createElement('label'); l.className='detection-field'; l.textContent=label;
            const input=document.createElement('input'); input.type='number'; input.min=min; input.max=max; input.step=1; input.value=cfg[key]; l.append(input); container.append(l); return [key,input];
        });
        button('Save settings',()=>{
            if(inputs.some(([,el])=>!el.checkValidity() || !el.value)){alert('Enter valid integer settings');return;}
            const next={...cfg,...Object.fromEntries(inputs.map(([k,el])=>[k,Number(el.value)]))};
            if(JSON.stringify(next)!==JSON.stringify(cfg)){detectionToken++;stopPython();invalidate(1);stages[1].config=next;} menu();
        });
    }
    function detectionInspector() {
        stop(); page='detection'; container.replaceChildren(); const s=stages[1], out=s.output;
        text('Star Detection');
        if(s.status==='running'){text('Initializing Python / detecting stars…');button('Cancel',()=>{detectionToken++;stopPython();invalidate(1);detectionInspector();});return;}
        if(s.error) text(s.error);
        if(!out){text('No detection output yet.');button('Run detection',runDetection).disabled=!ready(1);return;}
        const preview=button('',()=>fullDetection(out));preview.className='pipeline-preview';
        drawOverlay(preview,out,false);text('Tap image to inspect selected candidates');
        for(const [label,value] of [['Detected features',out.detected_count],['Selected candidates',out.selected_count],['Image',`${out.width} × ${out.height}`],['Background median (0–255)',out.background_median?.toFixed(2)],['Background standard deviation',out.background_std?.toFixed(2)],['Mean local contrast score',out.mean_candidate_score?.toFixed(2)],['Python processing time (ms)',out.processing_ms.toFixed(1)]]) text(`${label}: ${value ?? 'N/A'}`);
        button('Run again',runDetection);
    }
    function drawOverlay(parent,out,all) {
        const frame=document.createElement('div');frame.className='detection-frame';parent.append(frame);
        const img=document.createElement('img');img.src=stages[0].output.url;img.alt='Sky photograph';frame.append(img);
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`0 0 ${out.width} ${out.height}`);frame.append(svg);
        const radius=Math.max(4,Math.min(out.width,out.height)/100);
        function marker(x,y,color,r,label){const c=document.createElementNS(svg.namespaceURI,'circle');for(const [k,v] of Object.entries({cx:x,cy:y,r,fill:'none',stroke:color,'stroke-width':radius/6}))c.setAttribute(k,v);svg.append(c);if(label){const t=document.createElementNS(svg.namespaceURI,'text');t.setAttribute('x',x+r);t.setAttribute('y',y-r);t.setAttribute('fill',color);t.setAttribute('font-size',radius*1.2);t.textContent=label;svg.append(t);}}
        if(all) for(const [x,y] of out.stars) marker(x,y,'#fbbf24',radius/2);
        out.candidates.forEach(([x,y],i)=>marker(x,y,'#6ee7a0',radius,i+1));
    }
    function fullDetection(out) {
        page='detail';container.replaceChildren();let all=false, zoom=1;
        const controls=document.createElement('div');controls.className='pipeline-actions';container.append(controls);
        const viewport=document.createElement('div');viewport.className='detection-viewport';container.append(viewport);
        function redraw(){viewport.replaceChildren();drawOverlay(viewport,out,all);viewport.firstElementChild.style.width=`${zoom*100}%`;}
        button('Toggle all features',()=>{all=!all;redraw();},controls);button('+',()=>{zoom=Math.min(4,zoom*1.5);redraw();},controls);button('−',()=>{zoom=Math.max(1,zoom/1.5);redraw();},controls);button('Back',detectionInspector,controls);redraw();
    }
    function acquisition() {
        stop(); page='detail'; container.replaceChildren(); const s=stages[0], out=s.output;
        const preview=button('', () => out ? imageActions() : systemInput.click()); preview.className='pipeline-preview';
        if(out) { const img=document.createElement('img'); img.src=out.url; img.alt='Captured sky image'; preview.append(img); } else preview.textContent='Tap to open system camera';
        function picker(source, system) {
            const input=document.createElement('input'); input.type='file'; input.accept='image/*'; input.hidden=true;
            if(system) input.setAttribute('capture','environment');
            container.append(input);
            input.onchange=async()=>{ if(!input.files[0])return; const token=++generation; try {const result=await loadImage(input.files[0],source); if(disposed||token!==generation){URL.revokeObjectURL(result.url);return;} detectionToken++;if(stages[1].status==='running')stopPython();complete(0,result); acquisition();}catch(e){if(!disposed&&token===generation){alert(String(e));acquisition();}} };
            return input;
        }
        const systemInput=picker('system camera request',true), importInput=picker('imported image',false);
        button('System camera',()=>systemInput.click());
        button('Load existing image',()=>importInput.click());
        button('Live browser camera',camera);
        if(out) {
            function updateMetadata(values) {
                Object.assign(out,values);
                // Image geometry and star detections are unchanged; location is not.
                invalidate(5);
                acquisition();
            }
            button('Use current UTC time',()=>updateMetadata({utc:new Date().toISOString(),timeSource:'manual current time override'}));
            const imuButton=button('Capture current IMU',async()=>{
                const token=generation; imuButton.disabled=true; imuButton.textContent='Sampling IMU…';
                try {const result=await sampleIMU();if(!disposed&&token===generation&&stages[0].output===out)updateMetadata({...result,imuSource:'manual current IMU override'});}
                catch(e){if(!disposed&&token===generation){alert(String(e));imuButton.disabled=false;imuButton.textContent='Capture current IMU';}}
            });
            button('Clear assigned time / IMU',()=>updateMetadata({utc:null,sensors:null,imuUTC:null,screenAngle:null,timeSource:null,imuSource:null}));
        }
        if(s.error) text(s.error);
        text(`UTC: ${out?.utc ?? '—'}`); text(`Image: ${out ? `${out.width} × ${out.height}` : '—'}`);
        for(const [key,label] of [['orientation','Orientation'],['gravityAcceleration','Acceleration including gravity'],['acceleration','Linear acceleration'],['angularVelocity','Angular velocity'],['compass','Compass']]) {
            const sample=out?.sensors?.[key]; const fields=key==='orientation'?['alpha','beta','gamma']:key==='compass'?['heading','accuracy']:['x','y','z'];
            text(`${label}: ${fields.map(f=>`${f}: ${Number.isFinite(sample?.[f])?sample[f].toFixed(3):'—'}`).join(' · ')} ${sample?.unit??''} ${sample ? `(${sample.status}; age ${sample.timestamp ? Date.parse(out.imuUTC ?? out.utc)-sample.timestamp : '—'} ms)` : ''}`);
        }
        if(out) { text(`Image source: ${out.source}`); text(`Time source: ${out.timeSource ?? 'not assigned'}`); text(`IMU UTC: ${out.imuUTC ?? '—'}`); text(`IMU source: ${out.imuSource ?? 'not assigned'}`); text('Assigned metadata may not match the original exposure. Keep the device steady.'); }
    }
    function imageActions() { page='detail'; container.replaceChildren(); button('View full image',()=>{container.replaceChildren(); const img=document.createElement('img');img.className='pipeline-full';img.src=stages[0].output.url;container.append(img);button('Back to acquisition',acquisition);}); button('Take new image',camera); button('Cancel',acquisition); }
    async function camera() {
        stop(); page='detail'; container.replaceChildren(); const token=generation;
        const video=document.createElement('video');video.className='pipeline-full';video.playsInline=true;video.muted=true;container.append(video);
        const shutter=button('Capture image',async()=>{shutter.disabled=true;try{const result=await capture(video);if(disposed||token!==generation){URL.revokeObjectURL(result.url);return;}detectionToken++;if(stages[1].status==='running')stopPython();complete(0,result);acquisition();}catch(e){if(!disposed&&token===generation){fail(0,e);acquisition();}}}); shutter.disabled=true;
        button('Cancel',acquisition);
        try { const opened=await openCamera(video);if(disposed||token!==generation){opened.getTracks().forEach(t=>t.stop());return;}stream=opened;shutter.disabled=false; }catch(e){if(!disposed&&token===generation){fail(0,e);acquisition();}}
    }
    function back(event) { if(page!=='menu'){event.preventDefault();menu();} }
    container.addEventListener('tool-back',back); menu();
    return ()=>{disposed=true;detectionToken++;if(stages[1].status==='running')invalidate(1);stopPython();stop();container.removeEventListener('tool-back',back);};
}
