const BASE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let runtime;
let calibrationLoaded = false;
async function initialize() {
    importScripts(BASE + 'pyodide.js');
    const py = await loadPyodide({indexURL: BASE});
    await py.loadPackage(['numpy', 'scipy']);
    py.FS.mkdirTree('/stellar_nav');
    for (const name of ['__init__','star_detection','camera_corrections','star_catalog','star_matching','attitude_estimation','position_estimation','pipeline']) {
        const response = await fetch(new URL(`../lib/StellarNavTools/stellar_nav/${name}.py`, self.location.href));
        if (!response.ok) throw Error(`Cannot load StellarNavTools/${name}.py (${response.status})`);
        py.FS.writeFile(`/stellar_nav/${name}.py`, await response.text());
    }
    py.runPython("import sys; sys.path.insert(0, '/')");
    const response = await fetch(new URL('./detection_bridge.py', self.location.href));
    if (!response.ok) throw Error('Cannot load detection bridge');
    py.runPython(await response.text());
    return py;
}
self.onmessage = async ({data}) => {
    try {
        runtime ??= initialize().catch(e => { runtime = null; throw e; });
        const py = await runtime;
        if (data.payload && !calibrationLoaded) {
            const extra = await fetch(
                new URL('./calibration_bridge.py', self.location.href)
            );

            if (!extra.ok) throw Error('Cannot load calibration bridge');

            py.runPython(await extra.text());
            calibrationLoaded = true;
        }
        const fn = py.globals.get(data.payload ? 'process_stage' : 'detect_image');
        try {
            const result = data.payload ? fn(JSON.stringify(data.payload)) : fn(new Uint8Array(data.pixels), data.width, data.height, JSON.stringify(data.config), JSON.stringify(data.region ?? null));
            self.postMessage({id:data.id, result:JSON.parse(result)});
        } finally { fn.destroy(); }
    } catch (e) {
        console.error('Python worker error:', e);

        self.postMessage({
            id: data.id,
            error: e?.message || e?.stack || String(e)
        });
    }
};
