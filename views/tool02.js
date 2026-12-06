import { detectStars, stopPython } from '../modules/python_runtime.js';
import { stages, ready, invalidate, complete, fail, exportLog } from '../modules/pipeline.js';
import { openCamera, capture, loadImage, sampleIMU } from '../modules/image_acquisition.js';


export function render(container) {

    // ========================================================================
    // VIEW STATE AND SHARED HELPERS
    // Track active views, pending operations, camera streams and DOM helpers.
    // ========================================================================

    let detectionToken = 0;
    let page = 'menu';
    let stream = null;
    let generation = 0;
    let disposed = false;

    const stop = () => {
        generation++;
        stream?.getTracks().forEach(t => t.stop());
        stream = null;
    };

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


    // ========================================================================
    // PIPELINE MENU AND STAGE ROUTING
    // Build stage rows, dispatch actions, and expose reset and log export.
    // ========================================================================

    function menu() {

        stop();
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
                        : inspector(i),
                row
            );

            run.disabled = !ready(i) || i > 1 || s.status === 'running';
            run.className = i === next && ready(i) ? 'pipeline-ready' : '';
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
                i > 1 ? 'Ready · Not implemented' :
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

        button('Reset pipeline', () => {
            if (confirm('Clear all processing outputs?')) {
                detectionToken++;
                stopPython();
                invalidate();
                menu();
            }
        }, actions);

        button('Export log', exportLog, actions);
    }


    // Route to the detection inspector or show a placeholder for later stages.
    function inspector(i) {

        if (i === 1)
            return detectionInspector();

        stop();
        page = 'detail';
        container.replaceChildren();

        text(stages[i].title);
        text(stages[i].error || 'No output available. This stage is not implemented yet.');
    }


    // Route to stage-specific settings or show configuration guidance.
    function config(i) {

        if (i === 1)
            return detectionConfig();

        stop();
        page = 'detail';
        container.replaceChildren();

        text(`${stages[i].title} — Configuration`);

        text(
            i === 0
                ? 'System camera requests native capture; Night Mode availability depends on iOS. Import native Night Mode photos if needed. Assign UTC and IMU independently.'
                : 'Configuration options will be added with this stage.'
        );
    }


    // ========================================================================
    // STEP 1 - IMAGE ACQUISITION
    // Capture or import an image and assign its UTC and IMU metadata.
    // ========================================================================

    function acquisition() {

        stop();
        page = 'detail';
        container.replaceChildren();

        const s = stages[0];
        const out = s.output;


        // --------------------------------------------------------------------
        // Image preview
        // --------------------------------------------------------------------

        const preview = button(
            '',
            () => out ? imageActions() : systemInput.click()
        );

        preview.className = 'pipeline-preview';

        if (out) {
            const img = document.createElement('img');
            img.src = out.url;
            img.alt = 'Captured sky image';
            preview.append(img);
        }
        else {
            preview.textContent = 'Tap to open system camera';
        }


        // --------------------------------------------------------------------
        // System camera and existing image import
        // --------------------------------------------------------------------

        // Create a hidden file input for system capture or photo import.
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

                const token = ++generation;

                try {
                    const result = await loadImage(input.files[0], source);

                    if (disposed || token !== generation) {
                        URL.revokeObjectURL(result.url);
                        return;
                    }

                    detectionToken++;

                    if (stages[1].status === 'running')
                        stopPython();

                    complete(0, result);
                    acquisition();
                }
                catch (e) {
                    if (!disposed && token === generation) {
                        alert(String(e));
                        acquisition();
                    }
                }
            };

            return input;
        }

        const systemInput = picker('system camera request', true);
        const importInput = picker('imported image', false);

        button('System camera', () => systemInput.click());
        button('Load existing image', () => importInput.click());
        button('Live browser camera', camera);


        // --------------------------------------------------------------------
        // Independent UTC and IMU metadata overrides
        // --------------------------------------------------------------------

        if (out) {

            // Update metadata without rerunning image-based processing.
            function updateMetadata(values) {

                Object.assign(out, values);

                // Image geometry and star detections are unchanged.
                // Only the location estimate is invalidated.
                invalidate(5);

                acquisition();
            }

            // Assign the current system time to the image.
            button('Use current UTC time', () => updateMetadata({
                utc: new Date().toISOString(),
                timeSource: 'manual current time override'
            }));

            // Acquire a new IMU snapshot for the existing image.
            const imuButton = button('Capture current IMU', async () => {

                const token = generation;

                imuButton.disabled = true;
                imuButton.textContent = 'Sampling IMU…';

                try {
                    const result = await sampleIMU();

                    if (!disposed &&
                        token === generation &&
                        stages[0].output === out) {

                        updateMetadata({
                            ...result,
                            imuSource: 'manual current IMU override'
                        });
                    }
                }
                catch (e) {
                    if (!disposed && token === generation) {
                        alert(String(e));
                        imuButton.disabled = false;
                        imuButton.textContent = 'Capture current IMU';
                    }
                }
            });

            // Remove assigned metadata without removing the image.
            button('Clear assigned time / IMU', () => updateMetadata({
                utc: null,
                sensors: null,
                imuUTC: null,
                screenAngle: null,
                timeSource: null,
                imuSource: null
            }));
        }


        // --------------------------------------------------------------------
        // Display image metadata and captured sensor measurements
        // --------------------------------------------------------------------

        if (s.error)
            text(s.error);

        text(`UTC: ${out?.utc ?? '—'}`);
        text(`Image: ${out ? `${out.width} × ${out.height}` : '—'}`);

        for (const [key, label] of [
            ['orientation', 'Orientation'],
            ['gravityAcceleration', 'Acceleration including gravity'],
            ['acceleration', 'Linear acceleration'],
            ['angularVelocity', 'Angular velocity'],
            ['compass', 'Compass']
        ]) {

            const sample = out?.sensors?.[key];

            const fields =
                key === 'orientation' ? ['alpha', 'beta', 'gamma'] :
                key === 'compass' ? ['heading', 'accuracy'] :
                ['x', 'y', 'z'];

            text(`${label}: ${fields.map(f => `${f}: ${Number.isFinite(sample?.[f]) ? sample[f].toFixed(3) : '—'}`).join(' · ')} ${sample?.unit ?? ''} ${sample ? `(${sample.status}; age ${sample.timestamp ? Date.parse(out.imuUTC ?? out.utc) - sample.timestamp : '—'} ms)` : ''}`);
        }

        // Display metadata provenance.
        if (out) {
            text(`Image source: ${out.source}`);
            text(`Time source: ${out.timeSource ?? 'not assigned'}`);
            text(`IMU UTC: ${out.imuUTC ?? '—'}`);
            text(`IMU source: ${out.imuSource ?? 'not assigned'}`);
            text('Assigned metadata may not match the original exposure. Keep the device steady.');
        }
    }


    // ------------------------------------------------------------------------
    // Full image viewer and replacement controls
    // ------------------------------------------------------------------------

    function imageActions() {

        page = 'detail';
        container.replaceChildren();

        button('View full image', () => {

            container.replaceChildren();

            const img = document.createElement('img');
            img.className = 'pipeline-full';
            img.src = stages[0].output.url;

            container.append(img);

            button('Back to acquisition', acquisition);
        });

        button('Take new image', camera);
        button('Cancel', acquisition);
    }


    // ------------------------------------------------------------------------
    // Live browser camera
    // Open a video stream and handle image capture or cancellation.
    // ------------------------------------------------------------------------

    async function camera() {

        stop();
        page = 'detail';
        container.replaceChildren();

        const token = generation;

        const video = document.createElement('video');
        video.className = 'pipeline-full';
        video.playsInline = true;
        video.muted = true;

        container.append(video);

        // Capture a frame from the live camera stream.
        const shutter = button('Capture image', async () => {

            shutter.disabled = true;

            try {
                const result = await capture(video);

                if (disposed || token !== generation) {
                    URL.revokeObjectURL(result.url);
                    return;
                }

                detectionToken++;

                if (stages[1].status === 'running')
                    stopPython();

                complete(0, result);
                acquisition();
            }
            catch (e) {
                if (!disposed && token === generation) {
                    fail(0, e);
                    acquisition();
                }
            }
        });

        shutter.disabled = true;

        button('Cancel', acquisition);

        // Initialize the camera stream.
        try {
            const opened = await openCamera(video);

            if (disposed || token !== generation) {
                opened.getTracks().forEach(t => t.stop());
                return;
            }

            stream = opened;
            shutter.disabled = false;
        }
        catch (e) {
            if (!disposed && token === generation) {
                fail(0, e);
                acquisition();
            }
        }
    }


    // ========================================================================
    // STEP 2 - STAR DETECTION
    // Run the Python detector, configure parameters and inspect results.
    // ========================================================================


    // ------------------------------------------------------------------------
    // Execute star detection
    // ------------------------------------------------------------------------

    async function runDetection() {

        if (!ready(1) || stages[1].status === 'running')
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
    // Build and validate detection parameter controls.
    // ------------------------------------------------------------------------

    function detectionConfig() {

        stop();
        page = 'detail';
        container.replaceChildren();

        text('Star Detection — Configuration');

        const cfg = stages[1].config;

        text('Method: Connected components (StellarNavTools)');

        // Configurable parameters and permitted ranges.
        const fields = [
            ['threshold', 'Brightness threshold (0–255)', 0, 255],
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
            container.append(l);

            return [key, input];
        });

        // Validate and save configuration changes.
        button('Save settings', () => {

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

            menu();
        });
    }


    // ------------------------------------------------------------------------
    // Star detection output inspector
    // Display processing status, image preview and detection metrics.
    // ------------------------------------------------------------------------

    function detectionInspector() {

        stop();
        page = 'detection';
        container.replaceChildren();

        const s = stages[1];
        const out = s.output;

        text('Star Detection');

        // Processing is currently underway.
        if (s.status === 'running') {

            text('Initializing Python / detecting stars…');

            button('Cancel', () => {
                detectionToken++;
                stopPython();
                invalidate(1);
                detectionInspector();
            });

            return;
        }

        // Display any processing errors.
        if (s.error)
            text(s.error);

        // No completed detection results.
        if (!out) {

            text('No detection output yet.');

            button('Run detection', runDetection).disabled = !ready(1);

            return;
        }

        // Image preview with selected star candidates.
        const preview = button('', () => fullDetection(out));

        preview.className = 'pipeline-preview';

        drawOverlay(preview, out, false);

        text('Tap image to inspect selected candidates');

        // Display quantitative detection results.
        for (const [label, value] of [
            ['Detected features', out.detected_count],
            ['Selected candidates', out.selected_count],
            ['Image', `${out.width} × ${out.height}`],
            ['Background median (0–255)', out.background_median?.toFixed(2)],
            ['Background standard deviation', out.background_std?.toFixed(2)],
            ['Mean local contrast score', out.mean_candidate_score?.toFixed(2)],
            ['Python processing time (ms)', out.processing_ms.toFixed(1)]
        ]) {
            text(`${label}: ${value ?? 'N/A'}`);
        }

        button('Run again', runDetection);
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

        svg.setAttribute('viewBox', `0 0 ${out.width} ${out.height}`);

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
    // Provide zoom and feature visibility controls.
    // ------------------------------------------------------------------------

    function fullDetection(out) {

        page = 'detail';
        container.replaceChildren();

        let all = false;
        let zoom = 1;

        const controls = document.createElement('div');
        controls.className = 'pipeline-actions';

        container.append(controls);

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
        button('Toggle all features', () => {
            all = !all;
            redraw();
        }, controls);

        // Zoom in.
        button('+', () => {
            zoom = Math.min(4, zoom * 1.5);
            redraw();
        }, controls);

        // Zoom out.
        button('−', () => {
            zoom = Math.max(1, zoom / 1.5);
            redraw();
        }, controls);

        button('Back', detectionInspector, controls);

        redraw();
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
    // Handle back navigation and release resources when leaving Tool 02.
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

        if (stages[1].status === 'running')
            invalidate(1);

        stopPython();
        stop();

        container.removeEventListener('tool-back', back);
    };
}