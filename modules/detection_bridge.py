"""PWA adapter; all detection and ranking use StellarNavTools."""
import json
import time
import numpy as np
from stellar_nav import star_detection as sd
from stellar_nav.pipeline import run_star_detection


def detect_image(pixels, width, height, config_json, region_json):
    start = time.perf_counter()
    config = json.loads(config_json)
    region = json.loads(region_json)
    if config.get('method', 'connected_components') != 'connected_components':
        raise ValueError('Unsupported detector')
    rgba = np.asarray(pixels.to_py(), dtype=np.uint8).reshape(height, width, 4)
    gray = sd.preprocess_image(rgba)
    # Optional full-frame ROI; excluded pixels cannot become detections.
    # Future arbitrary binary masks can use the same full-frame convention.
    valid = np.ones(gray.shape, dtype=bool)
    if region is not None:
        x, y, w, h = (int(region[k]) for k in ('x','y','width','height'))
        if x < 0 or y < 0 or w < 1 or h < 1 or x+w > width or y+h > height:
            raise ValueError('Invalid image region')
        valid[:] = False
        valid[y:y+h, x:x+w] = True
    working = np.where(valid, gray, 0).astype(np.uint8)
    result = run_star_detection(working, threshold=config['threshold'], max_candidates=config['max_candidates'])
    stars, candidates = result['stars'], result['candidates']
    scores = sd.rank_by_local_contrast(working, candidates)
    background = gray[valid & (gray <= config['threshold'])]
    return json.dumps(dict(stars=stars.tolist(), candidates=candidates.tolist(),
        detected_count=len(stars), selected_count=len(candidates), width=width, height=height,
        background_median=float(np.median(background)) if background.size else None,
        background_std=float(np.std(background)) if background.size else None,
        mean_candidate_score=float(np.mean(scores)) if scores.size else None,
        candidate_scores=scores.tolist(), region=region, config=config,
        processing_ms=(time.perf_counter()-start)*1000), allow_nan=False)
