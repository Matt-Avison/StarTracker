export const titles = ['Image Acquisition', 'Star Detection', 'Camera Calibration & Projection', 'Star Identification', 'Orientation Solver', 'Location Estimates'];
export const stages = titles.map(title => ({ title, status: 'pending', output: null, error: null, config: {} }));
stages[1].config = {method:'connected_components', threshold:200, max_candidates:20};
stages[2].config = {profile:"auto", focal:26};
stages[3].config = {magnitude:5, tolerance:0.15, sweep:false, sweepSpan:20, sweepCount:9, refine:true, refineSpan:20};
export function invalidate(index = 0) {
    for (const stage of stages.slice(index)) {
        if (stage.output?.url) URL.revokeObjectURL(stage.output.url);
        Object.assign(stage, { status: 'pending', output: null, error: null, diagnostics: null });
    }
}
export function ready(index) { return index === 0 || stages.slice(0, index).every(s => s.status === 'complete'); }
export function complete(index, output) { invalidate(index); Object.assign(stages[index], { status: 'complete', output }); }
export function fail(index, error) { invalidate(index); Object.assign(stages[index], { status: 'failed', error: String(error) }); }
export function exportLog() {
    const data = stages.map(({output, ...stage}) => ({ ...stage, output: output ? Object.fromEntries(Object.entries(output).filter(([key]) => !['url','blob'].includes(key))) : null }));
    const blob = new Blob([JSON.stringify({ exportedUTC: new Date().toISOString(), stages: data }, null, 2)], {type:'text/plain'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = 'celestial-navigation-log.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
}
