"""Projection and conservative catalog matching adapter."""
import json
import numpy as np
from scipy.optimize import minimize_scalar
from stellar_nav.camera_corrections import pixels_to_bearings
from stellar_nav.star_catalog import parse_hipparcos, filter_catalog, catalog_to_bearings
from stellar_nav.star_matching import (generate_star_pairs, match_star_pairs,
    match_star_triangles, vote_star_correspondences, select_correspondences)
from stellar_nav.attitude_estimation import estimate_rotation, calculate_residuals


def projection(points, width, height, focal):
    f = focal * np.hypot(width, height) / np.hypot(36, 24)
    intrinsics = [f, f, (width-1)/2, (height-1)/2]
    b = pixels_to_bearings(points, intrinsics)
    return dict(focal=float(focal), intrinsics=intrinsics, bearings=b.tolist(),
        angles=np.degrees(np.arctan2(b[:, :2], b[:, 2:3])).tolist(),
        fov=np.degrees(2*np.arctan(np.array([width,height])/(2*f))).tolist())


def process_stage(payload, progress=None):
    def report(**event):
        if progress is not None: progress(json.dumps(event, allow_nan=False))
    p = json.loads(payload)
    d = p['detection']; points = np.asarray(d['candidates']).reshape(-1,2)
    w,h = d['width'],d['height']
    if not len(points): raise ValueError('No selected stars')
    if p['stage'] == 2:
        result = projection(points,w,h,p['focal'])
        result['source'] = p['source']
        return json.dumps(result, allow_nan=False)
    cfg = p['config']; initial = p['initial']; f0 = initial['focal']
    with open('/hip_main.dat','w',encoding='ascii') as file: file.write(p['catalog'])
    catalog = filter_catalog(parse_hipparcos('/hip_main.dat'), cfg['magnitude'])
    cat = catalog_to_bearings(catalog)
    if len(cat)<5 or len(points)<5: raise ValueError('At least five stars required')
    report(message="Generating catalog pairs", catalog_count=len(cat), candidates=len(points))
    pairs = generate_star_pairs(cat)
    # Bounded seed search; verification uses all selected stars.
    seed = points[:min(8,len(points))]
    tol = cfg['tolerance']
    sweep = cfg.get('sweep', False)
    refine = cfg.get('refine', True)
    sweep_span = cfg.get('sweepSpan', 20)/100
    refine_span = cfg.get('refineSpan', 20)/100
    count = int(cfg.get('sweepCount', 9))
    if not 3 <= count <= 51 or count % 2 == 0:
        raise ValueError('Sweep count must be odd and between 3 and 51')
    if not 0 <= sweep_span <= .5 or not 0 <= refine_span <= .5:
        raise ValueError('Invalid focal range')
    lo,hi = f0*(1-refine_span),f0*(1+refine_span)
    solutions = {}
    def bearings(f, pts=points): return np.asarray(projection(pts,w,h,f)['bearings'])
    grid = np.linspace(f0*(1-sweep_span), f0*(1+sweep_span), count) if sweep and sweep_span > 0 else np.array([f0])
    grid[len(grid)//2] = f0
    for step, f in enumerate(grid, 1):
        info = dict(step=step, total=len(grid), focal=float(f), catalog_count=len(cat), candidates=len(points), seed_count=len(seed))
        def update(message, **extra):
            info.update(extra)
            report(message=message, **info)
        update("Matching angular pairs")
        b = bearings(f,seed)
        matches = match_star_pairs(generate_star_pairs(b),pairs,tol)
        update("Matching triangles", pair_matches=sum(map(len,matches.values())))
        triangles = match_star_triangles(matches,len(seed))
        update("Voting on correspondences", triangle_matches=sum(map(len,triangles.values())))
        votes = vote_star_correspondences(triangles)
        m = select_correspondences(votes,min_ratio=2,min_votes=3)
        update("Checking seed support", seed_matches=len(m), vote_peaks={str(k): v.most_common(2) for k,v in votes.items()})
        if len(m)<4 or len(set(m[:,1]))!=len(m):
            update("Rejected: insufficient or duplicate seed matches", finished=True)
            continue
        update("Refining and verifying geometry")
        def fit(focal, m):
            obs = bearings(focal)[m[:,0]]; target = cat[m[:,1]]
            r = estimate_rotation(obs,target)
            err = calculate_residuals(r,obs,target)
            return float(np.mean(err**2)),r
        opt = minimize_scalar(lambda x:fit(x,m)[0],bounds=(lo,hi),method='bounded') if refine and hi>lo else None
        f1 = min([float(f), f0, float(opt.x)], key=lambda x:fit(x,m)[0]) if opt is not None else float(f)
        _,r = fit(f1,m)
        dots = (bearings(f1) @ r.T) @ cat.T
        ids = np.argmax(dots,axis=1)
        errors = np.degrees(np.arccos(np.clip(dots[np.arange(len(points)),ids],-1,1)))
        # One-to-one assignments, keeping the closest observation.
        chosen = {}; 
        for i in np.argsort(errors):
            if errors[i]<=tol and int(ids[i]) not in chosen: chosen[int(ids[i])]=int(i)
        m = np.array(sorted((i,j) for j,i in chosen.items()),dtype=int).reshape(-1,2)
        update("Checking verified matches", verified_matches=len(m))
        if len(m)<5:
            update("Rejected: fewer than five verified stars", finished=True)
            continue
        if np.linalg.svd(points[m[:,0]]-points[m[:,0]].mean(axis=0),compute_uv=False)[1] < min(w,h)*0.025:
            update("Rejected: insufficient spatial spread", finished=True)
            continue
        opt = minimize_scalar(lambda x:fit(x,m)[0],bounds=(lo,hi),method='bounded') if refine and hi>lo else None
        f1 = min([float(f), f0, float(opt.x)], key=lambda x:fit(x,m)[0]) if opt is not None else float(f)
        mse,r = fit(f1,m); before,r0 = fit(f0,m)
        if refine and mse>before: f1,mse,r=f0,before,r0
        obs = bearings(f1)[m[:,0]]; err = calculate_residuals(r,obs,cat[m[:,1]])
        update("Checking residuals", rms=float(np.sqrt(mse)), max_residual=float(np.max(err)))
        if np.max(err)>tol:
            update("Rejected: excessive residual", finished=True)
            continue
        key=tuple(map(tuple,m.tolist()))
        solutions[key]=(len(m),mse,f1,r,m,before,r0)
        update("Accepted hypothesis", finished=True)
    if not solutions: raise ValueError('No sufficiently supported match. Try a better focal estimate or tolerance.')
    ranked=sorted(solutions.values(),key=lambda s:(-s[0],s[1]))
    n,mse,f,r,m,before,r0=ranked[0]
    if len(ranked)>1 and ranked[1][0]==n and ranked[1][1]<=max(mse*4, (tol/4)**2): raise ValueError('Ambiguous catalog matches')
    def angles(v): return np.degrees(np.arctan2(v[:,:2],v[:,2:3])).tolist()
    return json.dumps(dict(refined=projection(points,w,h,f), initial_rms=float(np.sqrt(before)), refined_rms=float(np.sqrt(mse)),
        matches=[dict(index=int(i),hip=int(catalog[j]['hip']),catalog_vector=cat[j].tolist()) for i,j in m],
        catalog_initial=angles(cat[m[:,1]]@r0),catalog_refined=angles(cat[m[:,1]]@r), catalog_count=len(cat), sweep_enabled=sweep, refinement_enabled=refine),allow_nan=False)
