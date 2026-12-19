"""Optional resampling check for the discussion. Run with python3 sensitivity.py."""
from collections import defaultdict
import json
import random
from statistics import quantiles
import analysis as a


def clustered_gaps(data, reps=2000):
    # Same location may have several visits. Draw whole brands or independent sites.
    cells = defaultdict(list)
    names = [set(), set()]
    for v in data:
        j = v["group"]
        unit = v["site"] if j else v["name"]
        names[j].add(unit)
        if v["nta"] and v["cuisine"]:
            cells[v["nta"], v["cuisine"]].append((j, unit, int(v["score"] <= 13)))
    by_group = [[[] for name in group] for group in names]
    index = [{name: n for n, name in enumerate(sorted(group))} for group in names]
    n_cells = 0
    for visits in cells.values():
        if len({j for j, unit, success in visits}) == 2:
            for j, unit, success in visits:
                by_group[j][index[j][unit]].append((n_cells, success))
            n_cells += 1

    rng = random.Random(5702)
    gaps = []
    for _ in range(reps):
        counts = [[0]*n_cells, [0]*n_cells]
        passed = [[0]*n_cells, [0]*n_cells]
        for j, group in enumerate(by_group):
            for cluster in rng.choices(group, k=len(group)):
                for cell, success in cluster:
                    counts[j][cell] += 1
                    passed[j][cell] += success
        total = weighted = 0
        for c, i, ac, ai in zip(*counts, *passed):
            if c and i:
                weight = min(c, i)
                total += weight
                weighted += weight*(ac/c - ai/i)
        gaps.append(100*weighted/total)
    cuts = quantiles(gaps, n=40, method="inclusive")
    return dict(reps=reps, seed=5702, brands=len(names[0]), sites=len(names[1]),
                p025=cuts[0], median=cuts[19], p975=cuts[-1])


def weighting_checks(data):
    # Compare alternative targets on the same set of shared cuisine and area cells.
    cells = defaultdict(lambda: [[], []])
    for v in data:
        if v["nta"] and v["cuisine"]:
            cells[v["nta"], v["cuisine"]][v["group"]].append(v["score"] <= 13)
    groups = [(c,i) for c,i in cells.values() if c and i]
    def gap(weight):
        return 100*sum(weight(c,i)*(sum(c)/len(c)-sum(i)/len(i)) for c,i in groups)/sum(weight(c,i) for c,i in groups)
    return {"chain_mix":gap(lambda c,i:len(c)), "independent_mix":gap(lambda c,i:len(i)),
            "equal":gap(lambda c,i:1), "smaller_count":gap(lambda c,i:min(len(c), len(i)))}


if __name__ == "__main__":
    places, visits, _ = a.read_visits()
    data = a.classify(places, visits)
    res = dict(weighting=weighting_checks(data), bootstrap=clustered_gaps(data))
    print(res)
    (a.here/"sensitivity.json").write_text(json.dumps(res, indent=2), encoding="utf-8")
