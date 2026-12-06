import { equivalentFocal } from '../modules/camera_metadata.js';
import { processStage } from '../modules/python_runtime.js';
import { detectStars, stopPython } from '../modules/python_runtime.js';
import { stages, ready, invalidate, complete, fail, exportLog } from '../modules/pipeline.js';
import { loadImage, sampleIMU } from '../modules/image_acquisition.js';


let catalogText = null;
let starNames = null;
async function loadStarNames() {
    if (starNames === null) {
        const response = await fetch(new URL('../data/star_names.json', import.meta.url));
        if (!response.ok) throw Error(`Cannot load star names (${response.status})`);
        starNames = await response.json();
    }
    return starNames;
}

const CATALOG_URL = new URL(
    '../data/hip_filtered.dat',
    import.meta.url
);

async function loadCatalog() {
    if (catalogText === null) {
        const response = await fetch(CATALOG_URL);
        if (!response.ok) {
            throw Error(`Cannot load Hipparcos catalog (${response.status})`);
        }
        catalogText = await response.text();
    }
    return catalogText;
}
export function render(container) {

    // ========================================================================
    // VIEW STATE AND SHARED HELPERS
    // ========================================================================

    let detectionToken = 0;
    let page = 'menu';
    let operationID = 0;
    let disposed = false;

    function invalidatePendingOperations() {
        operationID++;
    }

    const button = (label, action, parent = container) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.onclick = action;
        parent.append(b);
        return b;
    };

    const text = (value, parent = container) => {
        const p = document.createElement('p');
        p.textContent = value;
        parent.append(p);
    };


    // Display the current numbered pipeline step.
    function stepHeader(i) {

        const heading = document.createElement('h2');
        heading.className = 'pipeline-step-title';
        heading.textContent = `${i + 1}. ${stages[i].title}`;

        container.append(heading);
    }


    // Create a titled section for related controls or measurements.
    function section(title, parent = container) {

        const element = document.createElement('section');
        element.className = 'pipeline-section';

        const heading = document.createElement('h3');
        heading.className = 'pipeline-section-title';
        heading.textContent = title;

        element.append(heading);
        parent.append(element);

        return element;
    }


    // Create a consistently spaced group of equal-width buttons.
    function buttonGroup(parent = container) {

        const group = document.createElement('div');
        group.className = 'pipeline-button-group';

        parent.append(group);

        return group;
    }


    // Create a styled button within a button group.
    function actionButton(
        label,
        action,
        parent,
        { wide = false, primary = false, secondary = false } = {}
    ) {

        const b = button(label, action, parent);

        if (wide)
            b.classList.add('pipeline-button-wide');

        if (primary)
            b.classList.add('pipeline-button-primary');

        if (secondary)
            b.classList.add('pipeline-button-secondary');

        return b;
    }


    // Display supplementary instructions.
    function note(value, parent = container) {

        const p = document.createElement('p');
        p.className = 'pipeline-note';
        p.textContent = value;

        parent.append(p);
    }


    // Display a labeled metadata value.
    function metadataRow(label, value, parent) {

        const row = document.createElement('div');
        row.className = 'pipeline-metadata-row';

        const name = document.createElement('span');
        name.className = 'pipeline-metadata-label';
        name.textContent = label;

        const data = document.createElement('span');
        data.className = 'pipeline-metadata-value';
        data.textContent = value ?? 'N/A';

        row.append(name, data);
        parent.append(row);
    }


    // ========================================================================
    // PIPELINE MENU AND STAGE ROUTING
    // ========================================================================

    function menu() {

        invalidatePendingOperations();
        page = 'menu';

        container.innerHTML = '<div class="pipeline-list"></div>';

        const list = container.firstElementChild;
        const next = stages.findIndex(s => s.status !== 'complete');

        stages.forEach((s, i) => {

            const row = document.createElement('div');
            row.className = `pipeline-row ${s.status}`;
            list.append(row);

            // Execute stage.
            const run = button(
                ready(i) ? '▶' : '🔒',
                () => i === 0
                    ? acquisition()
                    : i === 1
                        ? runDetection()
                        : i < 4 ? runAdvanced(i) : inspector(i),
                row
            );

            run.disabled = !ready(i) || i > 3 || stages.some(s => s.status === 'running');

            run.className =
                i === next && ready(i) ? 'pipeline-ready' : '';

            run.setAttribute('aria-label', `Run ${s.title}`);

            // Stage title and output inspector.
            const center = button(
                `${i + 1}. ${s.title}`,
                () => i === 0 ? acquisition() : inspector(i),
                row
            );

            center.className = 'pipeline-center';

            const sub = document.createElement('small');

            sub.textContent =
                s.status === 'complete' ? 'Complete' :
                s.status === 'failed' ? 'Failed' :
                !ready(i) ? 'Awaiting input' :
                s.status === 'running' ? 'Processing' :
                i > 3 ? 'Ready · Not implemented' :
                'Ready';

            center.append(sub);

            // Stage configuration.
            const gear = button('⚙', () => config(i), row);
            gear.setAttribute('aria-label', `Configure ${s.title}`);
        });

        // Pipeline-wide actions.
        const actions = document.createElement('div');
        actions.className = 'pipeline-actions';

        container.append(actions);

        button('Reset', () => {

            if (confirm('Clear all processing outputs?')) {

                detectionToken++;
                stopPython();
                invalidate();
                menu();
            }

        }, actions);

        button('Save Results', exportLog, actions);
    }


    // Route to the detection inspector or show a placeholder for later stages.
    function inspector(i) {

        if (i === 0)
            return acquisition();

        if (i === 1)
            return detectionInspector();
        if (i < 4) return advancedInspector(i);

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(i);

        text(
            stages[i].error ||
            'No output available. This stage is not implemented yet.'
        );
    }


    // Route to stage-specific settings.
    function config(i) {

        if (i === 1)
            return detectionConfig();
        if (i === 2 || i === 3) return advancedConfig(i);

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(i);

        const settings = section('Configuration');

        note(
            i === 0
                ? 'Capture or import a sky image. Night Mode availability depends on the device and browser. Keep the device orientation unchanged between image acquisition and sensor measurements.'
                : 'Configuration options will be added with this stage.',
            settings
        );
    }


    // ========================================================================
    // STEP 1 - IMAGE ACQUISITION
    // Capture or import an image and assign its UTC and IMU metadata.
    // ========================================================================

    function acquisition() {

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(0);

        const s = stages[0];
        const out = s.output;


        // --------------------------------------------------------------------
        // Image preview
        // --------------------------------------------------------------------

        const preview = document.createElement(out ? 'button' : 'div');
        preview.className = 'pipeline-preview';

        if (out) {

            const img = document.createElement('img');

            img.src = out.url;
            img.alt = 'Captured sky image';

            preview.append(img);
            preview.onclick = imageActions;
        }
        else {

            preview.classList.add('pipeline-preview-empty');
            preview.textContent = 'No image acquired';
        }

        container.append(preview);


        // --------------------------------------------------------------------
        // System camera and existing image import
        // --------------------------------------------------------------------

        function picker(source, system) {

            const input = document.createElement('input');

            input.type = 'file';
            input.accept = 'image/*';
            input.hidden = true;

            if (system)
                input.setAttribute('capture', 'environment');

            container.append(input);

            input.onchange = async () => {

                if (!input.files[0])
                    return;

                const token = ++operationID;

                try {

                    const result = await loadImage(input.files[0], source);

                    // Automatically assign metadata for system camera captures.
                    if (system) {

                        result.utc = new Date().toISOString();
                        result.timeSource = 'system camera return time';

                        try {

                            Object.assign(result, await sampleIMU());

                            result.imuSource =
                                'system camera return measurement';

                            result.timing =
                                'Measurements acquired after camera return';
                        }
                        catch (e) {

                            result.imuSource =
                                'Automatic IMU acquisition failed';

                            console.warn('IMU acquisition failed:', e);
                        }
                    }

                    if (disposed || token !== operationID) {

                        URL.revokeObjectURL(result.url);
                        return;
                    }

                    detectionToken++;

                    if (stages.some(s => s.status === 'running')) stopPython();

                    complete(0, result);

                    acquisition();
                }
                catch (e) {

                    if (!disposed && token === operationID) {

                        alert(String(e));
                        acquisition();
                    }
                }
            };

            return input;
        }


        const systemInput = picker('system camera request', true);
        const importInput = picker('imported image', false);

        const imageSection = section('Image acquisition');
        const imageControls = buttonGroup(imageSection);

        actionButton(
            'Open camera',
            () => systemInput.click(),
            imageControls
        );

        actionButton(
            'Load image',
            () => importInput.click(),
            imageControls
        );

        note(
            'Disable flash and enable Night Mode if available. The app measures the device orientation and current time upon returning from the camera.',
            imageSection
        );


        // --------------------------------------------------------------------
        // Display image metadata and captured sensor measurements
        // --------------------------------------------------------------------

        if (s.error)
            text(s.error);

        if (out) {

            const details = section('Image metadata');

            metadataRow(
                'Resolution',
                `${out.width} x ${out.height}`,
                details
            );

            // metadataRow('Image source', out.source, details);

            metadataRow('UTC', out.utc, details);

            // metadataRow('Time source', out.timeSource, details);

            metadataRow('IMU UTC', out.imuUTC, details);

            // metadataRow('IMU source', out.imuSource, details);


            // Display each sensor measurement in its own section.
            for (const [key, label] of [
                ['orientation', 'Orientation'],
                ['gravityAcceleration', 'Acceleration including gravity'],
                ['acceleration', 'Linear acceleration'],
                ['angularVelocity', 'Angular velocity'],
                ['compass', 'Compass']
            ]) {

                const sample = out.sensors?.[key];
                const group = section(label);

                const fields =
                    key === 'orientation' ? ['alpha', 'beta', 'gamma'] :
                    key === 'compass' ? ['heading', 'accuracy'] :
                    ['x', 'y', 'z'];

                for (const field of fields) {

                    const value = Number.isFinite(sample?.[field])
                        ? `${sample[field].toFixed(3)} ${sample.unit ?? ''}`
                        : 'N/A';

                    metadataRow(field.toUpperCase(), value, group);
                }

                metadataRow('Status', sample?.status, group);

                const age = Date.parse(out.imuUTC ?? out.utc)
                    - sample?.timestamp;

                metadataRow(
                    'Sample age',
                    sample?.timestamp && Number.isFinite(age)
                        ? `${age} ms`
                        : null,
                    group
                );
            }

            note('Assigned metadata may not match the original exposure.');
        }


        // --------------------------------------------------------------------
        // UTC and IMU metadata overrides
        // --------------------------------------------------------------------

        if (out) {

            const metadataSection = section('Metadata Overrides');
            const metadataControls = buttonGroup(metadataSection);


            // Update metadata without rerunning image-based processing.
            function updateMetadata(values) {

                Object.assign(out, values);

                // Only invalidate the location estimate.
                invalidate(5);

                acquisition();
            }


            // Acquire a new UTC timestamp and IMU snapshot.
            const imuButton = actionButton(
                'Retake Measurements',
                async () => {

                    const token = operationID;

                    imuButton.disabled = true;
                    imuButton.textContent = 'Measuring...';

                    try {

                        const result = await sampleIMU();

                        if (!disposed &&
                            token === operationID &&
                            stages[0].output === out) {

                            updateMetadata({
                                ...result,
                                utc: result.imuUTC ?? new Date().toISOString(),
                                timeSource: 'manual current time override',
                                imuSource: 'manual current IMU override',
                                timing: 'Measurements manually reassigned'
                            });
                        }
                    }
                    catch (e) {

                        if (!disposed && token === operationID) {

                            alert(String(e));

                            imuButton.disabled = false;
                            imuButton.textContent = 'Retake Measurements';
                        }
                    }
                },
                metadataControls,
                { secondary: true }
            );


            // Clear metadata without removing the image.
            actionButton(
                'Clear Measurements',
                () => updateMetadata({
                    utc: null,
                    sensors: null,
                    imuUTC: null,
                    screenAngle: null,
                    timeSource: null,
                    imuSource: null,
                    timing: null
                }),
                metadataControls,
                { secondary: true }
            );

            note(
                'Only retake new sensor and time measurements here if loading a picture from files soon after taking the picture. These options will overwrite any existing measurements in this tool. Keep the device steady and facing the same direction that the loaded picture was taken from for accuracy during location estimate.',
                metadataSection
            );
        }
    }


    // ------------------------------------------------------------------------
    // Full image viewer
    // ------------------------------------------------------------------------

    function imageActions() {

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(0);

        const img = document.createElement('img');

        img.className = 'pipeline-full';
        img.src = stages[0].output.url;
        img.alt = 'Captured sky image';

        container.append(img);

        const controls = buttonGroup();

        actionButton(
            'Back to acquisition',
            acquisition,
            controls,
            { wide: true }
        );
    }


    // ========================================================================
    // STEP 2 - STAR DETECTION
    // Run the detector, configure parameters and inspect results.
    // ========================================================================


    // ------------------------------------------------------------------------
    // Execute star detection
    // ------------------------------------------------------------------------

    async function runDetection() {

        if (!ready(1) || stages.some(s => s.status === 'running'))
            return;

        // Reject results from superseded detection requests.
        const token = ++detectionToken;
        const source = stages[0].output;

        invalidate(1);

        stages[1].status = 'running';

        detectionInspector();

        try {

            const result = await detectStars(
                source,
                { ...stages[1].config },
                source.region ?? null
            );

            if (token !== detectionToken || source !== stages[0].output)
                return;

            complete(1, result);
        }
        catch (e) {

            if (token === detectionToken && source === stages[0].output)
                fail(1, e);
        }

        // Refresh the appropriate view when processing finishes.
        if (!disposed && token === detectionToken && page === 'detection')
            detectionInspector();

        else if (!disposed && page === 'menu')
            menu();
    }


    // ------------------------------------------------------------------------
    // Star detection configuration
    // ------------------------------------------------------------------------

    function detectionConfig() {

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(1);

        const cfg = stages[1].config;
        const settings = section('Detection settings');


        // Configurable parameters and permitted ranges.
        const fields = [
            ['threshold', 'Brightness threshold (0-255)', 0, 255],
            ['max_candidates', 'Maximum candidates', 1, 10000]
        ];


        // Generate input controls.
        const inputs = fields.map(([key, label, min, max]) => {

            const l = document.createElement('label');

            l.className = 'detection-field';
            l.textContent = label;

            const input = document.createElement('input');

            input.type = 'number';
            input.min = min;
            input.max = max;
            input.step = 1;
            input.value = cfg[key];

            l.append(input);
            settings.append(l);

            return [key, input];
        });

        note(
            'Brightness threshold determines how bright a pixel must be to qualify for detection. Zero represents black and 255 represents white. Lower values may detect fainter stars but also more image noise.',
            settings
        );

        note(
            'Maximum candidates limits the number of detected features retained for star identification.',
            settings
        );


        // Configuration controls.
        const controls = buttonGroup();

        actionButton(
            'Save settings',
            () => {

                if (inputs.some(([, el]) => !el.checkValidity() || !el.value)) {

                    alert('Enter valid integer settings');
                    return;
                }

                const next = {
                    ...cfg,
                    ...Object.fromEntries(
                        inputs.map(([k, el]) => [k, Number(el.value)])
                    )
                };

                // Invalidate detection and downstream results if settings changed.
                if (JSON.stringify(next) !== JSON.stringify(cfg)) {

                    detectionToken++;

                    stopPython();
                    invalidate(1);

                    stages[1].config = next;
                }

                detectionInspector();
            },
            controls,
            { primary: true }
        );

        actionButton(
            'Cancel',
            detectionInspector,
            controls,
            { secondary: true }
        );
    }


    // ------------------------------------------------------------------------
    // Star detection output inspector
    // ------------------------------------------------------------------------

    function detectionInspector() {

        invalidatePendingOperations();
        page = 'detection';

        container.replaceChildren();

        stepHeader(1);

        const s = stages[1];
        const out = s.output;
        const cfg = s.config;


        // --------------------------------------------------------------------
        // Processing status
        // --------------------------------------------------------------------

        if (s.status === 'running') {

            text('Detecting stars...');

            note(
                'The first detection may take longer while the processing environment initializes.'
            );

            const controls = buttonGroup();

            actionButton(
                'Cancel',
                () => {

                    detectionToken++;

                    stopPython();
                    invalidate(1);

                    detectionInspector();
                },
                controls,
                { wide: true, secondary: true }
            );

            return;
        }

        if (s.error)
            text(s.error);


        // --------------------------------------------------------------------
        // Image preview
        // --------------------------------------------------------------------

        if (out) {

            const preview = button(
                '',
                () => fullDetection(out)
            );

            preview.className = 'pipeline-preview';

            drawOverlay(preview, out, false);

            note('Tap image to inspect detected and selected stars.');
        }
        else {

            const preview = document.createElement('div');

            preview.className =
                'pipeline-preview pipeline-preview-empty';

            preview.textContent = 'No detection results';

            container.append(preview);
        }


        // --------------------------------------------------------------------
        // Detection settings
        // --------------------------------------------------------------------

        const settings = section('Detection settings');

        metadataRow(
            'Brightness threshold',
            `${cfg.threshold} / 255`,
            settings
        );

        metadataRow(
            'Maximum candidates',
            cfg.max_candidates,
            settings
        );

        note(
            'Lower brightness thresholds allow fainter stars to be detected but may also introduce unwanted features.',
            settings
        );


        // --------------------------------------------------------------------
        // Detection results
        // --------------------------------------------------------------------

        if (out) {

            const results = section('Detection results');

            metadataRow(
                'Detected stars (features)',
                out.detected_count,
                results
            );

            metadataRow(
                'Selected stars (candidates)',
                out.selected_count,
                results
            );

            metadataRow(
                'Image resolution',
                `${out.width} x ${out.height}`,
                results
            );

            metadataRow(
                'Processing time',
                Number.isFinite(out.processing_ms)
                    ? `${out.processing_ms.toFixed(1)} ms`
                    : null,
                results
            );

            note(
                'Detected features are potential stars, but may include artificial lights, reflections or image noise. Selected candidates are the highest-ranked features retained for star identification.',
                results
            );


            // ----------------------------------------------------------------
            // Image quality
            // ----------------------------------------------------------------

            const quality = section('Image quality');

            metadataRow(
                'Median background brightness',
                Number.isFinite(out.background_median)
                    ? `${out.background_median.toFixed(2)} / 255`
                    : null,
                quality
            );

            metadataRow(
                'Background brightness variation',
                out.background_std?.toFixed(2),
                quality
            );

            metadataRow(
                'Mean candidate contrast score',
                out.mean_candidate_score?.toFixed(2),
                quality
            );

            note(
                'Median background brightness describes the typical brightness of the image background, from 0 (black) to 255 (white).',
                quality
            );

            note(
                'Background brightness variation describes how much the background brightness varies. Lower values indicate a more uniform background.',
                quality
            );

            note(
                'The mean candidate contrast score describes how strongly the selected features stand out from their surroundings according to the detection algorithm.',
                quality
            );
        }


        // --------------------------------------------------------------------
        // Detection controls
        // --------------------------------------------------------------------

        const controls = buttonGroup();

        const runButton = actionButton(
            out ? 'Run again' : 'Run detection',
            runDetection,
            controls,
            { primary: true }
        );

        runButton.disabled = !ready(1);

        actionButton(
            'Settings',
            detectionConfig,
            controls,
            { secondary: true }
        );
    }


    // ------------------------------------------------------------------------
    // Star detection overlay
    // Draw feature markers using original image pixel coordinates.
    // ------------------------------------------------------------------------

    function drawOverlay(parent, out, all) {

        // Create an image container.
        const frame = document.createElement('div');
        frame.className = 'detection-frame';

        parent.append(frame);

        const img = document.createElement('img');

        img.src = stages[0].output.url;
        img.alt = 'Sky photograph';

        frame.append(img);


        // Create an SVG overlay matching the original image dimensions.
        const svg = document.createElementNS(
            'http://www.w3.org/2000/svg',
            'svg'
        );

        svg.setAttribute(
            'viewBox',
            `0 0 ${out.width} ${out.height}`
        );

        frame.append(svg);

        const radius = Math.max(
            4,
            Math.min(out.width, out.height) / 100
        );


        // Draw one feature circle and optional candidate number.
        function marker(x, y, color, r, label) {

            const c = document.createElementNS(
                svg.namespaceURI,
                'circle'
            );

            for (const [k, v] of Object.entries({
                cx: x,
                cy: y,
                r,
                fill: 'none',
                stroke: color,
                'stroke-width': radius / 6
            })) {

                c.setAttribute(k, v);
            }

            svg.append(c);


            // Label selected candidates.
            if (label) {

                const t = document.createElementNS(
                    svg.namespaceURI,
                    'text'
                );

                t.setAttribute('x', x + r);
                t.setAttribute('y', y - r);
                t.setAttribute('fill', color);
                t.setAttribute('font-size', radius * 1.2);

                t.textContent = label;

                svg.append(t);
            }
        }


        // Draw all detected features in yellow when enabled.
        if (all) {

            for (const [x, y] of out.stars)
                marker(x, y, '#fbbf24', radius / 2);
        }


        // Draw selected candidates in green with candidate numbers.
        out.candidates.forEach(([x, y], i) => {

            marker(x, y, '#6ee7a0', radius, i + 1);
        });
    }


    // ------------------------------------------------------------------------
    // Full-resolution detection viewer
    // ------------------------------------------------------------------------

    function fullDetection(out) {

        invalidatePendingOperations();
        page = 'detail';

        container.replaceChildren();

        stepHeader(1);

        let all = false;
        let zoom = 1;

        const controls = buttonGroup();

        const viewport = document.createElement('div');
        viewport.className = 'detection-viewport';

        container.append(viewport);


        // Rebuild the overlay at the current zoom level.
        function redraw() {

            viewport.replaceChildren();

            drawOverlay(viewport, out, all);

            viewport.firstElementChild.style.width = `${zoom * 100}%`;
        }


        // Toggle visibility of all detected features.
        const toggleButton = actionButton(
            'Show all features',
            () => {

                all = !all;

                toggleButton.textContent =
                    all ? 'Show candidates only' : 'Show all features';

                redraw();
            },
            controls,
            { wide: true, secondary: true }
        );


        // Zoom in.
        actionButton(
            'Zoom +',
            () => {

                zoom = Math.min(4, zoom * 1.5);

                redraw();
            },
            controls
        );


        // Zoom out.
        actionButton(
            'Zoom -',
            () => {

                zoom = Math.max(1, zoom / 1.5);

                redraw();
            },
            controls
        );


        note(
            'Green circles indicate selected candidates. Yellow circles indicate all detected features.'
        );

        const backControls = buttonGroup();

        actionButton(
            'Back to detection results',
            detectionInspector,
            backControls,
            { wide: true }
        );

        redraw();
    }


    // ========================================================================
    // STEPS 3 AND 4 - PROJECTION AND IDENTIFICATION
    // ========================================================================
    async function runAdvanced(i) {
        if (!ready(i) || stages.some(s => s.status === 'running')) return;
        const token = ++detectionToken;
        invalidate(i);
        stages[i].status = 'running';
        const diagnostics = [];
        stages[i].diagnostics = diagnostics;
        advancedInspector(i);
        try {
            const config = {...stages[i].config};
            const payload = {stage:i, detection:stages[1].output, config};
            if (i === 2) {
                const exif = config.profile === 'auto' ? await equivalentFocal(stages[0].output.blob) : null;
                payload.focal = exif ?? config.focal;
                payload.source = exif ? 'JPEG EXIF' : config.profile === 'auto' ? 'Generic fallback' : config.profile;
            } else {
                payload.catalog = await loadCatalog();
                payload.initial = stages[2].output;
            }
            if (token !== detectionToken || disposed) return;
            const result = await processStage(payload, event => {
                if (token !== detectionToken || disposed) return;
                diagnostics.push(event);
                if (page === `advanced${i}`) renderMatchingProgress();
            });
            if (token !== detectionToken || disposed) return;
            complete(i,result);
            stages[i].diagnostics = diagnostics;
        } catch(e) {
            if (token === detectionToken && !disposed) {
                fail(i,e);
                stages[i].diagnostics = diagnostics;
            }
        }
        if (!disposed && token === detectionToken) {
            if (page === `advanced${i}`) advancedInspector(i);
            else if (page === 'menu') menu();
        }
    }
    function advancedConfig(i) {
        invalidatePendingOperations(); page='detail'; container.replaceChildren(); stepHeader(i);
        const cfg=stages[i].config, panel=section(i===2?'Camera calibration':'Matching settings');
        const next={...cfg};
        function field(key,label,min,max,step) {
            const l=document.createElement('label'); l.className='detection-field'; l.textContent=label;
            const input=document.createElement('input'); Object.assign(input,{type:'number',min,max,step,value:cfg[key],required:true});
            l.append(input); panel.append(l); return [key,input];
        }
        let inputs;
        if(i===2) {
            const select=document.createElement('select'); select.className='pipeline-select';
            const profiles=[['auto','Automatic (EXIF or fallback)',26],['iPhone 13 Pro ultra-wide','iPhone 13 Pro - 0.5x',13],['iPhone 13 Pro wide','iPhone 13 Pro - 1x',26],['iPhone 13 Pro telephoto','iPhone 13 Pro - 3x',77],['manual','Manual',26]];
            for(const [value,label] of profiles){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);}
            select.value=cfg.profile; panel.append(select);
            inputs=[field('focal','Equivalent focal length (mm)',5,500,0.1)];
            select.onchange=()=>{next.profile=select.value;inputs[0][1].value=profiles.find(p=>p[0]===select.value)[2];};
            note('Automatic uses JPEG EXIF when available. Presets are nominal; zoom and cropping may alter effective focal length. Optical center is the image center; no additional distortion correction.',panel);
        } else {
            inputs=[field('magnitude','Maximum catalog magnitude',0,6,0.1),field('tolerance','Angular tolerance (degrees)',0.01,0.3,0.01)];
            function toggle(key, label) {
                const row = document.createElement('label');
                row.className = 'detection-field';
                row.textContent = label;
                const input = document.createElement('input');
                input.type = 'checkbox'; input.checked = Boolean(cfg[key]);
                row.append(input); panel.append(row);
                input.onchange = () => { next[key] = input.checked; refresh(); };
                return input;
            }
            const sweep = toggle('sweep', 'Enable focal length sweep');
            const sweepFields = [field('sweepSpan','Sweep range (+/- percent)',0,50,1), field('sweepCount','Focal hypotheses (odd number)',3,51,2)];
            const refine = toggle('refine', 'Enable focal length refinement');
            const refineFields = [field('refineSpan','Refinement range (+/- percent)',0,50,1)];
            function refresh() {
                for (const [,el] of sweepFields) el.disabled = !sweep.checked;
                for (const [,el] of refineFields) el.disabled = !refine.checked;
            }
            inputs.push(...sweepFields,...refineFields);
            refresh();
            note('Catalog: Hipparcos (magnitude <= 6.0)', panel);        
        }
        const controls=buttonGroup();
        actionButton('Save settings',()=>{if(inputs.some(([,el])=>!el.checkValidity()))return alert('Invalid settings');for(const [k,el] of inputs)if(!el.disabled)next[k]=Number(el.value);if(JSON.stringify(next)!==JSON.stringify(cfg)){detectionToken++;stopPython();const running=stages.findIndex(s=>s.status==='running');invalidate(running>=0?Math.min(i,running):i);stages[i].config=next;}advancedInspector(i);},controls,{primary:true});
        actionButton('Cancel',()=>advancedInspector(i),controls,{secondary:true});
    }
    function angularPlot(parent, observed, catalog=[], matches=[], fov=[60,60], names=null) {
        const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 340 300');svg.classList.add('angular-plot');parent.append(svg);
        const scale=Math.min(270/fov[0],230/fov[1]);
        const xy=p=>[170+p[0]*scale,140+p[1]*scale];
        function el(tag,attrs,label){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(label!==undefined)e.textContent=label;svg.append(e);return e;}
        el('rect',{x:30,y:20,width:280,height:240,fill:'#0a101c',rx:6});
        for(let a=-180;a<=180;a+=10){if(Math.abs(a)<=fov[0]/2){const x=xy([a,0])[0];el('line',{x1:x,x2:x,y1:20,y2:260,stroke:'#344155'});el('text',{x,y:275,fill:'#a0aec0','font-size':9,'text-anchor':'middle'},`${a}°`);}if(Math.abs(a)<=fov[1]/2){const y=xy([0,a])[1];el('line',{x1:30,x2:310,y1:y,y2:y,stroke:'#344155'});el('text',{x:27,y:y+3,fill:'#a0aec0','font-size':9,'text-anchor':'end'},`${-a}°`);}}
        observed.forEach((p,i)=>{const [x,y]=xy(p);el('circle',{cx:x,cy:y,r:3,fill:'#6ee7a0'});el('text',{x:x+5,y:y-5,fill:'#6ee7a0','font-size':9},i+1);});
        catalog.forEach((p,j)=>{const [x,y]=xy(p),[ox,oy]=xy(observed[matches[j].index]);el('line',{x1:x,y1:y,x2:ox,y2:oy,stroke:'#fbbf24'});el('circle',{cx:x,cy:y,r:6,fill:'none',stroke:'#60a5fa'});el('text',{x:x+7,y:y+9,fill:'#60a5fa','font-size':9},names?.[matches[j].hip] ?? `HIP ${matches[j].hip}`);});
        el('text',{x:170,y:294,fill:'#a0aec0','font-size':11,'text-anchor':'middle'},'Horizontal bearing (degrees)');
    }
    function renderMatchingProgress() {
        const panel = container.querySelector('[data-matching-progress]');
        if (!panel) return;
        const events = stages[3].diagnostics ?? [];
        const e = events[events.length - 1];
        panel.replaceChildren();
        text(e?.message ?? 'Loading catalog and Python runtime...', panel);
        if (!e?.total) return;
        const bar = document.createElement('progress');
        bar.max = e.total;
        bar.value = e.step - (e.finished ? 0 : 1);
        bar.style.width = '100%';
        panel.append(bar);
        metadataRow('Focal hypothesis', `${e.step} / ${e.total}`, panel);
        metadataRow('Focal length', `${e.focal.toFixed(2)} mm`, panel);
        metadataRow('Catalog stars', e.catalog_count, panel);
    }

    function advancedInspector(i) {
        invalidatePendingOperations();page=`advanced${i}`;container.replaceChildren();stepHeader(i);
        const s=stages[i],out=s.output;
        if(s.status==='running'){if(i===3){const panel=section('Search progress');panel.dataset.matchingProgress='';renderMatchingProgress();}else text('Processing...');const controls=buttonGroup();actionButton('Cancel',()=>{detectionToken++;stopPython();invalidate(i);advancedInspector(i);},controls,{wide:true});return;}
        if(s.error)text(s.error);
        if(out && i===2){angularPlot(container,out.angles,[],[],out.fov);note('Angular offsets from the optical axis. Vertical positive is up on the plot.');const panel=section('Initial calibration');for(const [k,v] of [['Source',out.source],['Equivalent focal length',`${out.focal.toFixed(2)} mm`],['Horizontal field of view',`${out.fov[0].toFixed(2)}°`],['Vertical field of view',`${out.fov[1].toFixed(2)}°`],['Projected stars',out.bearings.length]])metadataRow(k,v,panel);}
        else if(out){const initial=stages[2].output;let refined=true;let showNames=false;const plot=document.createElement('div');container.append(plot);const controls=buttonGroup();const toggle=actionButton('Show initial calibration',()=>{refined=!refined;redraw();},controls,{wide:true});const nameToggle=actionButton('Show common names',async()=>{
            if(showNames){showNames=false;redraw();return;}
            nameToggle.disabled=true;
            try { await loadStarNames(); showNames=true; redraw(); }
            catch(e){alert(e.message || String(e));}
            finally{nameToggle.disabled=false;}
        },controls,{wide:true});function redraw(){plot.replaceChildren();const p=refined?out.refined:initial;angularPlot(plot,p.angles,refined?out.catalog_refined:out.catalog_initial,out.matches,p.fov,showNames?starNames:null);nameToggle.textContent=showNames?'Show HIP identifiers':'Show common names';toggle.textContent=refined?'Show initial calibration':'Show refined calibration';}redraw();note('Green: observed stars. Blue: catalog stars. Yellow: alignment residuals.');const panel=section('Matching results');for(const [k,v] of [['Matched stars',`${out.matches.length} / ${initial.bearings.length}`],['Initial focal length',`${initial.focal.toFixed(2)} mm`],['Refined focal length',`${out.refined.focal.toFixed(2)} mm`],['Initial angular RMS',`${out.initial_rms.toFixed(3)}°`],['Refined angular RMS',`${out.refined_rms.toFixed(3)}°`],['Catalog stars searched',out.catalog_count]])metadataRow(k,v,panel);}
        else note('No results yet.');
        if (i === 3 && s.status === 'failed' && !s.diagnostics?.length) {
            note('No diagnostic events received. Check that the Python worker, runtime and calibration bridge are updated together.');
        }
        if (i === 3 && s.diagnostics?.length) {
            const panel = section('Search diagnostics');
            for (const e of s.diagnostics.filter(e => e.finished)) {
                text(`${e.focal.toFixed(2)} mm: ${e.message}`, panel);
                metadataRow('Compatible pairs / triangles', `${e.pair_matches ?? '-'} / ${e.triangle_matches ?? '-'}`, panel);
                metadataRow('Seed / verified matches', `${e.seed_matches ?? '-'} / ${e.verified_matches ?? '-'}`, panel);
            }
            note('Full diagnostics, including vote counts, are included in the exported pipeline log.', panel);
        }
        const controls=buttonGroup();actionButton(out?'Run again':'Run',()=>runAdvanced(i),controls,{primary:true}).disabled=!ready(i)||stages.some(s=>s.status==='running');actionButton('Settings',()=>advancedConfig(i),controls,{secondary:true});
    }

    // ========================================================================
    // STEP 3 - CAMERA & LENS CORRECTIONS
    // Convert detected image coordinates into calibrated camera-frame vectors.
    // Not yet implemented.
    // ========================================================================



    // ========================================================================
    // STEP 4 - STAR IDENTIFICATION
    // Associate detected stars with known celestial catalog entries.
    // Not yet implemented.
    // ========================================================================



    // ========================================================================
    // STEP 5 - ORIENTATION SOLVER
    // Estimate camera attitude from identified star correspondences.
    // Not yet implemented.
    // ========================================================================



    // ========================================================================
    // STEP 6 - LOCATION ESTIMATES
    // Estimate geographic position using attitude, gravity and UTC.
    // Not yet implemented.
    // ========================================================================



    // ========================================================================
    // VIEW NAVIGATION AND CLEANUP
    // ========================================================================

    function back(event) {

        if (page !== 'menu') {

            event.preventDefault();

            menu();
        }
    }

    container.addEventListener('tool-back', back);


    // Initialize the pipeline menu.
    menu();


    // Cleanup callback executed when leaving this tool.
    return () => {

        disposed = true;
        detectionToken++;

        const running = stages.findIndex(s => s.status === 'running');
        if (running >= 0) invalidate(running);

        stopPython();
        invalidatePendingOperations();

        container.removeEventListener('tool-back', back);
    };
}